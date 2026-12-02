import jwt from 'jsonwebtoken'
import env from '../config/env.js'

function authenticate(req, res, next) {
  const authorization = req.get('authorization')
  const [scheme, token] = authorization ? authorization.split(' ') : []

  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Authentication required' })
  }

  try {
    const payload = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: 'smartpresence-api',
      audience: 'smartpresence-frontend',
    })

    if (typeof payload !== 'object' || typeof payload.sub !== 'string') {
      return res.status(401).json({ error: 'Invalid authentication token' })
    }

    const roles = Array.isArray(payload.roles)
      ? payload.roles.filter((role) => typeof role === 'string')
      : []
    req.auth = { userId: payload.sub, roles }
    return next()
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token' })
  }
}

export default authenticate
