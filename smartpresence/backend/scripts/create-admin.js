import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { z } from 'zod'
import prisma from '../src/config/prisma.js'
import { provisionFirstAdmin } from '../src/auth/auth.service.js'

const adminInputSchema = z.object({
  fullName: z.string().trim().min(1).max(150),
  email: z.string().trim().email().max(180),
})

function readHidden(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    throw new Error('Run this command in an interactive terminal to enter the password securely')
  }

  stdout.write(prompt)
  stdin.setEncoding('utf8')
  stdin.setRawMode(true)
  stdin.resume()

  return new Promise((resolve, reject) => {
    let value = ''

    function finish(error) {
      stdin.off('data', onData)
      stdin.setRawMode(false)
      stdin.pause()
      stdout.write('\n')
      if (error) {
        reject(error)
      } else {
        resolve(value)
      }
    }

    function onData(chunk) {
      for (const character of chunk) {
        if (character === '\u0003') {
          finish(new Error('Administrator setup cancelled'))
          return
        }

        if (character === '\r' || character === '\n') {
          finish()
          return
        }

        if (character === '\u007f' || character === '\b') {
          if (value.length > 0) {
            value = [...value].slice(0, -1).join('')
            stdout.write('\b \b')
          }
          continue
        }

        value += character
        stdout.write('*')
      }
    }

    stdin.on('data', onData)
  })
}

async function main() {
  const prompt = createInterface({ input: stdin, output: stdout })

  try {
    const input = adminInputSchema.parse({
      fullName: await prompt.question('Administrator full name: '),
      email: await prompt.question('Administrator email: '),
    })

    prompt.close()

    const password = await readHidden('Password (12-72 UTF-8 bytes): ')
    const confirmation = await readHidden('Confirm password: ')

    if (password !== confirmation) {
      throw new Error('Passwords do not match')
    }
    if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
      throw new Error('Password must be at least 12 characters and no more than 72 UTF-8 bytes')
    }

    const administrator = await provisionFirstAdmin({
      prismaClient: prisma,
      fullName: input.fullName,
      email: input.email,
      password,
    })

    console.log(`Created administrator account ${administrator.email} (id ${administrator.id})`)
  } finally {
    prompt.close()
    await prisma.$disconnect()
  }
}

await main()
