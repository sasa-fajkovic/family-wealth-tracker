export function owed(value: number): number
export function owed(value: number | null): number | null
export function owed(value: number | null) {
  return value === null ? null : Math.abs(value)
}

export function settled({ closed_at }: { closed_at?: string | null }, month: string) {
  return !!closed_at && closed_at < month
}
