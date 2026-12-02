import express from 'express'
import prisma from '../config/prisma.js'

const healthRoutes = express.Router()

healthRoutes.get('/', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`
    return res.json({ status: 'ok', database: 'connected' })
  } catch (error) {
    console.error('Database health check failed:', error)
    return res.status(503).json({ status: 'unavailable', database: 'unavailable' })
  }
})

export default healthRoutes
