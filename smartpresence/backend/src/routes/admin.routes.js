import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import prisma from '../config/prisma.js'
import { hashPassword } from '../auth/password.js'
import authenticate from '../middleware/authenticate.js'
import requireRoles from '../middleware/requireRoles.js'
import { writeAudit } from '../services/audit.service.js'

const router = Router()
const officeRoles = ['ADMIN', 'COORDINATOR', 'SECRETARY']
const userFields = {
  id: true,
  full_name: true,
  email: true,
  active: true,
  must_change_password: true,
  created_at: true,
  user_roles: { select: { roles: { select: { id: true, name: true } } } },
}

router.get('/roles', authenticate, requireRoles(...officeRoles), async (_req, res) => {
  if (!['ADMIN', 'COORDINATOR'].some((role) => reqRole(_req).includes(role))) {
    return res.status(403).json({ error: 'Insufficient permissions' })
  }
  const items = await prisma.roles.findMany({ select: { id: true, name: true, description: true }, orderBy: { name: 'asc' } })
  return res.json({ items })
})

router.get('/users', authenticate, requireRoles(...officeRoles), async (req, res) => {
  if (!['ADMIN', 'COORDINATOR'].some((role) => reqRole(req).includes(role))) {
    return res.status(403).json({ error: 'Insufficient permissions' })
  }
  const items = await prisma.app_users.findMany({
    select: userFields,
    orderBy: { id: 'desc' },
    take: 100,
  })
  return res.json({ items })
})

router.get('/teacher-accounts', authenticate, requireRoles(...officeRoles), async (req, res) => {
  if (!['ADMIN', 'COORDINATOR'].some((role) => req.auth.roles.includes(role))) {
    return res.status(403).json({ error: 'Insufficient permissions' })
  }
  const items = await prisma.app_users.findMany({
    where: { active: true, user_roles: { some: { roles: { name: 'TEACHER' } } } },
    select: { id: true, full_name: true, email: true },
    orderBy: { full_name: 'asc' },
    take: 100,
  })
  return res.json({ items })
})

router.post('/users', authenticate, requireRoles(...officeRoles), async (req, res) => {
  if (!['ADMIN', 'COORDINATOR'].some((role) => reqRole(req).includes(role))) {
    return res.status(403).json({ error: 'Insufficient permissions' })
  }
  const input = z.object({
    full_name: z.string().trim().min(1).max(150),
    email: z.string().trim().email().max(180).transform((value) => value.toLowerCase()),
    roles: z.array(z.string().trim().min(1).max(40)).min(1).max(4),
  }).strict().parse(req.body)
  if (input.roles.includes('ADMIN') && !req.auth.roles.includes('ADMIN')) {
    return res.status(403).json({ error: 'Only an ADMIN may assign the ADMIN profile' })
  }
  const temporaryPassword = randomBytes(18).toString('base64url')
  const passwordHash = await hashPassword(temporaryPassword)
  const user = await prisma.$transaction(async (tx) => {
    const roles = await tx.roles.findMany({ where: { name: { in: input.roles } }, select: { id: true, name: true } })
    if (roles.length !== new Set(input.roles).size) {
      const error = new Error('One or more selected roles do not exist')
      error.status = 400
      throw error
    }
    const created = await tx.app_users.create({
      data: {
        full_name: input.full_name,
        email: input.email,
        password_hash: passwordHash,
        active: true,
        must_change_password: true,
        user_roles: { create: roles.map((role) => ({ role_id: role.id })) },
      },
      select: userFields,
    })
    await writeAudit(tx, {
      tableName: 'app_users',
      recordId: created.id,
      action: 'INSERT',
      actorUserId: req.auth.userId,
      newData: created,
    })
    return created
  })
  res.set('Cache-Control', 'no-store')
  return res.status(201).json({ user, temporaryPassword })
})

router.patch('/users/:id', authenticate, requireRoles(...officeRoles), async (req, res) => {
  if (!['ADMIN', 'COORDINATOR'].some((role) => reqRole(req).includes(role))) {
    return res.status(403).json({ error: 'Insufficient permissions' })
  }
  const id = parseId(req.params.id)
  const input = z.object({
    full_name: z.string().trim().min(1).max(150).optional(),
    active: z.boolean().optional(),
    roles: z.array(z.string().trim().min(1).max(40)).min(1).max(4).optional(),
  }).strict().refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field must be provided',
  }).parse(req.body)
  if (input.roles?.includes('ADMIN') && !req.auth.roles.includes('ADMIN')) {
    return res.status(403).json({ error: 'Only an ADMIN may assign the ADMIN profile' })
  }

  if (id === BigInt(req.auth.userId) && input.active === false) {
    return res.status(400).json({ error: 'You cannot deactivate your own account' })
  }

  const user = await prisma.$transaction(async (tx) => {
    const current = await tx.app_users.findUnique({ where: { id }, select: userFields })
    if (!current) return null
    const nextRoles = input.roles
      ? await tx.roles.findMany({ where: { name: { in: input.roles } }, select: { id: true, name: true } })
      : current.user_roles.map(({ roles }) => roles)
    if (input.roles && nextRoles.length !== new Set(input.roles).size) {
      const error = new Error('One or more selected roles do not exist')
      error.status = 400
      throw error
    }

    const currentIsAdmin = current.user_roles.some(({ roles }) => roles.name === 'ADMIN')
    const nextIsAdmin = nextRoles.some((role) => role.name === 'ADMIN')
    if (currentIsAdmin && (input.active === false || !nextIsAdmin)) {
      const adminRole = await tx.roles.findUnique({ where: { name: 'ADMIN' }, select: { id: true } })
      const activeAdmins = await tx.user_roles.count({
        where: { role_id: adminRole.id, app_users: { active: true } },
      })
      if (activeAdmins <= 1) {
        const error = new Error('The last active ADMIN cannot be deactivated or demoted')
        error.status = 409
        throw error
      }
    }

    if (input.roles) {
      await tx.user_roles.deleteMany({ where: { user_id: id } })
      await tx.user_roles.createMany({
        data: nextRoles.map((role) => ({ user_id: id, role_id: role.id })),
      })
    }

    const updated = await tx.app_users.update({
      where: { id },
      data: { full_name: input.full_name, active: input.active },
      select: userFields,
    })
    await writeAudit(tx, {
      tableName: 'app_users',
      recordId: id,
      action: 'UPDATE',
      actorUserId: req.auth.userId,
      oldData: current,
      newData: updated,
    })
    return updated
  }, { isolationLevel: 'Serializable' })

  if (!user) return res.status(404).json({ error: 'User not found' })
  return res.json({ user })
})

router.get('/audit', authenticate, requireRoles(...officeRoles), async (req, res) => {
  if (!['ADMIN', 'COORDINATOR'].some((role) => reqRole(req).includes(role))) {
    return res.status(403).json({ error: 'Insufficient permissions' })
  }
  const where = {}
  if (typeof req.query.table_name === 'string') {
    where.table_name = req.query.table_name.trim().slice(0, 100)
  }
  const items = await prisma.audit_logs.findMany({
    where,
    include: { app_users: { select: { id: true, full_name: true } } },
    orderBy: { changed_at: 'desc' },
    take: 100,
  })
  return res.json({ items })
})

function parseId(value) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    const error = new Error('Invalid record ID')
    error.status = 400
    throw error
  }
  return BigInt(value)
}

function reqRole(req) {
  return Array.isArray(req.auth?.roles) ? req.auth.roles : []
}

export default router
