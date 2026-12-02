import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-characters'
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'

const { createAccessToken } = await import('../src/auth/tokens.js')
const { verifyPassword, hashPassword } = await import('../src/auth/password.js')
const { createAuthService, provisionFirstAdmin } = await import('../src/auth/auth.service.js')
const authenticate = (await import('../src/middleware/authenticate.js')).default
const requireRoles = (await import('../src/middleware/requireRoles.js')).default

function responseStub() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
}

function authenticateRequest(token) {
  const req = { get: () => (token ? `Bearer ${token}` : undefined) }
  const res = responseStub()
  let nextCalled = false

  authenticate(req, res, () => {
    nextCalled = true
  })

  return { req, res, nextCalled }
}

function createFakePrisma(user) {
  const updates = []
  let failedAttemptQueries = 0
  const prismaClient = {
    app_users: {
      findUnique: async () => user,
      updateMany: async (query) => {
        updates.push(query)
        return { count: 1 }
      },
    },
    $executeRaw: async () => {
      failedAttemptQueries += 1
      return 1
    },
  }

  return {
    prismaClient,
    updates,
    get failedAttemptQueries() {
      return failedAttemptQueries
    },
  }
}

async function makeUser(overrides = {}) {
  return {
    id: 123n,
    full_name: 'Test User',
    email: 'user@example.com',
    password_hash: await hashPassword('correct-password'),
    active: true,
    must_change_password: false,
    locked_until: null,
    user_roles: [{ roles: { name: 'ADMIN' } }],
    ...overrides,
  }
}

test('requires a valid bearer token and rejects malformed tokens', () => {
  assert.equal(authenticateRequest(undefined).res.statusCode, 401)
  assert.equal(authenticateRequest('not-a-token').res.statusCode, 401)
})

test('authenticates signed users and enforces token role claims', () => {
  const token = createAccessToken('user-123', ['administrator'])
  const { req, res, nextCalled } = authenticateRequest(token)

  assert.equal(res.statusCode, 200)
  assert.equal(nextCalled, true)
  assert.deepEqual(req.auth, { userId: 'user-123', roles: ['administrator'] })

  let allowed = false
  requireRoles('administrator')(req, res, () => {
    allowed = true
  })
  assert.equal(allowed, true)

  const denied = responseStub()
  requireRoles('teacher')(req, denied, () => {
    assert.fail('unauthorized role should not be allowed')
  })
  assert.equal(denied.statusCode, 403)
})

test('authenticates database users, issues role claims and resets login counters', async () => {
  const now = new Date('2026-12-01T12:00:00Z')
  const fake = createFakePrisma(await makeUser())
  const service = createAuthService({ prismaClient: fake.prismaClient, clock: () => now })
  const result = await service.login({ email: ' USER@example.com ', password: 'correct-password' })

  assert.equal(result.type, 'success')
  assert.deepEqual(result.user.roles, ['ADMIN'])
  assert.equal(result.user.id, '123')
  assert.equal(fake.updates.length, 1)
  assert.equal(fake.updates[0].data.failed_login_attempts, 0)
  assert.equal(fake.updates[0].data.last_login_at, now)

  const authenticated = authenticateRequest(result.accessToken)
  assert.equal(authenticated.nextCalled, true)
  assert.deepEqual(authenticated.req.auth, { userId: '123', roles: ['ADMIN'] })
})

test('records failed passwords without exposing whether the account exists', async () => {
  const now = new Date('2026-12-01T12:00:00Z')
  const fake = createFakePrisma(await makeUser())
  const service = createAuthService({ prismaClient: fake.prismaClient, clock: () => now })
  const result = await service.login({ email: 'user@example.com', password: 'wrong-password' })

  assert.deepEqual(result, { type: 'invalid_credentials' })
  assert.equal(fake.failedAttemptQueries, 1)
  assert.equal(fake.updates.length, 0)
})

test('rejects locked accounts and accounts without assigned roles', async () => {
  const now = new Date('2026-12-01T12:00:00Z')
  const lockedUser = await makeUser({
    locked_until: new Date(now.getTime() + 120_000),
  })
  const lockedFake = createFakePrisma(lockedUser)
  const lockedService = createAuthService({ prismaClient: lockedFake.prismaClient, clock: () => now })
  const lockedResult = await lockedService.login({
    email: lockedUser.email,
    password: 'correct-password',
  })

  assert.deepEqual(lockedResult, { type: 'locked', retryAfterSeconds: 120 })
  assert.equal(lockedFake.updates.length, 0)

  const unassignedUser = await makeUser({ user_roles: [] })
  const unassignedFake = createFakePrisma(unassignedUser)
  const unassignedService = createAuthService({
    prismaClient: unassignedFake.prismaClient,
    clock: () => now,
  })
  const unassignedResult = await unassignedService.login({
    email: unassignedUser.email,
    password: 'correct-password',
  })

  assert.deepEqual(unassignedResult, { type: 'no_role' })
})

test('provisions an initial administrator with a hashed password and existing ADMIN role', async () => {
  let createdData
  const transaction = {
    roles: {
      findUnique: async () => ({ id: 1 }),
    },
    user_roles: {
      findFirst: async () => null,
    },
    app_users: {
      create: async ({ data }) => {
        createdData = data
        return { id: 7n, full_name: data.full_name, email: data.email }
      },
    },
  }
  const prismaClient = {
    $transaction: async (callback, options) => {
      assert.equal(options.isolationLevel, 'Serializable')
      return callback(transaction)
    },
  }

  const administrator = await provisionFirstAdmin({
    prismaClient,
    fullName: '  Initial Admin  ',
    email: ' ADMIN@example.com ',
    password: 'Local-admin-password-123',
  })

  assert.equal(administrator.email, 'admin@example.com')
  assert.equal(createdData.full_name, 'Initial Admin')
  assert.notEqual(createdData.password_hash, 'Local-admin-password-123')
  assert.equal(await verifyPassword('Local-admin-password-123', createdData.password_hash), true)
  assert.deepEqual(createdData.user_roles.create.roles.connect, { id: 1 })
})

test('does not provision a second active administrator', async () => {
  let createCalled = false
  const transaction = {
    roles: {
      findUnique: async () => ({ id: 1 }),
    },
    user_roles: {
      findFirst: async () => ({ user_id: 7n }),
    },
    app_users: {
      create: async () => {
        createCalled = true
      },
    },
  }
  const prismaClient = {
    $transaction: async (callback) => callback(transaction),
  }

  await assert.rejects(
    provisionFirstAdmin({
      prismaClient,
      fullName: 'Another Admin',
      email: 'another@example.com',
      password: 'Local-admin-password-123',
    }),
    /active ADMIN account already exists/,
  )
  assert.equal(createCalled, false)
})

test('stores passwords as hashes and verifies them', async () => {
  const password = 'local-test-password'
  const hash = await hashPassword(password)

  assert.notEqual(hash, password)
  assert.equal(await verifyPassword(password, hash), true)
  assert.equal(await verifyPassword('wrong-password', hash), false)
})
