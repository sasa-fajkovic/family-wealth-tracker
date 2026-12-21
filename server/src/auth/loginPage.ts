import { loginMark, loginStyle } from './loginDesign.js'
import { MIN_PASSWORD_LENGTH } from './credentials.js'

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string)
}

const MODES = {
  'sign-in': { title: 'Sign in', action: '/login', button: 'Sign in', intro: '' },
  setup: {
    title: 'Create your account',
    action: '/setup',
    button: 'Create account',
    intro: '<p class="intro">Choose the username and password for your household.</p>',
  },
}

export function loginPage({ mode, next, username = '', message }: { mode: keyof typeof MODES; next: string; username?: string; message?: string }): string {
  const page = MODES[mode]
  const alert = message ? `<p class="message" role="alert">${escapeHtml(message)}</p>` : ''
  const passwordFields = mode === 'setup'
    ? `<label>Password<input name="password" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD_LENGTH}" required></label>
<label>Repeat password<input name="confirm" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD_LENGTH}" required></label>
<p class="hint">At least ${MIN_PASSWORD_LENGTH} characters.</p>`
    : '<label>Password<input name="password" type="password" autocomplete="current-password" required></label>'
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${page.title} · WealthTrack</title>
<style>${loginStyle}</style>
</head>
<body>
<main>
${loginMark}<h1>${page.title}</h1>
${page.intro}
${alert}
<form method="post" action="${page.action}">
<input type="hidden" name="next" value="${escapeHtml(next)}">
<label>Username<input name="username" autocomplete="username" required autofocus value="${escapeHtml(username)}"></label>
${passwordFields}
<button type="submit">${page.button}</button>
</form>
</main>
</body>
</html>
`
}
