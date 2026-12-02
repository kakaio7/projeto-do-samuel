import express from 'express'
import rateLimit from 'express-rate-limit'
import { login } from '../controllers/auth.controller.js'

const authRoutes = express.Router()
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
})

authRoutes.post('/login', loginLimiter, login)

export default authRoutes
