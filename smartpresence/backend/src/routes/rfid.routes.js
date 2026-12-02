import { createHash, randomBytes } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import prisma from '../config/prisma.js'
import authenticate from '../middleware/authenticate.js'
import authenticateDevice from '../middleware/authenticateDevice.js'
import requireRoles from '../middleware/requireRoles.js'
import { writeAudit } from '../services/audit.service.js'

const adminRouter = Router()
const deviceRouter = Router()
const maxDatabaseId = 9223372036854775807n
const officeRoles = ['ADMIN', 'COORDINATOR', 'SECRETARY']
const uidSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(/^[0-9A-F]{4,50}$/))
const deviceSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    device_type: z.enum(['ARDUINO', 'ESP32', 'OTHER']),
    location: z.string().trim().max(150).nullable().optional(),
  })
  .strict()
const cardSchema = z
  .object({
    uid: uidSchema,
    student_id: idValue().optional(),
  })
  .strict()

adminRouter.get('/devices', authenticate, requireRoles(...officeRoles), async (_req, res) => {
  const devices = await prisma.devices.findMany({
    select: { id: true, name: true, device_type: true, location: true, status: true, last_seen_at: true, created_at: true },
    orderBy: { id: 'desc' },
    take: 100,
  })
  return res.json({ items: devices })
})

adminRouter.post('/devices', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const input = deviceSchema.parse(req.body)
  const credential = randomBytes(32).toString('base64url')
  const device = await prisma.$transaction(async (tx) => {
    const created = await tx.devices.create({
      data: {
        ...input,
        credential_hash: digest(credential),
        status: 'ACTIVE',
      },
      select: { id: true, name: true, device_type: true, location: true, status: true, created_at: true },
    })
    await writeAudit(tx, {
      tableName: 'devices',
      recordId: created.id,
      action: 'INSERT',
      actorUserId: req.auth.userId,
      newData: created,
    })
    return created
  })
  res.set('Cache-Control', 'no-store')
  return res.status(201).json({ device, credential })
})

adminRouter.patch('/devices/:id/status', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const id = parseId(req.params.id)
  const input = z.object({ status: z.enum(['ACTIVE', 'BLOCKED', 'REVOKED']) }).strict().parse(req.body)
  const device = await prisma.$transaction(async (tx) => {
    const oldData = await tx.devices.findUnique({
      where: { id },
      select: { id: true, name: true, device_type: true, location: true, status: true },
    })
    if (!oldData) return null
    if (oldData.status === 'REVOKED' && input.status !== 'REVOKED') {
      const error = new Error('Revoked devices cannot be reactivated')
      error.status = 409
      throw error
    }
    const updated = await tx.devices.update({
      where: { id },
      data: { status: input.status },
      select: { id: true, name: true, device_type: true, location: true, status: true },
    })
    await writeAudit(tx, {
      tableName: 'devices',
      recordId: id,
      action: 'UPDATE',
      actorUserId: req.auth.userId,
      oldData,
      newData: updated,
    })
    return updated
  })
  if (!device) return res.status(404).json({ error: 'Device not found' })
  return res.json({ device })
})

adminRouter.get('/rfid/cards', authenticate, requireRoles(...officeRoles), async (_req, res) => {
  const [cards, activeAssignments] = await prisma.$transaction([
    prisma.rfid_cards.findMany({ orderBy: { id: 'desc' }, take: 100 }),
    prisma.rfid_assignments.findMany({
      where: { ended_at: null },
      include: { students: { select: { id: true, registration_number: true, full_name: true, active: true } } },
    }),
  ])
  const assignmentsByCard = new Map(activeAssignments.map((assignment) => [assignment.card_id.toString(), assignment]))
  return res.json({
    items: cards.map((card) => ({
      ...card,
      rfid_assignments: assignmentsByCard.get(card.id.toString()) || null,
    })),
  })
})

adminRouter.post('/rfid/cards', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const input = cardSchema.parse(req.body)
  const card = await prisma.$transaction(async (tx) => {
    const created = await tx.rfid_cards.create({ data: { uid: input.uid, status: 'ACTIVE' } })
    if (input.student_id) {
      await ensureAssignmentAvailable(tx, created.id, input.student_id)
      await tx.rfid_assignments.create({
        data: { card_id: created.id, student_id: input.student_id, assigned_by: BigInt(req.auth.userId) },
      })
    }
    await writeAudit(tx, {
      tableName: 'rfid_cards',
      recordId: created.id,
      action: 'INSERT',
      actorUserId: req.auth.userId,
      newData: { ...created, assigned_student_id: input.student_id },
    })
    return created
  })
  return res.status(201).json({ card })
})

adminRouter.patch('/rfid/cards/:id/status', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const id = parseId(req.params.id)
  const input = z.object({ status: z.enum(['ACTIVE', 'BLOCKED', 'LOST', 'REPLACED']) }).strict().parse(req.body)
  const card = await prisma.$transaction(async (tx) => {
    const oldData = await tx.rfid_cards.findUnique({ where: { id } })
    if (!oldData) return null
    const updated = await tx.rfid_cards.update({ where: { id }, data: { status: input.status } })
    await writeAudit(tx, {
      tableName: 'rfid_cards',
      recordId: id,
      action: 'UPDATE',
      actorUserId: req.auth.userId,
      oldData,
      newData: updated,
    })
    return updated
  })
  if (!card) return res.status(404).json({ error: 'Card not found' })
  return res.json({ card })
})

adminRouter.post('/rfid/cards/:id/assign', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const cardId = parseId(req.params.id)
  const input = z.object({ student_id: idValue() }).strict().parse(req.body)
  const assignment = await prisma.$transaction(async (tx) => {
    const card = await tx.rfid_cards.findUnique({ where: { id: cardId } })
    if (!card) return null
    if (card.status !== 'ACTIVE') {
      const error = new Error('Only active cards can be assigned')
      error.status = 409
      throw error
    }
    await ensureAssignmentAvailable(tx, cardId, input.student_id)
    const created = await tx.rfid_assignments.create({
      data: { card_id: cardId, student_id: input.student_id, assigned_by: BigInt(req.auth.userId) },
      include: { students: { select: { id: true, full_name: true, registration_number: true } } },
    })
    await writeAudit(tx, {
      tableName: 'rfid_assignments',
      recordId: created.id,
      action: 'INSERT',
      actorUserId: req.auth.userId,
      newData: created,
    })
    return created
  })
  if (!assignment) return res.status(404).json({ error: 'Card not found' })
  return res.status(201).json({ assignment })
})

adminRouter.post('/rfid/cards/:id/unassign', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const cardId = parseId(req.params.id)
  const input = z.object({ reason: z.string().trim().min(3).max(500) }).strict().parse(req.body)
  const assignment = await prisma.$transaction(async (tx) => {
    const oldData = await tx.rfid_assignments.findFirst({
      where: { card_id: cardId, ended_at: null },
    })
    if (!oldData) return null
    const updated = await tx.rfid_assignments.update({
      where: { id: oldData.id },
      data: { ended_at: new Date(), reason: input.reason },
    })
    await writeAudit(tx, {
      tableName: 'rfid_assignments',
      recordId: updated.id,
      action: 'UPDATE',
      actorUserId: req.auth.userId,
      oldData,
      newData: updated,
    })
    return updated
  })
  if (!assignment) return res.status(404).json({ error: 'Active card assignment not found' })
  return res.json({ assignment })
})

deviceRouter.post('/readings', authenticateDevice, async (req, res) => {
  const input = z.object({ uid: uidSchema, direction: z.enum(['IN', 'OUT']) }).strict().parse(req.body)
  const now = new Date()
  const settings = await prisma.school_settings.findUnique({ where: { id: 1 } })
  if (!settings) return res.status(503).json({ error: 'School settings are unavailable' })
  const local = localDateTime(now, settings.timezone)
  const todayDate = new Date(`${local.date}T00:00:00.000Z`)
  const entryMinute = settings.entry_time.getUTCHours() * 60 + settings.entry_time.getUTCMinutes()
  const exitMinute = settings.exit_time.getUTCHours() * 60 + settings.exit_time.getUTCMinutes()

  const recent = await prisma.rfid_readings.findFirst({
    where: {
      uid: input.uid,
      device_id: req.device.id,
      result: 'VALID',
      read_at: { gte: new Date(now.getTime() - 3000) },
    },
    select: { id: true },
  })
  if (recent) return finishReading(res, input.uid, req.device.id, null, null, 'ALREADY_REGISTERED', 409)

  const card = await prisma.rfid_cards.findUnique({ where: { uid: input.uid } })
  if (!card) return finishReading(res, input.uid, req.device.id, null, null, 'UNKNOWN_CARD', 404)
  if (card.status !== 'ACTIVE') return finishReading(res, input.uid, req.device.id, card.id, null, 'BLOCKED_CARD', 403)

  const assignment = await prisma.rfid_assignments.findFirst({
    where: { card_id: card.id, ended_at: null },
    include: { students: true },
  })
  const student = assignment?.students
  if (!student?.active) {
    return finishReading(res, input.uid, req.device.id, card.id, student?.id || null, 'INACTIVE_STUDENT', 403)
  }

  const enrollment = await prisma.enrollments.findFirst({
    where: {
      student_id: student.id,
      status: 'ACTIVE',
      school_years: { active: true, start_date: { lte: todayDate }, end_date: { gte: todayDate } },
    },
    orderBy: { id: 'desc' },
    select: { id: true },
  })
  if (!enrollment) {
    return finishReading(res, input.uid, req.device.id, card.id, student.id, 'INACTIVE_STUDENT', 403)
  }

  if (local.minutes < entryMinute || local.minutes > exitMinute) {
    return finishReading(res, input.uid, req.device.id, card.id, student.id, 'OUTSIDE_SCHEDULE', 403)
  }

  const attendance = await prisma.school_attendance.findUnique({
    where: { enrollment_id_attendance_date: { enrollment_id: enrollment.id, attendance_date: todayDate } },
  })

  if (input.direction === 'OUT' && !attendance?.check_in) {
    return finishReading(res, input.uid, req.device.id, card.id, student.id, 'OUTSIDE_SCHEDULE', 409)
  }
  if ((input.direction === 'IN' && attendance?.check_in) || (input.direction === 'OUT' && attendance?.check_out)) {
    return finishReading(res, input.uid, req.device.id, card.id, student.id, 'ALREADY_REGISTERED', 409)
  }
  if (input.direction === 'IN' && attendance && ['ABSENT', 'JUSTIFIED'].includes(attendance.status)) {
    return finishReading(res, input.uid, req.device.id, card.id, student.id, 'ALREADY_REGISTERED', 409)
  }

  try {
    await prisma.$transaction(async (tx) => {
      const status = input.direction === 'IN'
        ? local.minutes > entryMinute + settings.late_tolerance_minutes ? 'LATE' : 'PRESENT'
        : attendance.status
      if (attendance) {
        await tx.school_attendance.update({
          where: { id: attendance.id },
          data: input.direction === 'IN' ? { check_in: now, status } : { check_out: now },
        })
      } else {
        await tx.school_attendance.create({
          data: {
            enrollment_id: enrollment.id,
            attendance_date: todayDate,
            check_in: now,
            status,
          },
        })
      }
      await tx.rfid_readings.create({
        data: {
          uid: input.uid,
          card_id: card.id,
          student_id: student.id,
          device_id: req.device.id,
          result: 'VALID',
          read_at: now,
        },
      })
    }, { isolationLevel: 'Serializable' })
  } catch (error) {
    if (error.code !== 'P2002' && error.code !== 'P2034') throw error
    return finishReading(res, input.uid, req.device.id, card.id, student.id, 'ALREADY_REGISTERED', 409)
  }

  return res.json({
    result: 'VALID',
    direction: input.direction,
    attendance_status: input.direction === 'IN'
      ? local.minutes > entryMinute + settings.late_tolerance_minutes ? 'LATE' : 'PRESENT'
      : attendance.status,
    student_name: student.full_name,
  })
})

async function finishReading(res, uid, deviceId, cardId, studentId, result, statusCode) {
  await prisma.rfid_readings.create({
    data: {
      uid,
      device_id: deviceId,
      card_id: cardId,
      student_id: studentId,
      result,
    },
  })
  return res.status(statusCode).json({ result, message: resultMessage(result) })
}

async function ensureAssignmentAvailable(tx, cardId, studentId) {
  const [cardAssignment, studentAssignment, student] = await Promise.all([
    tx.rfid_assignments.findFirst({ where: { card_id: cardId, ended_at: null }, select: { id: true } }),
    tx.rfid_assignments.findFirst({ where: { student_id: studentId, ended_at: null }, select: { id: true } }),
    tx.students.findUnique({ where: { id: studentId }, select: { id: true, active: true } }),
  ])
  if (!student || !student.active) {
    const error = new Error('An active student is required for card assignment')
    error.status = 400
    throw error
  }
  if (cardAssignment || studentAssignment) {
    const error = new Error('A card or student already has an active assignment')
    error.status = 409
    throw error
  }
}

function idValue() {
  return z.union([
    z.string().regex(/^[1-9]\d*$/),
    z.number().int().positive().safe(),
  ]).transform((value) => BigInt(value)).refine((value) => value <= maxDatabaseId, { message: 'ID is out of range' })
}

function parseId(value) {
  const result = idValue().safeParse(value)
  if (!result.success) {
    const error = new Error('Invalid record ID')
    error.status = 400
    throw error
  }
  return result.data
}

function digest(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function localDateTime(date, timeZone) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date).map(({ type, value }) => [type, value]))
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    minutes: Number(values.hour) * 60 + Number(values.minute),
  }
}

function resultMessage(result) {
  return {
    UNKNOWN_CARD: 'Card is not registered',
    BLOCKED_CARD: 'Card is blocked or inactive',
    INACTIVE_STUDENT: 'Student has no active enrollment',
    OUTSIDE_SCHEDULE: 'Reading is outside the configured schedule',
    ALREADY_REGISTERED: 'This attendance event was already registered',
  }[result] || 'Device is not authorized'
}

export { adminRouter, deviceRouter }
