import { Router } from 'express'
import { z } from 'zod'
import prisma from '../config/prisma.js'
import authenticate from '../middleware/authenticate.js'
import requireRoles from '../middleware/requireRoles.js'
import { writeAudit } from '../services/audit.service.js'

const router = Router()
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/
const settingsSchema = z
  .object({
    school_name: z.string().trim().min(1).max(180),
    entry_time: z.string().regex(timePattern),
    exit_time: z.string().regex(timePattern),
    late_tolerance_minutes: z.number().int().min(0).max(180),
  })
  .strict()

router.use(authenticate, requireRoles('ADMIN', 'COORDINATOR'))

router.get('/', async (_req, res) => {
  const settings = await prisma.school_settings.findUnique({ where: { id: 1 } })
  if (!settings) return res.status(404).json({ error: 'School settings have not been initialized' })
  return res.json({ settings })
})

router.patch('/', async (req, res) => {
  const input = settingsSchema.parse(req.body)
  const entryTime = toTime(input.entry_time)
  const exitTime = toTime(input.exit_time)
  if (entryTime >= exitTime) {
    return res.status(400).json({ error: 'Entry time must be earlier than exit time' })
  }

  const settings = await prisma.$transaction(async (tx) => {
    const oldData = await tx.school_settings.findUnique({ where: { id: 1 } })
    if (!oldData) return null
    const updated = await tx.school_settings.update({
      where: { id: 1 },
      data: {
        school_name: input.school_name,
        entry_time: toTimeDate(entryTime),
        exit_time: toTimeDate(exitTime),
        late_tolerance_minutes: input.late_tolerance_minutes,
      },
    })
    await writeAudit(tx, {
      tableName: 'school_settings',
      recordId: 1,
      action: 'UPDATE',
      actorUserId: req.auth.userId,
      oldData,
      newData: updated,
    })
    return updated
  })

  if (!settings) return res.status(404).json({ error: 'School settings have not been initialized' })
  return res.json({ settings })
})

function toTime(value) {
  const [hours, minutes] = value.split(':').map(Number)
  return hours * 60 + minutes
}

function toTimeDate(minutes) {
  return new Date(Date.UTC(1970, 0, 1, Math.floor(minutes / 60), minutes % 60))
}

export default router
