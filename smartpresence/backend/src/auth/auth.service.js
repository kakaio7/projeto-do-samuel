import { randomBytes } from 'node:crypto'
import prisma from '../config/prisma.js'
import { createAccessToken } from './tokens.js'
import { hashPassword, verifyPassword } from './password.js'

const MAX_FAILED_ATTEMPTS = 5
const LOCK_DURATION_MS = 15 * 60 * 1000

export async function provisionFirstAdmin({ prismaClient, fullName, email, password }) {
  const passwordHash = await hashPassword(password)

  return prismaClient.$transaction(
    async (transaction) => {
      const adminRole = await transaction.roles.findUnique({
        where: { name: 'ADMIN' },
        select: { id: true },
      })

      if (!adminRole) {
        throw new Error('The ADMIN role does not exist in the database')
      }

      const existingAdmin = await transaction.user_roles.findFirst({
        where: {
          role_id: adminRole.id,
          app_users: { active: true },
        },
        select: { user_id: true },
      })

      if (existingAdmin) {
        throw new Error('An active ADMIN account already exists')
      }

      return transaction.app_users.create({
        data: {
          full_name: fullName.trim(),
          email: email.trim().toLowerCase(),
          password_hash: passwordHash,
          active: true,
          must_change_password: false,
          user_roles: {
            create: {
              roles: { connect: { id: adminRole.id } },
            },
          },
        },
        select: { id: true, full_name: true, email: true },
      })
    },
    { isolationLevel: 'Serializable' },
  )
}

export function createAuthService({ prismaClient, clock = () => new Date() }) {
  const dummyPasswordHash = hashPassword(randomBytes(32).toString('hex'))

  async function recordFailedAttempt(userId, now) {
    const lockUntil = new Date(now.getTime() + LOCK_DURATION_MS)

    await prismaClient.$executeRaw`
      UPDATE "app_users"
      SET "failed_login_attempts" = CASE
            WHEN "locked_until" IS NOT NULL AND "locked_until" <= ${now} THEN 1
            ELSE LEAST("failed_login_attempts" + 1, ${MAX_FAILED_ATTEMPTS})
          END,
          "locked_until" = CASE
            WHEN "locked_until" IS NOT NULL AND "locked_until" <= ${now} THEN NULL
            WHEN "failed_login_attempts" + 1 >= ${MAX_FAILED_ATTEMPTS} THEN ${lockUntil}
            ELSE "locked_until"
          END
      WHERE "id" = ${userId}
        AND "active" = TRUE
        AND ("locked_until" IS NULL OR "locked_until" <= ${now})
    `
  }

  async function login({ email, password }) {
    const normalizedEmail = email.trim().toLowerCase()
    const now = clock()
    const user = await prismaClient.app_users.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        full_name: true,
        email: true,
        password_hash: true,
        active: true,
        must_change_password: true,
        locked_until: true,
        user_roles: {
          select: {
            roles: { select: { name: true } },
          },
        },
      },
    })

    const passwordMatches = await verifyPassword(
      password,
      user ? user.password_hash : await dummyPasswordHash,
    )

    if (!user || !user.active || !passwordMatches) {
      if (user?.active && (!user.locked_until || user.locked_until <= now)) {
        await recordFailedAttempt(user.id, now)
      }

      return { type: 'invalid_credentials' }
    }

    if (user.locked_until && user.locked_until > now) {
      return {
        type: 'locked',
        retryAfterSeconds: Math.ceil((user.locked_until.getTime() - now.getTime()) / 1000),
      }
    }

    const updateResult = await prismaClient.app_users.updateMany({
      where: {
        id: user.id,
        active: true,
        OR: [{ locked_until: null }, { locked_until: { lte: now } }],
      },
      data: {
        failed_login_attempts: 0,
        locked_until: null,
        last_login_at: now,
      },
    })

    if (updateResult.count !== 1) {
      return { type: 'invalid_credentials' }
    }

    const roles = user.user_roles.map(({ roles: role }) => role.name)
    if (roles.length === 0) {
      return { type: 'no_role' }
    }

    return {
      type: 'success',
      accessToken: createAccessToken(user.id, roles),
      user: {
        id: String(user.id),
        fullName: user.full_name,
        email: user.email,
        roles,
        mustChangePassword: user.must_change_password,
      },
    }
  }

  return { login }
}

const authService = createAuthService({ prismaClient: prisma })

export default authService
