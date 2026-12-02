import { Router } from 'express'
import prisma from '../config/prisma.js'
import authenticate from '../middleware/authenticate.js'
import requireRoles from '../middleware/requireRoles.js'

const router = Router()

router.use(authenticate, requireRoles('ADMIN', 'COORDINATOR', 'SECRETARY'))

router.get('/', async (_req, res) => {
  const settings = await prisma.school_settings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  })
  if (!settings) return res.status(404).json({ error: 'School settings have not been initialized' })

  const today = localDate(new Date(), settings.timezone)
  const firstDay = new Date(`${shiftDate(today, -6)}T00:00:00.000Z`)
  const lastDay = new Date(`${today}T00:00:00.000Z`)
  const todayDate = new Date(`${today}T00:00:00.000Z`)

  const [
    activeStudents,
    activeTeachers,
    activeClasses,
    activeEnrollments,
    todayAttendance,
    weeklyAttendance,
  ] = await Promise.all([
    prisma.students.count({ where: { active: true } }),
    prisma.teachers.count({ where: { active: true } }),
    prisma.classes.count({ where: { active: true } }),
    prisma.enrollments.count({ where: { status: 'ACTIVE' } }),
    prisma.school_attendance.groupBy({
      by: ['status'],
      where: { attendance_date: todayDate },
      _count: { _all: true },
    }),
    prisma.school_attendance.groupBy({
      by: ['attendance_date', 'status'],
      where: { attendance_date: { gte: firstDay, lte: lastDay } },
      _count: { _all: true },
      orderBy: { attendance_date: 'asc' },
    }),
  ])

  const todayCounts = Object.fromEntries(
    todayAttendance.map(({ status, _count }) => [status.toLowerCase(), _count._all]),
  )
  const chartByDate = new Map()
  for (const row of weeklyAttendance) {
    const date = row.attendance_date.toISOString().slice(0, 10)
    const day = chartByDate.get(date) || { date, present: 0, late: 0, absent: 0, justified: 0 }
    if (row.status === 'PRESENT') day.present = row._count._all
    if (row.status === 'LATE') day.late = row._count._all
    if (row.status === 'ABSENT') day.absent = row._count._all
    if (row.status === 'JUSTIFIED') day.justified = row._count._all
    chartByDate.set(date, day)
  }
  const attendanceTrend = Array.from({ length: 7 }, (_, index) => {
    const date = shiftDate(today, index - 6)
    return chartByDate.get(date) || { date, present: 0, late: 0, absent: 0, justified: 0 }
  })

  res.json({
    date: today,
    counts: { activeStudents, activeTeachers, activeClasses, activeEnrollments },
    attendance: {
      present: todayCounts.present || 0,
      late: todayCounts.late || 0,
      absent: todayCounts.absent || 0,
      justified: todayCounts.justified || 0,
      pending: todayCounts.pending || 0,
    },
    attendanceTrend,
  })
})

function localDate(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return `${values.year}-${values.month}-${values.day}`
}

function shiftDate(date, amount) {
  const value = new Date(`${date}T00:00:00.000Z`)
  value.setUTCDate(value.getUTCDate() + amount)
  return value.toISOString().slice(0, 10)
}

export default router
