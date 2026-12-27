import { LEGACY_LIBERTADORES_SCENARIO, type LibertadoresScenario } from './projectionConfig'
import { deriveProjectionResult, type RawProjectionResult } from './projectionDerived'
import type { ClubProbability, ProjectionResult } from './projection'
import {
  PROJECTION_2027_SEASON,
  PROJECTION_2027_TRAINING_REFERENCE_YEAR,
  projection2027ClubMeta,
  type Projection2027ClubMeta,
  type Projection2027Prior,
} from './projection2027Meta'

/**
 * Derivação leve da projeção 2027: o mesmo `deriveProjectionResult` (cenário
 * das 16 combinações de devolução, ICs de Wilson, curva de pontos) e o
 * enriquecimento por clube com pontos esperados e o tratamento do prior.
 * Não importa o motor nem o histórico — a UI consome o resultado bruto do
 * snapshot/worker e deriva qualquer G-5…G-9 em `useMemo`.
 */
export interface Projection2027Club extends ClubProbability {
  /** Pontos esperados (média das simulações). */
  expectedPoints: number
  /** Sem partidas na Série A 2026 (promovido/retorno). */
  promoted: boolean
  /** Prior do modelo: histórico decaído (2012–2025) ou média da liga. */
  prior: Projection2027Prior
  historicalMatches: number
  matches2026: number
}

export interface Projection2027Result extends Omit<ProjectionResult, 'clubProbabilities'> {
  season: typeof PROJECTION_2027_SEASON
  preSeason: true
  trainingReferenceYear: typeof PROJECTION_2027_TRAINING_REFERENCE_YEAR
  clubs: Projection2027Club[]
  /** IDs dos clubes promovidos (sem 2026 na Série A). */
  promotedClubs: string[]
}

export function deriveProjection2027Result(
  raw: RawProjectionResult,
  scenario: LibertadoresScenario = LEGACY_LIBERTADORES_SCENARIO,
  meta: readonly Projection2027ClubMeta[] = projection2027ClubMeta(),
): Projection2027Result {
  const base = deriveProjectionResult(raw, scenario)
  const metaById = new Map(meta.map((entry) => [entry.id, entry]))
  const clubs = base.clubProbabilities.map((club): Projection2027Club => {
    const entry = metaById.get(club.id)
    if (!entry) throw new Error(`Clube sem metadados 2027: ${club.id}`)
    return {
      ...club,
      club: entry.club,
      expectedPoints: club.pointsStats.mean,
      promoted: entry.promoted,
      prior: entry.prior,
      historicalMatches: entry.historicalMatches,
      matches2026: entry.matches2026,
    }
  })
  const { clubProbabilities: _clubProbabilities, ...rest } = base
  return {
    ...rest,
    season: PROJECTION_2027_SEASON,
    preSeason: true,
    trainingReferenceYear: PROJECTION_2027_TRAINING_REFERENCE_YEAR,
    clubs,
    promotedClubs: clubs.filter((club) => club.promoted).map((club) => club.id),
  }
}
