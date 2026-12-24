import { escapeHtml, pageLanguage, signInPage } from './loginDesign.js'
import { MIN_PASSWORD_LENGTH } from './credentials.js'

const labels = {
  en: {
    login: 'Sign in', setup: 'Create your account', create: 'Create account',
    intro: 'Choose the username and password for your household.',
    username: 'Username', password: 'Password', repeat: 'Repeat password',
    minimum: `At least ${MIN_PASSWORD_LENGTH} characters.`,
    unsaved: 'Your last change was not saved. Sign in and enter it again.',
    incorrect: 'Incorrect username or password.',
    invalidName: 'Use 1-64 letters, digits or . _ @ - for the username.',
    mismatch: 'The passwords do not match.',
    weak: `Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`,
    locked: (minutes: number) => `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
  },
  de: {
    login: 'Anmelden', setup: 'Dein Konto erstellen', create: 'Konto erstellen',
    intro: 'Wähle einen Benutzernamen und ein Passwort für deinen Haushalt.',
    username: 'Benutzername', password: 'Passwort', repeat: 'Passwort wiederholen',
    minimum: `Mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`,
    unsaved: 'Deine letzte Änderung wurde nicht gespeichert. Melde dich an und gib sie erneut ein.',
    incorrect: 'Benutzername oder Passwort falsch.',
    invalidName: 'Verwende 1–64 Buchstaben, Ziffern oder . _ @ - für den Benutzernamen.',
    mismatch: 'Die Passwörter stimmen nicht überein.',
    weak: `Verwende ein Passwort mit mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`,
    locked: (minutes: number) => `Zu viele Fehlversuche. Versuche es in ${minutes} Min. erneut.`,
  },
  hr: {
    login: 'Prijava', setup: 'Izradi svoj račun', create: 'Izradi račun',
    intro: 'Odaberi korisničko ime i lozinku za svoje kućanstvo.',
    username: 'Korisničko ime', password: 'Lozinka', repeat: 'Ponovi lozinku',
    minimum: `Najmanje ${MIN_PASSWORD_LENGTH} znaka.`,
    unsaved: 'Tvoja zadnja promjena nije spremljena. Prijavi se i unesi je ponovno.',
    incorrect: 'Netočno korisničko ime ili lozinka.',
    invalidName: 'Za korisničko ime koristi 1–64 slova, znamenke ili . _ @ -',
    mismatch: 'Lozinke se ne podudaraju.',
    weak: `Lozinka mora imati najmanje ${MIN_PASSWORD_LENGTH} znaka.`,
    locked: (minutes: number) => `Previše neuspjelih pokušaja. Pokušaj ponovno za ${minutes} min.`,
  },
}

type LoginProblem = 'unsaved' | 'incorrect' | 'invalidName' | 'mismatch' | 'weak' | number

export function loginPage({ mode, next, username = '', message, language }: {
  mode: 'setup' | 'sign-in'; next: string; username?: string; message?: LoginProblem; language?: string
}): string {
  const lang = pageLanguage(language)
  const t = labels[lang]
  const setup = mode === 'setup'
  const title = setup ? t.setup : t.login
  const error = typeof message === 'number' ? t.locked(message) : message && t[message]
  const alert = error ? `<p class="message" role="alert">${escapeHtml(error)}</p>` : ''
  const passwordFields = mode === 'setup'
    ? `<label>${t.password}<input name="password" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD_LENGTH}" required></label>
<label>${t.repeat}<input name="confirm" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD_LENGTH}" required></label>
<p class="hint">${t.minimum}</p>`
    : `<label>${t.password}<input name="password" type="password" autocomplete="current-password" required></label>`
  return signInPage(lang, title, `${setup ? `<p class="intro">${t.intro}</p>` : ''}
${alert}
<form method="post" action="${setup ? '/setup' : '/login'}">
<input type="hidden" name="next" value="${escapeHtml(next)}">
<label>${t.username}<input name="username" autocomplete="username" required autofocus value="${escapeHtml(username)}"></label>
${passwordFields}
<button type="submit">${setup ? t.create : t.login}</button>
</form>`)
}
