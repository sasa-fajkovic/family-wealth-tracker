import { withMoves } from '../calc/moveBalances.js'
import { readDbAndDataPoints } from './index.js'

export async function readBalances() {
  const { db, dataPoints } = await readDbAndDataPoints()
  return { db, dataPoints: withMoves(db, dataPoints) }
}
