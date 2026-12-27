import {
  squads2027,
  playerStatsBySeason,
  type ClubSquad2027,
  type PlayerSeasonStats,
  type SquadPlayer2027,
  type SquadPositionGroup,
} from './squads2027'
import { playerMapsBySeason, type PlayerMapData } from './playerMaps2027'

/**
 * Derivações puras da aba Elencos & Comparador: índices de jogador/clube,
 * temporadas disponíveis, decodificação dos mapas (grade de calor e chutes),
 * métricas por 90 minutos e as linhas do comparador mano a mano.
 */

export const POSITION_GROUP_LABELS: Readonly<Record<SquadPositionGroup, string>> = {
  GK: 'Goleiros',
  DEF: 'Defensores',
  MID: 'Meio-campistas',
  ATT: 'Atacantes',
}

export const POSITION_GROUP_SHORT: Readonly<Record<SquadPositionGroup, string>> = {
  GK: 'GOL',
  DEF: 'DEF',
  MID: 'MEI',
  ATT: 'ATA',
}

export const POSITION_GROUP_ORDER: readonly SquadPositionGroup[] = ['GK', 'DEF', 'MID', 'ATT']

export const HEAT_COLS = 10
export const HEAT_ROWS = 6

export interface SquadPlayerRef {
  player: SquadPlayer2027
  club: ClubSquad2027
}

let playerIndexCache: Map<number, SquadPlayerRef> | null = null
let clubIndexCache: Map<string, ClubSquad2027> | null = null

function playerIndex(): Map<number, SquadPlayerRef> {
  if (!playerIndexCache) {
    playerIndexCache = new Map()
    for (const club of squads2027) {
      for (const player of club.players) playerIndexCache.set(player.id, { player, club })
    }
  }
  return playerIndexCache
}

function clubIndex(): Map<string, ClubSquad2027> {
  if (!clubIndexCache) {
    clubIndexCache = new Map(squads2027.map((club) => [club.clubId, club]))
  }
  return clubIndexCache
}

export function listClubs(): readonly ClubSquad2027[] {
  return squads2027
}

export function getClubById(clubId: string): ClubSquad2027 | undefined {
  return clubIndex().get(clubId)
}

export function getPlayerById(playerId: number): SquadPlayerRef | undefined {
  return playerIndex().get(playerId)
}

export function allPlayers(): SquadPlayerRef[] {
  return [...playerIndex().values()]
}

export function groupSquadByPosition(club: ClubSquad2027): { group: SquadPositionGroup; label: string; players: SquadPlayer2027[] }[] {
  return POSITION_GROUP_ORDER
    .map((group) => ({
      group,
      label: POSITION_GROUP_LABELS[group],
      players: club.players.filter((player) => player.group === group),
    }))
    .filter((entry) => entry.players.length > 0)
}

type StatsMap = Readonly<Record<number, PlayerSeasonStats>>
type MapsMap = Readonly<Record<number, PlayerMapData>>

const statsBySeason = playerStatsBySeason as unknown as Record<string, StatsMap>
const mapsBySeason = playerMapsBySeason as unknown as Record<string, MapsMap>

/** Temporadas com estatística ou mapa, em ordem crescente (ex.: `['2026']`). */
export function availableSeasons(): string[] {
  const keys = new Set([...Object.keys(statsBySeason), ...Object.keys(mapsBySeason)])
  return [...keys].sort()
}

export function latestSeason(): string {
  const seasons = availableSeasons()
  return seasons.at(-1) ?? ''
}

export function statsForSeason(season: string): StatsMap | null {
  return statsBySeason[season] ?? null
}

export function mapsForSeason(season: string): MapsMap | null {
  return mapsBySeason[season] ?? null
}

export function statsOfPlayer(playerId: number, season: string): PlayerSeasonStats | null {
  return statsForSeason(season)?.[playerId] ?? null
}

export function mapOfPlayer(playerId: number, season: string): PlayerMapData | null {
  return mapsForSeason(season)?.[playerId] ?? null
}

/** Rótulo do país a partir do código ISO de 3 letras do FotMob (BRA → Brasil). */
const regionNames = (() => {
  try {
    return new Intl.DisplayNames(['pt-BR'], { type: 'region' })
  } catch {
    return null
  }
})()

export function nationalityLabel(code: string | null): string | null {
  if (!code) return null
  try {
    return regionNames?.of(code) ?? code
  } catch {
    return code
  }
}

export function per90(value: number, minutes: number): number | null {
  if (!(minutes > 0)) return null
  return (value * 90) / minutes
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits
  return Math.round((value + Number.EPSILON) * factor) / factor
}

export type MetricFormat = 'int' | 'dec1' | 'dec2'

const formatters: Record<MetricFormat, Intl.NumberFormat> = {
  int: new Intl.NumberFormat('pt-BR'),
  dec1: new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  dec2: new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
}

export function formatMetric(value: number | null, format: MetricFormat): string {
  if (value === null) return '—'
  return formatters[format].format(value)
}

export interface ComparisonMetric {
  id: string
  label: string
  hint: string | null
  group: 'total' | 'per90'
  format: MetricFormat
  higherIsBetter: boolean | null
  a: number | null
  b: number | null
  leader: 'a' | 'b' | 'empate' | null
  aShare: number
  bShare: number
}

interface MetricSpec {
  id: string
  label: string
  hint?: string
  format: MetricFormat
  higherIsBetter: boolean | null
  total?: (stats: PlayerSeasonStats | null) => number | null
  per90?: (stats: PlayerSeasonStats | null) => number | null
}

function totalOf(stats: PlayerSeasonStats | null, pick: (stats: PlayerSeasonStats) => number): number | null {
  return stats ? pick(stats) : null
}

const METRICS: MetricSpec[] = [
  { id: 'matches', label: 'Jogos', format: 'int', higherIsBetter: true, total: (s) => totalOf(s, (x) => x.matches) },
  { id: 'minutes', label: 'Minutos', format: 'int', higherIsBetter: true, total: (s) => totalOf(s, (x) => x.minutes) },
  { id: 'goals', label: 'Gols', format: 'int', higherIsBetter: true, total: (s) => totalOf(s, (x) => x.goals) },
  { id: 'assists', label: 'Assistências', format: 'int', higherIsBetter: true, total: (s) => totalOf(s, (x) => x.assists) },
  {
    id: 'participations',
    label: 'Participações em gols',
    hint: 'Gols + assistências',
    format: 'int',
    higherIsBetter: true,
    total: (s) => totalOf(s, (x) => x.goals + x.assists),
  },
  { id: 'xg', label: 'xG', hint: 'Gols esperados', format: 'dec1', higherIsBetter: true, total: (s) => totalOf(s, (x) => x.xG) },
  { id: 'xa', label: 'xA', hint: 'Assistências esperadas', format: 'dec1', higherIsBetter: true, total: (s) => totalOf(s, (x) => x.xA) },
  { id: 'yellow', label: 'Cartões amarelos', format: 'int', higherIsBetter: false, total: (s) => totalOf(s, (x) => x.yellow) },
  { id: 'red', label: 'Cartões vermelhos', format: 'int', higherIsBetter: false, total: (s) => totalOf(s, (x) => x.red) },
  {
    id: 'goals90',
    label: 'Gols por 90 min',
    format: 'dec2',
    higherIsBetter: true,
    per90: (s) => (s ? per90(s.goals, s.minutes) : null),
  },
  {
    id: 'assists90',
    label: 'Assistências por 90 min',
    format: 'dec2',
    higherIsBetter: true,
    per90: (s) => (s ? per90(s.assists, s.minutes) : null),
  },
  {
    id: 'participations90',
    label: 'Participações por 90 min',
    hint: 'Gols + assistências por 90',
    format: 'dec2',
    higherIsBetter: true,
    per90: (s) => (s ? per90(s.goals + s.assists, s.minutes) : null),
  },
  {
    id: 'xg90',
    label: 'xG por 90 min',
    format: 'dec2',
    higherIsBetter: true,
    per90: (s) => (s ? per90(s.xG, s.minutes) : null),
  },
  {
    id: 'xa90',
    label: 'xA por 90 min',
    format: 'dec2',
    higherIsBetter: true,
    per90: (s) => (s ? per90(s.xA, s.minutes) : null),
  },
  {
    id: 'minutesPerMatch',
    label: 'Minutos por jogo',
    format: 'dec1',
    higherIsBetter: null,
    per90: (s) => (s && s.matches > 0 ? s.minutes / s.matches : null),
  },
]

function decimalsOf(format: MetricFormat): number {
  if (format === 'dec2') return 2
  if (format === 'dec1') return 1
  return 0
}

function leaderOf(a: number | null, b: number | null, higherIsBetter: boolean | null, format: MetricFormat): ComparisonMetric['leader'] {
  if (higherIsBetter === null || a === null || b === null) return null
  const digits = decimalsOf(format)
  const left = roundTo(a, digits)
  const right = roundTo(b, digits)
  if (left === right) return 'empate'
  const aBetter = higherIsBetter ? left > right : left < right
  return aBetter ? 'a' : 'b'
}

function shareOf(value: number | null, max: number): number {
  if (value === null || !(max > 0)) return 0
  return Math.max(0, Math.min(1, value / max))
}

/** Linhas do comparador mano a mano para dois jogadores numa temporada. */
export function buildComparison(playerA: number, playerB: number, season: string): ComparisonMetric[] {
  const statsA = statsOfPlayer(playerA, season)
  const statsB = statsOfPlayer(playerB, season)
  const rows: ComparisonMetric[] = []
  for (const group of ['total', 'per90'] as const) {
    for (const spec of METRICS) {
      const getter = group === 'total' ? spec.total : spec.per90
      if (!getter) continue
      const rawA = getter(statsA)
      const rawB = getter(statsB)
      const digits = decimalsOf(spec.format)
      const a = rawA === null ? null : roundTo(rawA, digits)
      const b = rawB === null ? null : roundTo(rawB, digits)
      const max = Math.max(a ?? 0, b ?? 0)
      rows.push({
        id: `${group}-${spec.id}`,
        label: spec.label,
        hint: spec.hint ?? null,
        group,
        format: spec.format,
        higherIsBetter: spec.higherIsBetter,
        a,
        b,
        leader: leaderOf(a, b, spec.higherIsBetter, spec.format),
        aShare: shareOf(a, max),
        bShare: shareOf(b, max),
      })
    }
  }
  return rows
}

export function comparisonSummary(rows: readonly ComparisonMetric[]): { a: number; b: number; ties: number; decided: number } {
  let a = 0
  let b = 0
  let ties = 0
  for (const row of rows) {
    if (row.leader === 'a') a += 1
    else if (row.leader === 'b') b += 1
    else if (row.leader === 'empate') ties += 1
  }
  return { a, b, ties, decided: a + b }
}

/**
 * Dupla padrão do comparador: os dois maiores goleadores da temporada entre
 * os jogadores do pacote (desempata por assistências e depois por nome).
 */
export function defaultComparisonPair(season: string): [number, number] | null {
  const stats = statsForSeason(season)
  if (!stats) return null
  const ranked = allPlayers()
    .map(({ player }) => ({ player, stats: stats[player.id] ?? null }))
    .filter((entry): entry is { player: SquadPlayer2027; stats: PlayerSeasonStats } => entry.stats !== null)
    .sort((left, right) =>
      right.stats.goals - left.stats.goals
      || right.stats.assists - left.stats.assists
      || left.stats.minutes - right.stats.minutes
      || left.player.name.localeCompare(right.player.name, 'pt-BR'))
  if (ranked.length < 2) return null
  return [ranked[0].player.id, ranked[1].player.id]
}

export type ShotOutcome = 'miss' | 'blocked' | 'saved' | 'goal'
const OUTCOMES: readonly ShotOutcome[] = ['miss', 'blocked', 'saved', 'goal']

export interface DecodedShot {
  x: number
  y: number
  xG: number
  outcome: ShotOutcome
  insideBox: boolean
  header: boolean
}

export interface ShotSummary {
  total: number
  goals: number
  /** Defesas do goleiro (no alvo que não entraram). */
  saved: number
  /** Finalizações no alvo, incluindo os gols. */
  onTarget: number
  blocked: number
  outsideBox: number
  headers: number
  xG: number
}

export function decodeShots(packed: string): DecodedShot[] {
  if (!packed) return []
  return packed.split(';').filter(Boolean).map((token) => {
    const [x, y, xgMilli, code] = token.split(',').map(Number)
    return {
      x,
      y,
      xG: xgMilli / 1000,
      outcome: OUTCOMES[code % 4] ?? 'miss',
      insideBox: (code & 4) !== 0,
      header: (code & 8) !== 0,
    }
  })
}

export function decodeGridCells(grid: string): number[] {
  if (!grid) return []
  return grid.split('.').map((token) => Number.parseInt(token, 36) || 0)
}

export function summarizeShots(shots: readonly DecodedShot[]): ShotSummary {
  const summary: ShotSummary = { total: shots.length, goals: 0, saved: 0, onTarget: 0, blocked: 0, outsideBox: 0, headers: 0, xG: 0 }
  for (const shot of shots) {
    if (shot.outcome === 'goal') summary.goals += 1
    if (shot.outcome === 'saved') summary.saved += 1
    if (shot.outcome === 'saved' || shot.outcome === 'goal') summary.onTarget += 1
    if (shot.outcome === 'blocked') summary.blocked += 1
    if (!shot.insideBox) summary.outsideBox += 1
    if (shot.header) summary.headers += 1
    summary.xG += shot.xG
  }
  return summary
}

export function filterShots(shots: readonly DecodedShot[], mode: 'all' | 'inside' | 'outside'): DecodedShot[] {
  if (mode === 'all') return [...shots]
  if (mode === 'inside') return shots.filter((shot) => shot.insideBox)
  return shots.filter((shot) => !shot.insideBox)
}

export interface DecodedPlayerMap {
  competition: string
  leagueId: number | null
  heatPoints: number
  cells: number[]
  maxCell: number
  dominant: { col: number; row: number; count: number } | null
  shots: DecodedShot[]
  shotSummary: ShotSummary
}

export function decodePlayerMap(map: PlayerMapData | null | undefined): DecodedPlayerMap | null {
  if (!map) return null
  const cells = decodeGridCells(map.grid)
  let maxCell = 0
  let dominant: DecodedPlayerMap['dominant'] = null
  cells.forEach((count, index) => {
    if (count > maxCell) {
      maxCell = count
      dominant = { col: index % HEAT_COLS, row: Math.floor(index / HEAT_COLS), count }
    }
  })
  const shots = decodeShots(map.shots)
  return {
    competition: map.competition,
    leagueId: map.leagueId,
    heatPoints: map.heatPoints,
    cells,
    maxCell,
    dominant,
    shots,
    shotSummary: summarizeShots(shots),
  }
}

export function zoneDescription(dominant: DecodedPlayerMap['dominant']): string | null {
  if (!dominant) return null
  const length = dominant.col <= 2 ? 'campo de defesa' : dominant.col <= 5 ? 'meio-campo' : 'campo de ataque'
  const width = dominant.row <= 1 ? 'lateral superior' : dominant.row <= 3 ? 'faixa central' : 'lateral inferior'
  return `${Math.round((dominant.col + 0.5) * (100 / HEAT_COLS))}% do comprimento, ${width} (${length})`
}
