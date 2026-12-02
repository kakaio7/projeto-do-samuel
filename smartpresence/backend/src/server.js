import app from './app.js'
import env from './config/env.js'
import prisma from './config/prisma.js'

const server = app.listen(env.PORT, () => {
  console.log(`SmartPresence API listening on port ${env.PORT}`)
})

async function shutdown(signal) {
  console.log(`${signal} received; shutting down`)

  server.close(async (error) => {
    if (error) {
      console.error('HTTP server shutdown failed:', error)
      process.exitCode = 1
    }

    await prisma.$disconnect()
  })
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
