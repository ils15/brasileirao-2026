import serieA2027 from '../data/serie-a-2027.json'
import { currentClubs } from './projectionData'
import { currentSeasonResults } from './currentSeasonResults'
import { ANALYTICAL_CUTOFF_UTC, filterAtOrBeforeAnalyticalCutoff } from './sourceMetadata'
import { ADVANCED_STATS_SOURCE } from './advancedStats2026'
import { fnv1a64Hex } from './projectionInputHash'

/**
 * Identidade determinística das entradas da projeção pré-temporada 2027.
 *
 * Reutiliza `fnv1a64Hex` de `projectionInputHash.ts` (mesmo FNV-1a de 64 bits)
 * com um texto canônico próprio: o pacote 2027 (sha256, clubes e as 380
 * fixtures ordenadas por rodada/casa/fora), a base de treino 2026 (clubes
 * finais, partidas no corte e identidade da captura de xG) e o corte analítico.
 * Mudar qualquer uma dessas entradas invalida o artefato publicado sem
 * recarregar o worker.
 */

export interface Projection2027HashClub {
  id: string
  position: number
  points: number
}

export interface Projection2027HashFixture {
  round: string
  home: string
  away: string
  ref: string
}

export interface Projection2027HashInputs {
  trainingCutoffUtc: string
  played2026: number
  clubs2026: readonly Projection2027HashClub[]
  advancedStats: { fetchedAt: string; matches: number; expected: number }
  scheduleSha256: string
  collected: string
  clubs2027: readonly { id: string; club: string }[]
  fixtures2027: readonly Projection2027HashFixture[]
}

function compareText(left: string, right: string): number {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

const HASH_HEADER = 'brasileirao-2027.projection-input.v1'

export function canonicalProjection2027Input(inputs: Projection2027HashInputs): string {
  const clubs2026 = [...inputs.clubs2026].sort((left, right) => compareText(left.id, right.id))
  const clubs2027 = [...inputs.clubs2027].sort((left, right) => compareText(left.id, right.id))
  const fixtures = [...inputs.fixtures2027].sort(
    (left, right) =>
      compareText(left.round, right.round)
      || compareText(left.home, right.home)
      || compareText(left.away, right.away)
      || compareText(left.ref, right.ref),
  )
  const { fetchedAt, matches, expected } = inputs.advancedStats
  return [
    HASH_HEADER,
    `advanced=${fetchedAt}|${matches}/${expected}`,
    `cutoff=${inputs.trainingCutoffUtc}`,
    `played2026=${inputs.played2026}`,
    `schedule=${inputs.scheduleSha256}|${inputs.collected}`,
    ...clubs2026.map((club) => `club2026=${club.id}|${club.position}|${club.points}`),
    ...clubs2027.map((club) => `club2027=${club.id}|${club.club}`),
    ...fixtures.map((fixture) => `fixture2027=${fixture.round}|${fixture.home}|${fixture.away}|${fixture.ref}`),
  ].join('\n')
}

export function hashProjection2027Inputs(inputs: Projection2027HashInputs): string {
  return fnv1a64Hex(canonicalProjection2027Input(inputs))
}

/** Hash do pacote vigente (app e gerador leem os mesmos módulos). */
export function computeProjection2027InputHash(): string {
  return hashProjection2027Inputs({
    trainingCutoffUtc: ANALYTICAL_CUTOFF_UTC,
    played2026: filterAtOrBeforeAnalyticalCutoff(currentSeasonResults).length,
    clubs2026: currentClubs.map(({ id, position, points }) => ({ id, position, points })),
    advancedStats: {
      fetchedAt: ADVANCED_STATS_SOURCE.fetchedAt,
      matches: ADVANCED_STATS_SOURCE.coverage.matches,
      expected: ADVANCED_STATS_SOURCE.coverage.expected,
    },
    scheduleSha256: serieA2027.sha256,
    collected: serieA2027.collected,
    clubs2027: Object.entries(serieA2027.clubs).map(([id, club]) => ({ id, club })),
    fixtures2027: serieA2027.fixtures.map((fixture) => ({
      round: String(fixture.round),
      home: fixture.home,
      away: fixture.away,
      ref: fixture.ref,
    })),
  })
}

/** Data determinística do artefato 2027: captura do pacote, nunca o relógio. */
export function projection2027GeneratedAt(): string {
  return `${serieA2027.collected}T00:00:00Z`
}

/** SHA-256 declarado no pacote 2027; exposto para o gerador/teste. */
export function projection2027ScheduleSha256(): string {
  return serieA2027.sha256
}
