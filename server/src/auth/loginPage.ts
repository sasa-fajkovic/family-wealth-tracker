import { MIN_PASSWORD_LENGTH } from './credentials.js'

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string)
}

const MODES = {
  'sign-in': { title: 'Sign in', heading: 'WealthTrack', action: '/login', button: 'Sign in', intro: '' },
  setup: {
    title: 'Create your account',
    heading: 'Create your account',
    action: '/setup',
    button: 'Create account',
    intro: '<p class="intro">Choose the username and password for this WealthTrack. Every page and API call will require them.</p>',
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
<style>
:root { color-scheme: light dark; --bg: #f7f8f8; --surface: #fff; --border: #dde3e1; --text: #172321; --muted: #5b6b67; --accent: #186550; --on-accent: #fff; --error: #b42318; }
@media (prefers-color-scheme: dark) { :root { --bg: #131617; --surface: #191d1e; --border: #2c3335; --text: #f0f3f2; --muted: #a3b0ac; --accent: #9bd6bd; --on-accent: #10201a; --error: #ff9b8f; } }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 1.5rem; background: var(--bg); color: var(--text); font: 1rem/1.5 Inter, system-ui, -apple-system, sans-serif; }
main { width: 100%; max-width: 22rem; padding: 2rem; background: var(--surface); border: 1px solid var(--border); border-radius: .75rem; }
h1 { margin: 0 0 1.5rem; font-size: 1.35rem; font-weight: 700; letter-spacing: -.04em; }
label { display: block; margin-bottom: 1rem; color: var(--muted); font-size: .875rem; font-weight: 500; }
input { display: block; width: 100%; margin-top: .35rem; padding: .6rem .75rem; color: var(--text); background: var(--bg); border: 1px solid var(--border); border-radius: .5rem; font: inherit; }
input:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
button { width: 100%; margin-top: .5rem; padding: .65rem; color: var(--on-accent); background: var(--accent); border: 0; border-radius: .5rem; font: inherit; font-weight: 600; cursor: pointer; }
.message { margin: 0 0 1rem; color: var(--error); font-size: .875rem; }
.intro, .hint { margin: -.75rem 0 1.25rem; color: var(--muted); font-size: .875rem; }
.hint { margin: -.5rem 0 1rem; font-size: .8125rem; }
</style>
</head>
<body>
<main>
<h1>${page.heading}</h1>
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
