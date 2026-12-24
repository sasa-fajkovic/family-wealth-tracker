export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string)
}

export function pageLanguage(language: string | undefined) {
  return language === 'de' || language === 'hr' ? language : 'en'
}

const loginMark = `<div class="brand">WealthTrack<svg viewBox="0 0 180 100" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" fill="currentColor">
<circle cx="75" cy="42" r="21" fill="#ffca64"/><path d="M83 100C81 51 24 65 21 29 3 75 28 100 83 100Zm5 0q1-71 83-90-4 57-68 70 36-9 72 20Z"/>
</svg></div>`

const loginStyle = `
:root {
  color-scheme: light;
  --bg: #f5f6ef; --surface: #fffffc; --text: #1c332d; --accent: #c4331d; --focus: #1c332d;
  --banner: #15674f; --leaves: #ace2bd;
  --on-accent: #fff; --error: #a1264f;
  --muted: color-mix(in srgb,var(--text) 75%,var(--surface));
  --border: color-mix(in srgb,var(--text) 16%,var(--surface));
}
@media (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
    --bg: #15161a; --surface: #212329; --text: #f5f5f8; --accent: #f2c230; --focus: #f2c230;
    --banner: #303e68; --leaves: #acc3ff;
    --on-accent: #211a02; --error: #ffa698;
  }
}
* { box-sizing: border-box; }
html { touch-action: manipulation; }
body { margin: 0; min-height: 100vh; min-height: 100svh; display: grid; place-items: center; padding: clamp(1rem, 3vw, 2rem); background: var(--bg); color: var(--text); font: 1rem/1.5 Inter, system-ui, -apple-system, sans-serif; }
main { --pad: clamp(1.25rem, 4vw, 2.15rem); width: min(100%, 27rem); min-width: 0; padding: 0 var(--pad) 2.1rem; border-radius: 1.6rem; box-shadow: 0 16px 70px #1a30430c; overflow: hidden; background: var(--surface); border: 1px solid var(--border); }
.brand { display: flex; align-items: center; justify-content: space-between; margin: 0 calc(-1 * var(--pad)) 1.8rem; padding-left: var(--pad); background: var(--banner); color: white; font-size: clamp(1.4rem, 7vw, 1.9rem); font-weight: 700; letter-spacing: -.05em; }
.brand svg { display: block; width: 49%; min-width: 0; height: clamp(5rem, 23vw, 7rem); color: var(--leaves); }
h1 { margin: 0 0 1.5rem; font-size: 1.5rem; font-weight: 700; letter-spacing: -.04em; }
label { display: block; margin-bottom: 1rem; color: var(--muted); font-size: .875rem; font-weight: 500; }
input,button { width: 100%; border-radius: .65rem; font: inherit; font-size: 1rem; min-height: 2.9rem; }
input { display: block; margin-top: .35rem; padding: .6rem .75rem; color: var(--text); background: var(--surface); border: 1px solid color-mix(in srgb,var(--text) 36%,var(--surface)); }
input:focus,button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
button { margin-top: .5rem; padding: .65rem; color: var(--on-accent); background: var(--accent); border: 0; font-weight: 600; cursor: pointer; }
button:hover { background: color-mix(in srgb, var(--accent) 84%, var(--text)); }
.message { margin: 0 0 1rem; color: var(--error); font-size: .875rem; }
.intro, .hint { margin: -.75rem 0 1.25rem; color: var(--muted); font-size: .875rem; }
.hint { margin: -.5rem 0 1rem; font-size: .8125rem; }
p { overflow-wrap: anywhere; }
.request p { margin: 0 0 1rem; }
.request .unknown { color: var(--error); }
.request small { display: block; margin-top: 1rem; color: var(--muted); font-size: .8125rem; }
fieldset { margin: 1.25rem 0; padding: 0; border: 0; }
.choice { display: flex; gap: .75rem; margin-bottom: .6rem; padding: .75rem; border: 1px solid var(--border); border-radius: .65rem; cursor: pointer; }
.choice:has(:checked) { border-color: var(--focus); }
.choice input { flex: none; width: 1.15rem; min-height: 0; height: 1.15rem; margin: .15rem 0 0; accent-color: var(--accent); }
.choice b { display: block; color: var(--text); font-size: 1rem; font-weight: 600; }
.answers { display: flex; flex-direction: row-reverse; gap: .75rem; }
.quiet { color: var(--text); background: transparent; border: 1px solid color-mix(in srgb,var(--text) 36%,var(--surface)); }
.quiet:hover { background: color-mix(in srgb, var(--text) 8%, var(--surface)); }
`

export function signInPage(lang: string, title: string, content: string): string {
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#f5f6ef" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#15161a" media="(prefers-color-scheme: dark)">
<title>${title} · WealthTrack</title>
<link rel="apple-touch-icon" href="/app-icon-192.png">
<link rel="manifest" href="/manifest.webmanifest">
<style>${loginStyle}</style>
</head>
<body>
<main>
${loginMark}<h1>${title}</h1>
${content}
</main>
</body>
</html>
`
}
