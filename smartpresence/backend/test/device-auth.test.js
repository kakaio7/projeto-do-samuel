import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'

process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-characters'
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'

const { createDeviceAuthenticator } = await import('../src/middleware/authenticateDevice.js')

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

function hash(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

test('rejects unauthenticated device requests and records valid UID attempts', async () => {
  const readings = []
  const middleware = createDeviceAuthenticator({
    prismaClient: {
      rfid_readings: { create: async ({ data }) => readings.push(data) },
      devices: { findUnique: async () => assert.fail('must not query devices without credentials') },
    },
  })
  const req = { get: () => undefined, body: { uid: 'a1b2c3d4' } }
  const res = responseStub()
  let nextCalled = false

  await middleware(req, res, () => { nextCalled = true })

  assert.equal(res.statusCode, 401)
  assert.equal(nextCalled, false)
  assert.deepEqual(readings, [{ uid: 'A1B2C3D4', result: 'UNAUTHORIZED_DEVICE' }])
})

test('accepts only active devices with their secret key and updates last-seen time', async () => {
  const credential = 'a-valid-device-secret-that-is-long-enough'
  const now = new Date('2026-12-01T12:00:00.000Z')
  let update
  const middleware = createDeviceAuthenticator({
    clock: () => now,
    prismaClient: {
      devices: {
        findUnique: async ({ where }) => {
          assert.equal(where.id, 9n)
          return { id: 9n, status: 'ACTIVE', credential_hash: hash(credential) }
        },
        update: async (query) => { update = query },
      },
    },
  })
  const req = {
    get: (name) => ({ 'x-device-id': '9', 'x-device-key': credential })[name],
    body: { uid: 'A1B2C3D4' },
  }
  const res = responseStub()
  let nextCalled = false

  await middleware(req, res, () => { nextCalled = true })

  assert.equal(res.statusCode, 200)
  assert.equal(nextCalled, true)
  assert.deepEqual(req.device, { id: 9n })
  assert.deepEqual(update, { where: { id: 9n }, data: { last_seen_at: now } })
})

test('rejects wrong device keys and records the denied UID without authenticating it', async () => {
  const readings = []
  let updateCalled = false
  const middleware = createDeviceAuthenticator({
    prismaClient: {
      devices: {
        findUnique: async () => ({ id: 9n, status: 'ACTIVE', credential_hash: hash('correct-device-key') }),
        update: async () => { updateCalled = true },
      },
      rfid_readings: { create: async ({ data }) => readings.push(data) },
    },
  })
  const req = {
    get: (name) => ({ 'x-device-id': '9', 'x-device-key': 'wrong-device-key-but-long-enough-123' })[name],
    body: { uid: 'a1b2c3d4' },
  }
  const res = responseStub()
  let nextCalled = false

  await middleware(req, res, () => { nextCalled = true })

  assert.equal(res.statusCode, 401)
  assert.equal(nextCalled, false)
  assert.equal(updateCalled, false)
  assert.deepEqual(readings, [{ uid: 'A1B2C3D4', result: 'UNAUTHORIZED_DEVICE' }])
})
