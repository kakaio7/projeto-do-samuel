import { Router } from 'express'
import { z } from 'zod'
import prisma from '../config/prisma.js'
import authenticate from '../middleware/authenticate.js'
import requireRoles from '../middleware/requireRoles.js'
import { writeAudit } from '../services/audit.service.js'

const router = Router()
const officeRoles = ['ADMIN', 'COORDINATOR', 'SECRETARY']
const maxDatabaseId = 9223372036854775807n
const idValue = z
  .union([
    z.string().regex(/^[1-9]\d*$/),
    z.number().int().positive().safe(),
  ])
  .transform((value) => BigInt(value))
  .refine((value) => value <= maxDatabaseId, { message: 'ID is out of range' })

function dateValue() {
  return z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the YYYY-MM-DD date format')
    .refine(isCalendarDate, { message: 'Invalid calendar date' })
    .transform((value) => new Date(`${value}T00:00:00.000Z`))
}

function nonEmptyUpdate(schema) {
  return schema.partial().refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field must be provided',
  })
}

const studentSchema = z
  .object({
    registration_number: z.string().trim().min(1).max(40),
    full_name: z.string().trim().min(1).max(150),
    birth_date: dateValue()
      .nullable()
      .optional()
      .refine((value) => !value || value <= schoolToday(), { message: 'Birth date cannot be in the future' }),
    email: z.string().trim().email().max(180).nullable().optional(),
    guardian_name: z.string().trim().max(150).nullable().optional(),
    guardian_phone: z.string().trim().max(25).nullable().optional(),
    active: z.boolean().optional(),
  })
  .strict()

const teacherSchema = z
  .object({
    user_id: idValue.nullable().optional(),
    registration_number: z.string().trim().min(1).max(40),
    full_name: z.string().trim().min(1).max(150),
    active: z.boolean().optional(),
  })
  .strict()

const classSchema = z
  .object({
    school_year_id: idValue,
    name: z.string().trim().min(1).max(100),
    grade: z.string().trim().max(50).nullable().optional(),
    shift: z.literal('INTEGRAL').optional(),
    active: z.boolean().optional(),
  })
  .strict()

const subjectSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().nullable().optional(),
    active: z.boolean().optional(),
  })
  .strict()

const schoolYearSchema = z
  .object({
    year_number: z.number().int().min(2000).max(2200),
    start_date: dateValue(),
    end_date: dateValue(),
    active: z.boolean().optional(),
  })
  .strict()

const enrollmentSchema = z
  .object({
    student_id: idValue,
    class_id: idValue,
    school_year_id: idValue,
    enrollment_date: dateValue().optional(),
    end_date: dateValue().nullable().optional(),
    status: z.enum(['ACTIVE', 'TRANSFERRED', 'CANCELLED', 'COMPLETED']).optional(),
  })
  .strict()

const resources = [
  {
    path: '/students',
    tableName: 'students',
    delegate: prisma.students,
    schema: studentSchema,
    searchable: ['full_name', 'registration_number', 'guardian_name'],
    filters: { active: 'boolean' },
    include: {
      enrollments: {
        where: { status: 'ACTIVE' },
        include: { classes: true, school_years: true },
      },
      rfid_assignments: { include: { rfid_cards: true } },
    },
    deactivate: { active: false },
  },
  {
    path: '/teachers',
    tableName: 'teachers',
    delegate: prisma.teachers,
    schema: teacherSchema,
    searchable: ['full_name', 'registration_number'],
    filters: { active: 'boolean' },
    include: {
      app_users: { select: { id: true, email: true, active: true } },
      class_subjects: { where: { active: true }, include: { classes: true, subjects: true } },
    },
    deactivate: { active: false },
  },
  {
    path: '/classes',
    tableName: 'classes',
    delegate: prisma.classes,
    schema: classSchema,
    searchable: ['name', 'grade'],
    filters: { active: 'boolean', school_year_id: 'id' },
    include: {
      school_years: true,
      _count: { select: { enrollments: true, class_subjects: true } },
    },
    deactivate: { active: false },
  },
  {
    path: '/subjects',
    tableName: 'subjects',
    delegate: prisma.subjects,
    schema: subjectSchema,
    searchable: ['name', 'description'],
    filters: { active: 'boolean' },
    include: { _count: { select: { class_subjects: true } } },
    deactivate: { active: false },
  },
  {
    path: '/school-years',
    tableName: 'school_years',
    delegate: prisma.school_years,
    schema: schoolYearSchema,
    searchable: [],
    filters: { active: 'boolean' },
    include: { _count: { select: { classes: true, enrollments: true } } },
    deactivate: { active: false },
  },
  {
    path: '/enrollments',
    tableName: 'enrollments',
    delegate: prisma.enrollments,
    schema: enrollmentSchema,
    searchable: [],
    filters: { status: 'status', class_id: 'id', student_id: 'id', school_year_id: 'id' },
    include: { students: true, classes: true, school_years: true },
    deactivate: { status: 'CANCELLED' },
  },
]

for (const resource of resources) {
  router.get(resource.path, authenticate, requireRoles(...officeRoles), async (req, res) => {
    const page = parsePositiveInteger(req.query.page, 1, 100000)
    const pageSize = parsePositiveInteger(req.query.page_size, 25, 100)
    const where = buildWhere(req.query, resource)
    const [items, total] = await prisma.$transaction([
      resource.delegate.findMany({
        where,
        include: resource.include,
        orderBy: { id: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      resource.delegate.count({ where }),
    ])

    res.json({ items, pagination: { page, page_size: pageSize, total } })
  })

  router.post(resource.path, authenticate, requireRoles(...officeRoles), async (req, res) => {
    const data = resource.schema.parse(req.body)
    if (resource.tableName === 'school_years' && data.start_date > data.end_date) {
      return res.status(400).json({ error: 'School year start date must be on or before its end date' })
    }
    if (resource.tableName === 'enrollments' && data.end_date &&
      data.end_date < (data.enrollment_date || schoolToday())) {
      return res.status(400).json({ error: 'Enrollment end date cannot be before its start date' })
    }
    if (resource.tableName === 'teachers' && data.user_id) await validateTeacherAccount(data.user_id)
    const item = await prisma.$transaction(async (tx) => {
      const created = await tx[resource.delegateName || getDelegateName(resource.path)].create({ data })
      await writeAudit(tx, {
        tableName: resource.tableName,
        recordId: created.id,
        action: 'INSERT',
        actorUserId: req.auth.userId,
        newData: created,
      })
      return created
    })

    res.status(201).json({ item })
  })

  router.get(`${resource.path}/:id`, authenticate, requireRoles(...officeRoles), async (req, res) => {
    const id = parseId(req.params.id)
    const item = await resource.delegate.findUnique({ where: { id }, include: resource.include })
    if (!item) return res.status(404).json({ error: 'Record not found' })
    return res.json({ item })
  })

  router.patch(`${resource.path}/:id`, authenticate, requireRoles(...officeRoles), async (req, res) => {
    const id = parseId(req.params.id)
    const data = nonEmptyUpdate(resource.schema).parse(req.body)
    if (resource.tableName === 'teachers' && data.user_id) await validateTeacherAccount(data.user_id)
    const item = await prisma.$transaction(async (tx) => {
      const oldData = await tx[resource.delegateName || getDelegateName(resource.path)].findUnique({
        where: { id },
      })
      if (!oldData) return null
      if (resource.tableName === 'school_years') {
        const startDate = data.start_date ?? oldData.start_date
        const endDate = data.end_date ?? oldData.end_date
        if (startDate > endDate) {
          const error = new Error('School year start date must be on or before its end date')
          error.status = 400
          throw error
        }
      }
      if (resource.tableName === 'enrollments') {
        const startDate = data.enrollment_date ?? oldData.enrollment_date
        const endDate = data.end_date === undefined ? oldData.end_date : data.end_date
        if (endDate && endDate < startDate) {
          const error = new Error('Enrollment end date cannot be before its start date')
          error.status = 400
          throw error
        }
      }
      const updated = await tx[resource.delegateName || getDelegateName(resource.path)].update({
        where: { id },
        data,
      })
      await writeAudit(tx, {
        tableName: resource.tableName,
        recordId: id,
        action: 'UPDATE',
        actorUserId: req.auth.userId,
        oldData,
        newData: updated,
      })
      return updated
    })

    if (!item) return res.status(404).json({ error: 'Record not found' })
    return res.json({ item })
  })

  router.delete(`${resource.path}/:id`, authenticate, requireRoles(...officeRoles), async (req, res) => {
    const id = parseId(req.params.id)
    const item = await prisma.$transaction(async (tx) => {
      const oldData = await tx[getDelegateName(resource.path)].findUnique({ where: { id } })
      if (!oldData) return null
      const updated = await tx[getDelegateName(resource.path)].update({
        where: { id },
        data: resource.deactivate,
      })
      await writeAudit(tx, {
        tableName: resource.tableName,
        recordId: id,
        action: 'UPDATE',
        actorUserId: req.auth.userId,
        oldData,
        newData: updated,
      })
      return updated
    })

    if (!item) return res.status(404).json({ error: 'Record not found' })
    return res.json({ item })
  })
}

function getDelegateName(path) {
  return {
    '/students': 'students',
    '/teachers': 'teachers',
    '/classes': 'classes',
    '/subjects': 'subjects',
    '/school-years': 'school_years',
    '/enrollments': 'enrollments',
  }[path]
}

function parseId(value) {
  const result = idValue.safeParse(value)
  if (!result.success) {
    const error = new Error('Invalid record ID')
    error.status = 400
    throw error
  }
  return result.data
}

async function validateTeacherAccount(userId) {
  const user = await prisma.app_users.findUnique({
    where: { id: userId },
    select: { active: true, user_roles: { select: { roles: { select: { name: true } } } } },
  })
  if (!user?.active || !user.user_roles.some(({ roles }) => roles.name === 'TEACHER')) {
    const error = new Error('The linked account must be active and have the TEACHER profile')
    error.status = 400
    throw error
  }
}

function parsePositiveInteger(value, defaultValue, maximum) {
  if (value === undefined) return defaultValue
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    const error = new Error(`Value must be an integer between 1 and ${maximum}`)
    error.status = 400
    throw error
  }
  return parsed
}

function schoolToday() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Fortaleza',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]))
  return new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00.000Z`)
}

function isCalendarDate(value) {
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function buildWhere(query, resource) {
  const where = {}
  const search = typeof query.q === 'string' ? query.q.trim().slice(0, 120) : ''
  if (search && resource.searchable.length) {
    where.OR = resource.searchable.map((field) => ({ [field]: { contains: search, mode: 'insensitive' } }))
  }

  for (const [field, type] of Object.entries(resource.filters)) {
    const value = query[field]
    if (value === undefined) continue
    if (type === 'boolean' && (value === 'true' || value === 'false')) {
      where[field] = value === 'true'
    } else if (type === 'id' && typeof value === 'string' && /^[1-9]\d*$/.test(value)) {
      where[field] = BigInt(value)
    } else if (type === 'status' && typeof value === 'string') {
      where[field] = value
    } else {
      const error = new Error(`Invalid filter: ${field}`)
      error.status = 400
      throw error
    }
  }
  return where
}

export default router
