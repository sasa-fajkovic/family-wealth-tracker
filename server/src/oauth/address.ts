import type { Context } from 'hono'

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK.has(hostname)
}

export function isHttps(c: Context): boolean {
  return new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto')?.split(',')[0].trim() === 'https'
}

export function signInOrigin(c: Context): string | undefined {
  const { host, hostname } = new URL(c.req.url)
  if (isHttps(c)) return new URL(`https://${host}`).origin
  return isLoopbackHost(hostname) ? `http://${host}` : undefined
}
