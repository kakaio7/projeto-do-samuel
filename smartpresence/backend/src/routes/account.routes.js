import { Router } from 'express'
import { z } from 'zod'
import prisma from '../config/prisma.js'
import { hashPassword, verifyPassword } from '../auth/password.js'
import authenticate from '../middleware/authenticate.js'
import { writeAudit } from '../services/audit.service.js'

const router = Router()
const passwordSchema = z.object({
  current_password: z.string().min(1).max(1024),
  new_password: z.string().min(12).max(128),
}).strict()

router.use(authenticate)

router.post('/change-password', async (req, res) => {
  const input = passwordSchema.parse(req.body)
  const userId = BigInt(req.auth.userId)
  const user = await prisma.app_users.findUnique({
    where: { id: userId },
    select: { id: true, full_name: true, email: true, password_hash: true, active: true },
  })
  if (!user || !user.active || !(await verifyPassword(input.current_password, user.password_hash))) {
    return res.status(401).json({ error: 'Current password is incorrect' })
  }

  const passwordHash = await hashPassword(input.new_password)
  await prisma.$transaction(async (tx) => {
    await tx.app_users.update({
      where: { id: userId },
      data: { password_hash: passwordHash, must_change_password: false, failed_login_attempts: 0, locked_until: null },
    })
    await writeAudit(tx, {
      tableName: 'app_users',
      recordId: userId,
      action: 'UPDATE',
      actorUserId: userId,
      oldData: { id: userId, email: user.email, password_changed: false },
      newData: { id: userId, email: user.email, password_changed: true },
    })
  })
  return res.json({ message: 'Password updated successfully' })
})

export default router
