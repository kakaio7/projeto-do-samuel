import jwt from 'jsonwebtoken'
import env from '../config/env.js'

function createAccessToken(userId, roles = []) {
  if (!Array.isArray(roles) || roles.some((role) => typeof role !== 'string')) {
    throw new TypeError('roles must be an array of role names')
  }

  return jwt.sign({ roles }, env.JWT_SECRET, {
    subject: String(userId),
    expiresIn: '15m',
    issuer: 'smartpresence-api',
    audience: 'smartpresence-frontend',
  })
}

export { createAccessToken }
