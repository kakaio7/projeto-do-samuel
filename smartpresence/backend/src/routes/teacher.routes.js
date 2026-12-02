import { Router } from 'express'
import { z } from 'zod'
import prisma from '../config/prisma.js'
import authenticate from '../middleware/authenticate.js'
import requireRoles from '../middleware/requireRoles.js'
import { writeAudit } from '../services/audit.service.js'

const router = Router()
const maxDatabaseId = 9223372036854775807n
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isCalendarDate).transform(toDate)

router.use(authenticate, requireRoles('TEACHER'))

router.get('/lessons', async (req, res) => {
  const teacher = await getTeacher(req)
  const settings = await prisma.school_settings.findUnique({ where: { id: 1 }, select: { timezone: true } })
  if (!settings) return res.status(503).json({ error: 'School settings are unavailable' })
  const date = req.query.date === undefined ? localToday(settings.timezone) : dateSchema.parse(req.query.date)
  const items = await prisma.lessons.findMany({
    where: {
      lesson_date: date,
      class_subjects: { teacher_id: teacher.id, active: true },
      status: { not: 'CANCELLED' },
    },
    include: { classes: true, class_subjects: { include: { subjects: true } } },
    orderBy: { start_time: 'asc' },
  })
  return res.json({ date: date.toISOString().slice(0, 10), items })
})

router.get('/lessons/:id/attendance', async (req, res) => {
  const teacher = await getTeacher(req)
  const lesson = await assignedLesson(teacher.id, parseId(req.params.id))
  if (!lesson) return res.status(404).json({ error: 'Assigned lesson not found' })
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

router.patch('/lessons/:lessonId/attendance/:enrollmentId', async (req, res) => {
  const teacher = await getTeacher(req)
  const lessonId = parseId(req.params.lessonId)
  const enrollmentId = parseId(req.params.enrollmentId)
  const input = z.object({
    status: z.enum(['PRESENT', 'LATE', 'ABSENT', 'JUSTIFIED']),
    observation: z.string().trim().nullable().optional(),
    correction_reason: z.string().trim().min(3).max(500).optional(),
  }).strict().parse(req.body)
  const item = await prisma.$transaction(async (tx) => {
    const lesson = await tx.lessons.findFirst({
      where: { id: lessonId, class_subjects: { teacher_id: teacher.id, active: true } },
    })
    if (!lesson || lesson.status === 'CANCELLED') return null
    const enrollment = await tx.enrollments.findFirst({
      where: {
        id: enrollmentId,
        class_id: lesson.class_id,
        status: 'ACTIVE',
        school_years: { active: true, start_date: { lte: lesson.lesson_date }, end_date: { gte: lesson.lesson_date } },
      },
      select: { id: true },
    })
    if (!enrollment) return null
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
  if (!item) return res.status(404).json({ error: 'Assigned lesson or active enrollment not found' })
  return res.json({ item })
})

router.post('/lessons/:id/attendance/close', async (req, res) => {
  const teacher = await getTeacher(req)
  const lessonId = parseId(req.params.id)
  const result = await prisma.$transaction(async (tx) => {
    const lesson = await tx.lessons.findFirst({
      where: { id: lessonId, class_subjects: { teacher_id: teacher.id, active: true } },
    })
    if (!lesson || lesson.status === 'CANCELLED') return null
    const settings = await tx.school_settings.findUnique({ where: { id: 1 }, select: { timezone: true } })
    if (!settings) {
      const error = new Error('School settings are unavailable')
      error.status = 503
      throw error
    }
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
  if (!result) return res.status(404).json({ error: 'Assigned lesson not found or is cancelled' })
  return res.json(result)
})

async function getTeacher(req) {
  const teacher = await prisma.teachers.findUnique({
    where: { user_id: BigInt(req.auth.userId) },
    select: { id: true, active: true },
  })
  if (!teacher?.active) {
    const error = new Error('This account is not linked to an active teacher profile')
    error.status = 403
    throw error
  }
  return teacher
}

async function assignedLesson(teacherId, lessonId) {
  return prisma.lessons.findFirst({
    where: { id: lessonId, class_subjects: { teacher_id: teacherId, active: true } },
    include: { classes: true, class_subjects: { include: { subjects: true } } },
  })
}

function parseId(value) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    const error = new Error('Invalid record ID')
    error.status = 400
    throw error
  }
  const parsed = BigInt(value)
  if (parsed > maxDatabaseId) {
    const error = new Error('Invalid record ID')
    error.status = 400
    throw error
  }
  return parsed
}

function isCalendarDate(value) {
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function toDate(value) {
  return new Date(`${value}T00:00:00.000Z`)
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

export default router
