import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import env from './config/env.js'
import healthRoutes from './routes/health.routes.js'
import authRoutes from './routes/auth.routes.js'
import recordRoutes from './routes/records.routes.js'
import dashboardRoutes from './routes/dashboard.routes.js'
import settingsRoutes from './routes/settings.routes.js'
import { adminRouter as rfidAdminRoutes, deviceRouter as rfidDeviceRoutes } from './routes/rfid.routes.js'
import schoolRoutes from './routes/school.routes.js'
import adminRoutes from './routes/admin.routes.js'
import accountRoutes from './routes/account.routes.js'
import teacherRoutes from './routes/teacher.routes.js'
import notFound from './middleware/notFound.js'
import errorHandler from './middleware/errorHandler.js'

const app = express()

app.disable('x-powered-by')
app.set('json replacer', (_key, value) => (typeof value === 'bigint' ? value.toString() : value))
app.use(helmet())
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || origin === env.FRONTEND_ORIGIN) {
        return callback(null, true)
      }

      return callback(new Error('Origin is not allowed by CORS'))
    },
  }),
)
app.use(express.json({ limit: '32kb' }))
app.use(
  '/api',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => req.path === '/rfid/readings',
  }),
)
app.use(
  '/api/rfid/readings',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 6000,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  }),
)

app.use('/api/health', healthRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/account', accountRoutes)
app.use('/api/teacher', teacherRoutes)
app.use('/api', adminRoutes)
app.use('/api/dashboard', dashboardRoutes)
app.use('/api/settings', settingsRoutes)
app.use('/api', rfidAdminRoutes)
app.use('/api/rfid', rfidDeviceRoutes)
app.use('/api', schoolRoutes)
app.use('/api', recordRoutes)
app.use(notFound)
app.use(errorHandler)

export default app
