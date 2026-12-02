import bcrypt from 'bcryptjs'

const saltRounds = 12

function hashPassword(password) {
  return bcrypt.hash(password, saltRounds)
}

function verifyPassword(password, passwordHash) {
  return bcrypt.compare(password, passwordHash)
}

export { hashPassword, verifyPassword }
