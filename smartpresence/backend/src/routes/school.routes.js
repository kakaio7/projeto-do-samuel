import { Router } from 'express'
import { z } from 'zod'
import prisma from '../config/prisma.js'
import authenticate from '../middleware/authenticate.js'
import requireRoles from '../middleware/requireRoles.js'
import { writeAudit } from '../services/audit.service.js'

const router = Router()
const officeRoles = ['ADMIN', 'COORDINATOR', 'SECRETARY']
const maxDatabaseId = 9223372036854775807n
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isCalendarDate).transform(toDate)
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

router.get('/class-subjects', authenticate, requireRoles(...officeRoles), async (_req, res) => {
  const items = await prisma.class_subjects.findMany({
    include: { classes: true, subjects: true, teachers: true },
    orderBy: { id: 'desc' },
    take: 100,
  })
  return res.json({ items })
})

router.post('/class-subjects', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const input = z.object({
    class_id: idValue(),
    subject_id: idValue(),
    teacher_id: idValue(),
  }).strict().parse(req.body)
  const item = await prisma.$transaction(async (tx) => {
    const created = await tx.class_subjects.create({ data: input })
    await writeAudit(tx, {
      tableName: 'class_subjects',
      recordId: created.id,
      action: 'INSERT',
      actorUserId: req.auth.userId,
      newData: created,
    })
    return created
  })
  return res.status(201).json({ item })
})

router.patch('/class-subjects/:id', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const id = parseId(req.params.id)
  const input = z.object({ active: z.boolean() }).strict().parse(req.body)
  const item = await prisma.$transaction(async (tx) => {
    const oldData = await tx.class_subjects.findUnique({ where: { id } })
    if (!oldData) return null
    const updated = await tx.class_subjects.update({ where: { id }, data: input })
    await writeAudit(tx, {
      tableName: 'class_subjects',
      recordId: id,
      action: 'UPDATE',
      actorUserId: req.auth.userId,
      oldData,
      newData: updated,
    })
    return updated
  })
  if (!item) return res.status(404).json({ error: 'Class subject not found' })
  return res.json({ item })
})

router.get('/lessons', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const where = {}
  if (req.query.date !== undefined) where.lesson_date = dateSchema.parse(req.query.date)
  if (req.query.class_id !== undefined) where.class_id = parseId(req.query.class_id)
  const items = await prisma.lessons.findMany({
    where,
    include: { classes: true, class_subjects: { include: { subjects: true, teachers: true } } },
    orderBy: [{ lesson_date: 'desc' }, { start_time: 'asc' }],
    take: 100,
  })
  return res.json({ items })
})

router.post('/lessons', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const input = z.object({
    class_subject_id: idValue(),
    class_id: idValue(),
    lesson_date: dateSchema,
    start_time: timeSchema,
    end_time: timeSchema,
    description: z.string().trim().nullable().optional(),
  }).strict().parse(req.body)
  const start = minuteOfDay(input.start_time)
  const end = minuteOfDay(input.end_time)
  if (start >= end || start < 7 * 60 + 20 || end > 17 * 60) {
    return res.status(400).json({ error: 'Lesson time must be between 07:20 and 17:00, with start before end' })
  }
  const item = await prisma.$transaction(async (tx) => {
    const created = await tx.lessons.create({
      data: {
        ...input,
        start_time: toTimeDate(start),
        end_time: toTimeDate(end),
      },
    })
    await writeAudit(tx, {
      tableName: 'lessons',
      recordId: created.id,
      action: 'INSERT',
      actorUserId: req.auth.userId,
      newData: created,
    })
    return created
  })
  return res.status(201).json({ item })
})

router.patch('/lessons/:id/status', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const id = parseId(req.params.id)
  const input = z.object({
    status: z.enum(['SCHEDULED', 'IN_PROGRESS', 'FINISHED', 'CANCELLED']),
  }).strict().parse(req.body)
  const item = await prisma.$transaction(async (tx) => {
    const oldData = await tx.lessons.findUnique({ where: { id } })
    if (!oldData) return null
    const updated = await tx.lessons.update({ where: { id }, data: input })
    await writeAudit(tx, {
      tableName: 'lessons',
      recordId: id,
      action: 'UPDATE',
      actorUserId: req.auth.userId,
      oldData,
      newData: updated,
    })
    return updated
  })
  if (!item) return res.status(404).json({ error: 'Lesson not found' })
  return res.json({ item })
})

router.get('/lessons/:id/attendance', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const lesson = await prisma.lessons.findUnique({
    where: { id: parseId(req.params.id) },
    include: { classes: true, class_subjects: { include: { subjects: true, teachers: true } } },
  })
  if (!lesson) return res.status(404).json({ error: 'Lesson not found' })
  const [enrollments, records] = await Promise.all([
    prisma.enrollments.findMany({
      where: {
        class_id: lesson.class_id,
        status: 'ACTIVE',
        school_years: { active: true, start_date: { lte: lesson.lesson_date }, end_date: { gte: lesson.lesson_date } },
      },
      include: { students: { select: { id: true, full_name: true, registration_number: true } } },
      orderBy: { students: { full_name: 'asc' } },
    }),
    prisma.lesson_attendance.findMany({ where: { lesson_id: lesson.id, class_id: lesson.class_id } }),
  ])
  const byEnrollment = new Map(records.map((record) => [record.enrollment_id.toString(), record]))
  return res.json({
    lesson,
    items: enrollments.map((enrollment) => ({
      enrollment_id: enrollment.id,
      student: enrollment.students,
      attendance: byEnrollment.get(enrollment.id.toString()) || null,
      status: byEnrollment.get(enrollment.id.toString())?.status || 'PENDING',
    })),
  })
})

router.patch('/lessons/:lessonId/attendance/:enrollmentId', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const lessonId = parseId(req.params.lessonId)
  const enrollmentId = parseId(req.params.enrollmentId)
  const input = z.object({
    status: z.enum(['PRESENT', 'LATE', 'ABSENT', 'JUSTIFIED']),
    observation: z.string().trim().nullable().optional(),
    correction_reason: z.string().trim().min(3).max(500).optional(),
  }).strict().parse(req.body)

  const item = await prisma.$transaction(async (tx) => {
    const lesson = await tx.lessons.findUnique({ where: { id: lessonId } })
    if (!lesson || lesson.status === 'CANCELLED') return null
    const existing = await tx.lesson_attendance.findUnique({
      where: { enrollment_id_lesson_id: { enrollment_id: enrollmentId, lesson_id: lessonId } },
    })
    if (existing && existing.status !== input.status && !input.correction_reason) {
      const error = new Error('A correction reason is required to change an existing attendance record')
      error.status = 400
      throw error
    }
    const data = {
      status: input.status,
      observation: input.observation,
      recorded_at: new Date(),
      changed_by: BigInt(req.auth.userId),
      correction_reason: input.correction_reason,
    }
    const saved = existing
      ? await tx.lesson_attendance.update({ where: { id: existing.id }, data })
      : await tx.lesson_attendance.create({
          data: {
            ...data,
            enrollment_id: enrollmentId,
            class_id: lesson.class_id,
            lesson_id: lessonId,
          },
        })
    await writeAudit(tx, {
      tableName: 'lesson_attendance',
      recordId: saved.id,
      action: existing ? 'UPDATE' : 'INSERT',
      actorUserId: req.auth.userId,
      ...(existing ? { oldData: existing } : {}),
      newData: saved,
    })
    return saved
  })
  if (!item) return res.status(404).json({ error: 'Lesson not found or is cancelled' })
  return res.json({ item })
})

router.post('/lessons/:id/attendance/close', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const lessonId = parseId(req.params.id)
  const settings = await prisma.school_settings.findUnique({ where: { id: 1 }, select: { timezone: true } })
  if (!settings) return res.status(503).json({ error: 'School settings are unavailable' })
  const result = await prisma.$transaction(async (tx) => {
    const lesson = await tx.lessons.findUnique({ where: { id: lessonId } })
    if (!lesson || lesson.status === 'CANCELLED') return null
    if (lesson.lesson_date > localToday(settings.timezone)) {
      const error = new Error('A future lesson cannot be closed')
      error.status = 400
      throw error
    }
    const enrollments = await tx.enrollments.findMany({
      where: {
        class_id: lesson.class_id,
        status: 'ACTIVE',
        school_years: { active: true, start_date: { lte: lesson.lesson_date }, end_date: { gte: lesson.lesson_date } },
      },
      select: { id: true },
    })
    let markedAbsent = 0
    for (const enrollment of enrollments) {
      const existing = await tx.lesson_attendance.findUnique({
        where: { enrollment_id_lesson_id: { enrollment_id: enrollment.id, lesson_id: lesson.id } },
      })
      if (existing) continue
      const absent = await tx.lesson_attendance.create({
        data: {
          enrollment_id: enrollment.id,
          class_id: lesson.class_id,
          lesson_id: lesson.id,
          status: 'ABSENT',
          changed_by: BigInt(req.auth.userId),
          correction_reason: 'Ausência registrada no fechamento da chamada',
        },
      })
      await writeAudit(tx, {
        tableName: 'lesson_attendance',
        recordId: absent.id,
        action: 'INSERT',
        actorUserId: req.auth.userId,
        newData: absent,
      })
      markedAbsent += 1
    }
    const updatedLesson = lesson.status === 'FINISHED'
      ? lesson
      : await tx.lessons.update({ where: { id: lesson.id }, data: { status: 'FINISHED' } })
    if (lesson.status !== 'FINISHED') {
      await writeAudit(tx, {
        tableName: 'lessons',
        recordId: lesson.id,
        action: 'UPDATE',
        actorUserId: req.auth.userId,
        oldData: lesson,
        newData: updatedLesson,
      })
    }
    return { lesson: updatedLesson, markedAbsent }
  })
  if (!result) return res.status(404).json({ error: 'Lesson not found or is cancelled' })
  return res.json(result)
})

router.get('/attendance/school', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const settings = await prisma.school_settings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  })
  if (!settings) return res.status(503).json({ error: 'School settings are unavailable' })
  const date = req.query.date === undefined ? localToday(settings.timezone) : dateSchema.parse(req.query.date)
  const [enrollments, records] = await Promise.all([
    prisma.enrollments.findMany({
      where: {
        status: 'ACTIVE',
        school_years: { active: true, start_date: { lte: date }, end_date: { gte: date } },
        classes: { active: true },
      },
      include: { students: { select: { id: true, full_name: true, registration_number: true } }, classes: true },
      orderBy: [{ classes: { name: 'asc' } }, { students: { full_name: 'asc' } }],
      take: 1000,
    }),
    prisma.school_attendance.findMany({ where: { attendance_date: date } }),
  ])
  const byEnrollment = new Map(records.map((record) => [record.enrollment_id.toString(), record]))
  return res.json({
    date: date.toISOString().slice(0, 10),
    items: enrollments.map((enrollment) => ({
      enrollment_id: enrollment.id,
      student: enrollment.students,
      class: enrollment.classes,
      attendance: byEnrollment.get(enrollment.id.toString()) || null,
      status: byEnrollment.get(enrollment.id.toString())?.status || 'PENDING',
    })),
  })
})

router.get('/students/:studentId/attendance', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const studentId = parseId(req.params.studentId)
  const student = await prisma.students.findUnique({
    where: { id: studentId },
    select: { id: true, full_name: true, registration_number: true },
  })
  if (!student) return res.status(404).json({ error: 'Student not found' })

  const [enrollments, schoolRecords, lessonRecords] = await Promise.all([
    prisma.enrollments.findMany({
      where: { student_id: studentId },
      include: { classes: true, school_years: true },
      orderBy: { enrollment_date: 'desc' },
    }),
    prisma.school_attendance.findMany({
      where: { enrollments: { student_id: studentId } },
      include: { enrollments: { include: { classes: true } } },
      orderBy: { attendance_date: 'desc' },
      take: 500,
    }),
    prisma.lesson_attendance.findMany({
      where: { enrollments: { student_id: studentId } },
      include: {
        lessons: { include: { class_subjects: { include: { subjects: true } } } },
        classes: true,
      },
      orderBy: { lessons: { lesson_date: 'desc' } },
      take: 500,
    }),
  ])
  return res.json({
    student,
    enrollments,
    schoolAttendance: schoolRecords,
    lessonAttendance: lessonRecords,
  })
})

router.get('/reports/attendance', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const settings = await prisma.school_settings.findUnique({
    where: { id: 1 },
    select: { timezone: true, exit_time: true },
  })
  if (!settings) return res.status(503).json({ error: 'School settings are unavailable' })
  const today = localToday(settings.timezone)
  const start = req.query.start === undefined
    ? new Date(today.getTime() - 6 * 24 * 60 * 60 * 1000)
    : dateSchema.parse(req.query.start)
  const end = req.query.end === undefined ? today : dateSchema.parse(req.query.end)
  if (start > end) return res.status(400).json({ error: 'Start date must be on or before end date' })
  const where = { attendance_date: { gte: start, lte: end } }
  if (req.query.class_id !== undefined) {
    where.enrollments = { class_id: parseId(req.query.class_id) }
  }
  const [byDay, byStatus, classes] = await Promise.all([
    prisma.school_attendance.groupBy({
      by: ['attendance_date', 'status'],
      where,
      _count: { _all: true },
      orderBy: { attendance_date: 'asc' },
    }),
    prisma.school_attendance.groupBy({
      by: ['status'],
      where,
      _count: { _all: true },
    }),
    prisma.classes.findMany({
      where: { active: true },
      select: { id: true, name: true, school_year_id: true },
      orderBy: { name: 'asc' },
      take: 200,
    }),
  ])
  const summary = Object.fromEntries(byStatus.map(({ status, _count }) => [status.toLowerCase(), _count._all]))
  const chart = new Map()
  for (const row of byDay) {
    const key = row.attendance_date.toISOString().slice(0, 10)
    const item = chart.get(key) || { date: key, present: 0, late: 0, absent: 0, justified: 0, pending: 0 }
    item[row.status.toLowerCase()] = row._count._all
    chart.set(key, item)
  }
  return res.json({
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
    summary: {
      present: summary.present || 0,
      late: summary.late || 0,
      absent: summary.absent || 0,
      justified: summary.justified || 0,
      pending: summary.pending || 0,
    },
    trend: [...chart.values()],
    classes,
  })
})

router.patch('/attendance/school/:enrollmentId', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const enrollmentId = parseId(req.params.enrollmentId)
  const input = z.object({
    date: dateSchema,
    status: z.enum(['PRESENT', 'LATE', 'ABSENT', 'JUSTIFIED']),
    reason: z.string().trim().min(3).max(500).optional(),
  }).strict().parse(req.body)
  const result = await prisma.$transaction(async (tx) => {
    const enrollment = await tx.enrollments.findUnique({ where: { id: enrollmentId } })
    if (!enrollment) return null
    const activeYear = await tx.school_years.findFirst({
      where: { id: enrollment.school_year_id, active: true, start_date: { lte: input.date }, end_date: { gte: input.date } },
      select: { id: true },
    })
    if (!activeYear) return null
    const key = { enrollment_id: enrollmentId, attendance_date: input.date }
    const existing = await tx.school_attendance.findUnique({ where: { enrollment_id_attendance_date: key } })
    if (existing && existing.status !== input.status && !input.reason) {
      const error = new Error('A correction reason is required to change an existing attendance record')
      error.status = 400
      throw error
    }
    const saved = existing
      ? await tx.school_attendance.update({ where: { id: existing.id }, data: { status: input.status } })
      : await tx.school_attendance.create({ data: { ...key, status: input.status } })
    await writeAudit(tx, {
      tableName: 'school_attendance',
      recordId: saved.id,
      action: existing ? 'UPDATE' : 'INSERT',
      actorUserId: req.auth.userId,
      ...(existing ? { oldData: existing } : {}),
      newData: input.reason ? { ...saved, correction_reason: input.reason } : saved,
    })
    return saved
  })
  if (!result) return res.status(404).json({ error: 'Enrollment not found' })
  return res.json({ item: result })
})

router.post('/attendance/school/close', authenticate, requireRoles(...officeRoles), async (req, res) => {
  const input = z.object({ date: dateSchema }).strict().parse(req.body)
  const settings = await prisma.school_settings.findUnique({ where: { id: 1 }, select: { timezone: true } })
  if (!settings) return res.status(503).json({ error: 'School settings are unavailable' })
  const today = localToday(settings.timezone)
  if (input.date > today) return res.status(400).json({ error: 'A future school date cannot be closed' })
  if (input.date.getTime() === today.getTime() && localMinuteOfDay(settings.timezone) <
    settings.exit_time.getUTCHours() * 60 + settings.exit_time.getUTCMinutes()) {
    return res.status(400).json({ error: 'Today attendance can be closed after the configured exit time' })
  }
  const result = await prisma.$transaction(async (tx) => {
    const enrollments = await tx.enrollments.findMany({
      where: {
        status: 'ACTIVE',
        school_years: { active: true, start_date: { lte: input.date }, end_date: { gte: input.date } },
        classes: { active: true },
      },
      select: { id: true },
    })
    let markedAbsent = 0
    for (const enrollment of enrollments) {
      const key = { enrollment_id: enrollment.id, attendance_date: input.date }
      const existing = await tx.school_attendance.findUnique({
        where: { enrollment_id_attendance_date: key },
      })
      if (existing && existing.status !== 'PENDING') continue
      const saved = existing
        ? await tx.school_attendance.update({ where: { id: existing.id }, data: { status: 'ABSENT' } })
        : await tx.school_attendance.create({ data: { ...key, status: 'ABSENT' } })
      await writeAudit(tx, {
        tableName: 'school_attendance',
        recordId: saved.id,
        action: existing ? 'UPDATE' : 'INSERT',
        actorUserId: req.auth.userId,
        ...(existing ? { oldData: existing } : {}),
        newData: saved,
      })
      markedAbsent += 1
    }
    return { markedAbsent, eligibleEnrollments: enrollments.length }
  })
  return res.json(result)
})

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

function isCalendarDate(value) {
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function toDate(value) {
  return new Date(`${value}T00:00:00.000Z`)
}

function minuteOfDay(value) {
  const [hours, minutes] = value.split(':').map(Number)
  return hours * 60 + minutes
}

function toTimeDate(minutes) {
  return new Date(Date.UTC(1970, 0, 1, Math.floor(minutes / 60), minutes % 60))
}

function localToday(timeZone) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]))
  return toDate(`${values.year}-${values.month}-${values.day}`)
}

function localMinuteOfDay(timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]))
  return Number(parts.hour) * 60 + Number(parts.minute)
}

export default router
