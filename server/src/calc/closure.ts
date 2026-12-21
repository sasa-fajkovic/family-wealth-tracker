import type { Asset, DataPoint } from '../models/index.js'
import { indexObservations, type ObservationIndex } from './observations.js'

export function isActiveInMonth(asset: Pick<Asset, 'closed_at'>, month: string): boolean {
  return !asset.closed_at || month <= asset.closed_at
}

export function hasRecordedClosingZero(asset: Pick<Asset, 'id' | 'closed_at'>, points: DataPoint[] | ObservationIndex): boolean {
  if (!asset.closed_at) return false
  const closing = indexObservations(points).latest(asset.id, asset.closed_at)
  return closing?.year_month === asset.closed_at && closing.value === 0
}
