import { AUTH_PATH, MIN_PASSWORD_LENGTH, saveCredentials, validUsername } from '../auth/credentials.js'

function promptTty(question: string, echo: boolean): Promise<string> {
  const { stdin, stdout } = process
  stdout.write(question)
  stdin.setRawMode(true)
  stdin.setEncoding('utf8')
  stdin.resume()
  return new Promise((resolve, reject) => {
    let value = ''
    const finish = (error?: Error) => {
      stdin.off('data', onData)
      stdin.setRawMode(false)
      stdin.pause()
      stdout.write('\n')
      if (error) reject(error)
      else resolve(value)
    }
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return finish()
        if (ch === '\u0003' || ch === '\u0004') return finish(new Error('Cancelled'))
        if (ch === '\u007f' || ch === '\b') {
          if (value && echo) stdout.write('\b \b')
          value = [...value].slice(0, -1).join('')
        } else if (ch >= ' ') {
          value += ch
          if (echo) stdout.write(ch)
        }
      }
    }
    stdin.on('data', onData)
  })
}

async function readPiped(): Promise<string[]> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8').split(/\r?\n/)
}

async function main(): Promise<void> {
  let username: string
  let password: string
  if (process.stdin.isTTY) {
    console.log(`Set the WealthTrack sign-in stored in ${AUTH_PATH}.`)
    username = (await promptTty('Username: ', true)).trim()
    password = await promptTty('Password: ', false)
    if (password !== await promptTty('Repeat password: ', false)) throw new Error('The passwords do not match.')
  } else {
    const [first = '', second = ''] = await readPiped()
    username = first.trim()
    password = second
  }
  if (!validUsername(username)) throw new Error('Use 1-64 letters, digits or . _ @ - for the username.')
  if ([...password].length < MIN_PASSWORD_LENGTH) throw new Error(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`)
  await saveCredentials(username, password)
  console.log(`Saved the sign-in for ${username}. Existing sessions are signed out.`)
}

main().catch(error => {
  console.error((error as Error).message)
  process.exit(1)
})
