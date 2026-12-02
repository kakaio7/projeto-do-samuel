function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    const userRoles = req.auth && req.auth.roles

    if (!Array.isArray(userRoles) || !allowedRoles.some((role) => userRoles.includes(role))) {
      return res.status(403).json({ error: 'Insufficient permissions' })
    }

    return next()
  }
}

export default requireRoles
