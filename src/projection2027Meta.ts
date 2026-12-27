import { clubs2027, history2027 } from './seasons'
import { normalizeTeamId } from './clubIds'

/**
 * Metadados leves dos clubes da Série A 2027, derivados de `history2027`
 * (mesmo pacote que `seasons.ts` valida para o calendário): quem é promovido
 * (sem 2026 na Série A), quantas partidas cada clube tem no histórico
 * modelável (2012–2025) e na temporada 2026 encerrada.
 *
 * O módulo é puro e não importa o modelo: a UI usa o mesmo critério que o
 * treino (`productionTrainingMatches`) para legendar promovidos e explicar o
 * prior, sem carregar o Monte Carlo no chunk do calendário.
 */

export type Projection2027Prior = 'historical' | 'league-average'

export interface Projection2027ClubMeta {
  id: string
  club: string
  /** Clube sem partidas na Série A 2026 (promovido ou retorno). */
  promoted: boolean
  /** Origem do prior do modelo: histórico decaído ou média da liga (sem histórico). */
  prior: Projection2027Prior
  /** Partidas na base modelável 2012–2025 (mesmo recorte do treino). */
  historicalMatches: number
  /** Partidas na temporada 2026 encerrada (base de treino). */
  matches2026: number
}

export const PROJECTION_2027_SEASON = 2027
/** Última temporada encerrada usada como referência do λ na pré-temporada 2027. */
export const PROJECTION_2027_TRAINING_REFERENCE_YEAR = 2026

const FIRST_MODELABLE_YEAR = 2012

/**
 * Em memória por módulo: a varredura de `history2027` roda uma única vez por
 * build. O resultado é imutável e ordenado pela ordem de `clubs2027` (JSON).
 */
let cachedMeta: readonly Projection2027ClubMeta[] | null = null

export function projection2027ClubMeta(
  clubs: Record<string, string> = clubs2027,
  history: typeof history2027 = history2027,
): readonly Projection2027ClubMeta[] {
  if (cachedMeta !== null && clubs === clubs2027 && history === history2027) return cachedMeta

  const participants2026 = new Set<string>()
  const historicalCounts = new Map<string, number>()
  const counts2026 = new Map<string, number>()

  for (const season of history) {
    if (season.year < FIRST_MODELABLE_YEAR || season.year > PROJECTION_2027_TRAINING_REFERENCE_YEAR) continue
    const isReference = season.year === PROJECTION_2027_TRAINING_REFERENCE_YEAR
    if (isReference) {
      for (const rawId of season.teamIds) participants2026.add(normalizeTeamId(rawId))
    }
    const counts = isReference ? counts2026 : historicalCounts
    for (const [homeIndex, awayIndex] of season.matches) {
      const home = normalizeTeamId(season.teamIds[homeIndex]!)
      const away = normalizeTeamId(season.teamIds[awayIndex]!)
      counts.set(home, (counts.get(home) ?? 0) + 1)
      counts.set(away, (counts.get(away) ?? 0) + 1)
    }
  }

  const meta = Object.entries(clubs).map(([id, club]): Projection2027ClubMeta => {
    const historicalMatches = historicalCounts.get(id) ?? 0
    return {
      id,
      club,
      promoted: !participants2026.has(id),
      prior: historicalMatches > 0 ? 'historical' : 'league-average',
      historicalMatches,
      matches2026: counts2026.get(id) ?? 0,
    }
  })

  if (clubs === clubs2027 && history === history2027) cachedMeta = meta
  return meta
}

/** IDs promovidos (sem 2026 na Série A), na ordem do pacote 2027. */
export function projection2027Promoted(): readonly string[] {
  return projection2027ClubMeta().filter((club) => club.promoted).map((club) => club.id)
}
