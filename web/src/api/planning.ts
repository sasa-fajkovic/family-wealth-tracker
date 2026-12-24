import { apiFetch } from './client'
import type { Owner, PlanState, ScenarioPlan, Simulation } from '../types/planning'

export const getPlanning = () => apiFetch<PlanState>('/projection-plan')
export const previewPlanning = (plan: ScenarioPlan, owner_id?: Owner) =>
  apiFetch<Simulation>('/projection-plan/preview', { method: 'POST', body: JSON.stringify({ plan, owner_id }), changesNothing: true })
export const savePlanning = (plan: ScenarioPlan, revision: string) =>
  apiFetch<Pick<PlanState, 'plan' | 'revision'>>('/projection-plan', { method: 'PUT', body: JSON.stringify({ plan, revision }) })
