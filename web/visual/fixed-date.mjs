const now = Date.parse(process.env.FIXED_DATE)

globalThis.Date = class extends Date {
  constructor(...parts) {
    super(...(parts.length ? parts : [now]))
  }

  static now() {
    return now
  }
}
