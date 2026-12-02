import { ZodError } from 'zod'

function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error)
  }

  if (error instanceof ZodError) {
    const details = error.issues.map(({ path, message }) => ({ path, message }))
    return res.status(400).json({ error: 'Invalid request data', details })
  }

  if (error.code === 'P2002') {
    return res.status(409).json({ error: 'A record with the same unique value already exists' })
  }

  if (error.code === 'P2003' || error.code === 'P2014') {
    return res.status(409).json({ error: 'The record conflicts with related data' })
  }

  if (error.code === 'P2000' || error.code === 'P2004') {
    return res.status(400).json({ error: 'Input violates a database constraint' })
  }

  if (error.code === 'P2025') {
    return res.status(404).json({ error: 'Record not found' })
  }

  if (Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({ error: error.message })
  }

  console.error('Unhandled API error', {
    name: error.name,
    code: error.code,
    method: req.method,
    path: req.path,
  })
  return res.status(500).json({ error: 'Internal server error' })
}

export default errorHandler
