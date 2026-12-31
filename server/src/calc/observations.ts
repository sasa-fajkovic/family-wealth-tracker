import type { Asset, DataPoint } from '../models/index.js'
import { acceptsMonthlyEntry } from '../shared/household.js'

export class ObservationIndex {
  private readonly byAsset = new Map<string, readonly DataPoint[]>()

  constructor(points: readonly DataPoint[]) {
    const grouped = new Map<string, Map<string, DataPoint>>()
    for (const point of points) {
      let months = grouped.get(point.asset_id)
      if (!months) {
        months = new Map()
        grouped.set(point.asset_id, months)
      }
      const previous = months.get(point.year_month)
      if (!previous || Date.parse(point.updated_at) >= Date.parse(previous.updated_at)) {
        months.set(point.year_month, point)
      }
    }
    for (const [assetId, months] of grouped) {
      this.byAsset.set(assetId, [...months.values()].sort((a, b) => a.year_month.localeCompare(b.year_month)))
    }
  }

  history(assetId: string): readonly DataPoint[] {
    return this.byAsset.get(assetId) ?? []
  }

  latest(assetId: string, through: string) {
    const history = this.history(assetId)
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].year_month <= through) return history[i]
    }
  }

  lists(asset: Asset, month: string) {
    const [first] = this.history(asset.id)
    return acceptsMonthlyEntry(asset, month) && (!first || first.year_month <= month)
  }

  after(assetId: string, month: string) {
    return this.history(assetId).filter(point => point.year_month > month)
  }
}

export function indexObservations(source: readonly DataPoint[] | ObservationIndex) {
  return source instanceof ObservationIndex ? source : new ObservationIndex(source)
}
