import { z } from 'zod'
import authService from '../auth/auth.service.js'

const loginSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(1).max(1024),
})

async function login(req, res) {
  const parsed = loginSchema.safeParse(req.body)

  if (!parsed.success) {
    return res.status(400).json({ error: 'A valid email and password are required' })
  }

  const result = await authService.login(parsed.data)

  if (result.type === 'invalid_credentials') {
    return res.status(401).json({ error: 'Invalid email or password' })
  }

  if (result.type === 'locked') {
    res.set('Retry-After', String(result.retryAfterSeconds))
    return res.status(423).json({ error: 'Account temporarily locked' })
  }

  if (result.type === 'no_role') {
    return res.status(403).json({ error: 'No access profile is assigned to this account' })
  }

  return res.json({
    accessToken: result.accessToken,
    tokenType: 'Bearer',
    expiresIn: 900,
    user: result.user,
  })
}

export { login }
