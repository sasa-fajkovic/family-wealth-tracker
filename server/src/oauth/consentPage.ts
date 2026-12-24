import { escapeHtml, pageLanguage, signInPage } from '../auth/loginDesign.js'
import type { App } from './clients.js'

const labels = {
  en: {
    title: 'Let an app use your WealthTrack?',
    known: (app: string) => `${app} wants to connect.`,
    unknown: (app: string) => `An app wants to connect. It calls itself “${app}”. WealthTrack does not know this app.`,
    goesTo: 'Access goes to:',
    thisComputer: 'an app on this device',
    careful: 'Allow only if you started this yourself a moment ago, in that app. If a link or message brought you here, press Cancel.',
    choose: 'What may it do?',
    read: 'Read only', readHint: 'See your balances, budget, plans and bank payments',
    write: 'Read and change', writeHint: 'Also add, change and delete them',
    allow: 'Allow', cancel: 'Cancel',
    stop: 'You can stop this at any time in Household › Settings.',
    failed: 'This app could not connect',
    expired: 'This request was already answered or is too old. Start again in the app.',
    unidentified: 'WealthTrack could not check which app is asking. Start again in the app. If this keeps happening, use an API key instead.',
    address: 'The app wants its access sent to an address that does not belong to it. Nothing was shared.',
  },
  de: {
    title: 'Darf eine App dein WealthTrack nutzen?',
    known: (app: string) => `${app} möchte sich verbinden.`,
    unknown: (app: string) => `Eine App möchte sich verbinden. Sie nennt sich „${app}“. WealthTrack kennt diese App nicht.`,
    goesTo: 'Zugriff erhält:',
    thisComputer: 'eine App auf diesem Gerät',
    careful: 'Erlaube das nur, wenn du es gerade selbst in dieser App gestartet hast. Hat dich ein Link oder eine Nachricht hierher geführt, wähle Abbrechen.',
    choose: 'Was darf sie tun?',
    read: 'Nur lesen', readHint: 'Deine Salden, dein Budget, deine Pläne und Bankbuchungen sehen',
    write: 'Lesen und ändern', writeHint: 'Diese auch hinzufügen, ändern und löschen',
    allow: 'Erlauben', cancel: 'Abbrechen',
    stop: 'Du kannst das jederzeit unter Haushalt › Einstellungen beenden.',
    failed: 'Diese App konnte sich nicht verbinden',
    expired: 'Diese Anfrage wurde schon beantwortet oder ist zu alt. Starte in der App neu.',
    unidentified: 'WealthTrack konnte nicht prüfen, welche App anfragt. Starte in der App neu. Wenn das weiter passiert, nutze stattdessen einen API-Schlüssel.',
    address: 'Die App will den Zugriff an eine Adresse schicken, die ihr nicht gehört. Es wurde nichts weitergegeben.',
  },
  hr: {
    title: 'Smije li aplikacija koristiti tvoj WealthTrack?',
    known: (app: string) => `${app} se želi povezati.`,
    unknown: (app: string) => `Jedna se aplikacija želi povezati. Predstavlja se kao „${app}”. WealthTrack ne poznaje tu aplikaciju.`,
    goesTo: 'Pristup dobiva:',
    thisComputer: 'aplikacija na ovom uređaju',
    careful: 'Dopusti samo ako si ovo upravo sam/a pokrenuo/la u toj aplikaciji. Ako te je ovamo dovela poveznica ili poruka, odaberi Odustani.',
    choose: 'Što smije raditi?',
    read: 'Samo čitanje', readHint: 'Vidjeti tvoja stanja, budžet, planove i bankovna plaćanja',
    write: 'Čitanje i izmjene', writeHint: 'Također ih dodavati, mijenjati i brisati',
    allow: 'Dopusti', cancel: 'Odustani',
    stop: 'Ovo možeš prekinuti u bilo kojem trenutku pod Kućanstvo › Postavke.',
    failed: 'Aplikacija se nije mogla povezati',
    expired: 'Na ovaj je zahtjev već odgovoreno ili je prestar. Pokreni ponovno u aplikaciji.',
    unidentified: 'WealthTrack nije mogao provjeriti koja aplikacija traži pristup. Pokreni ponovno u aplikaciji. Ako se ponavlja, umjesto toga koristi API ključ.',
    address: 'Aplikacija želi poslati pristup na adresu koja joj ne pripada. Ništa nije podijeljeno.',
  },
}

export type ConsentProblem = 'expired' | 'unidentified' | 'address'

function bold(text: string, className = ''): string {
  return `<b${className && ` class="${className}"`}>${escapeHtml(text)}</b>`
}

export function consentPage({ request, app, mayWrite, language }: { request: string; app: App; mayWrite: boolean; language?: string }): string {
  const lang = pageLanguage(language)
  const t = labels[lang]
  const choice = (value: 'read' | 'write', checked = '') =>
    `<label class="choice"><input type="radio" name="access" value="${value}"${checked}><span><b>${t[value]}</b>${t[`${value}Hint`]}</span></label>`
  return signInPage(lang, t.title, `<form class="request" method="post" action="/oauth/authorize">
<input type="hidden" name="request" value="${escapeHtml(request)}">
<p>${app.known ? t.known(bold(app.name)) : t.unknown(bold(app.name))}</p>
<p>${t.goesTo} ${app.host === null ? bold(t.thisComputer) : bold(app.host, app.known ? '' : 'unknown')}</p>
<fieldset><legend class="intro">${t.choose}</legend>
${choice('read', ' checked')}
${mayWrite ? choice('write') : ''}
</fieldset>
<p>${t.careful}</p>
<div class="answers"><button name="answer" value="allow">${t.allow}</button><button class="quiet" name="answer" value="cancel">${t.cancel}</button></div>
<small>${t.stop}</small>
</form>`)
}

export function consentProblemPage(problem: ConsentProblem, language?: string, detail = ''): string {
  const lang = pageLanguage(language)
  const t = labels[lang]
  return signInPage(lang, t.failed, `<div class="request"><p role="alert">${t[problem]}</p>${detail && `<small>${escapeHtml(detail)}</small>`}</div>`)
}
