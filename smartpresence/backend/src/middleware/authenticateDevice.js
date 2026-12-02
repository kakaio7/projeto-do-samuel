import { createHash, timingSafeEqual } from 'node:crypto'
import prisma from '../config/prisma.js'

function digest(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function createDeviceAuthenticator({ prismaClient, clock = () => new Date() }) {
  return async function authenticateDevice(req, res, next) {
    const rawId = req.get('x-device-id')
    const key = req.get('x-device-key')
    const uid = typeof req.body?.uid === 'string' ? req.body.uid.trim().toUpperCase() : ''
    const parsedId = typeof rawId === 'string' && /^[1-9]\d{0,18}$/.test(rawId) ? BigInt(rawId) : null
    const id = parsedId !== null && parsedId <= 9223372036854775807n ? parsedId : null
    const validKey = typeof key === 'string' && key.length >= 32 && key.length <= 200
    const uidValid = /^[0-9A-F]{4,50}$/.test(uid)

    if (!id || !validKey) {
      if (uidValid) {
        await prismaClient.rfid_readings.create({
          data: { uid, result: 'UNAUTHORIZED_DEVICE' },
        })
      }
      return res.status(401).json({ error: 'Device authentication required' })
    }

    const device = await prismaClient.devices.findUnique({
      where: { id },
      select: { id: true, status: true, credential_hash: true },
    })

    const expectedHash = device ? Buffer.from(device.credential_hash, 'hex') : Buffer.alloc(32)
    const providedHash = Buffer.from(digest(key), 'hex')
    const credentialMatches = expectedHash.length === providedHash.length
      && timingSafeEqual(expectedHash, providedHash)
    if (!device || device.status !== 'ACTIVE' || !credentialMatches) {
      if (uidValid) {
        await prismaClient.rfid_readings.create({
          data: { uid, result: 'UNAUTHORIZED_DEVICE' },
        })
      }
      return res.status(401).json({ error: 'Device authentication failed' })
    }

    await prismaClient.devices.update({
      where: { id: device.id },
      data: { last_seen_at: clock() },
    })
    req.device = { id: device.id }
    return next()
  }
}

export { createDeviceAuthenticator }
export default createDeviceAuthenticator({ prismaClient: prisma })
