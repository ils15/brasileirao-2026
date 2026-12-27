/**
 * Renderização dos módulos TypeScript gerados a partir dos snapshots do
 * FotMob (elencos + estatísticas de jogadores). Funções puras: a mesma
 * entrada produz exatamente os mesmos bytes (ordem estável, sem relógio).
 */

import { encodeGrid, packShots } from './fotmob2027.mjs'

function literal(value) {
  return JSON.stringify(value)
}

function renderPlayerLine(player) {
  const fields = [
    `id: ${player.id}`,
    `name: ${literal(player.name)}`,
    `shirt: ${player.shirt === null ? 'null' : player.shirt}`,
    `group: ${literal(player.group)}`,
    `positionCodes: ${player.positionCodes === null ? 'null' : literal(player.positionCodes)}`,
    `age: ${player.age === null ? 'null' : player.age}`,
    `birthDate: ${player.birthDate === null ? 'null' : literal(player.birthDate)}`,
    `nationality: ${player.nationality === null ? 'null' : literal(player.nationality)}`,
    `heightCm: ${player.heightCm === null ? 'null' : player.heightCm}`,
  ]
  return `      { ${fields.join(', ')} },`
}

function renderStatsLine([playerId, stat]) {
  const fields = [
    `league: ${literal(stat.league)}`,
    `matches: ${stat.matches}`,
    `minutes: ${stat.minutes}`,
    `goals: ${stat.goals}`,
    `assists: ${stat.assists}`,
    `yellow: ${stat.yellow}`,
    `red: ${stat.red}`,
    `xG: ${stat.xG}`,
    `xA: ${stat.xA}`,
    `clubId: ${stat.clubId === null ? 'null' : literal(stat.clubId)}`,
    `teamName: ${literal(stat.teamName)}`,
  ]
  return `    ${playerId}: { ${fields.join(', ')} },`
}

function renderMapLine([playerId, map]) {
  const fields = [
    `competition: ${literal(map.competition)}`,
    `leagueId: ${map.leagueId === null ? 'null' : map.leagueId}`,
    `heatPoints: ${map.heatPoints}`,
    `grid: ${literal(encodeGrid(map.grid))}`,
    `shots: ${literal(packShots(map.shots))}`,
  ]
  return `    ${playerId}: { ${fields.join(', ')} },`
}

function seasonTypeUnion(seasons) {
  return seasons.map((season) => literal(String(season))).join(' | ')
}

export function renderSquadsModule({ squads, statsBySeason, meta }) {
  const playerCount = squads.reduce((sum, squad) => sum + squad.players.length, 0)
  const squadPlayerIds = new Set(squads.flatMap((squad) => squad.players.map((player) => player.id)))
  const seasons = [...statsBySeason.keys()].sort()
  const lines = []
  lines.push('/**')
  lines.push(' * Elencos 2027 e estatísticas de jogadores por temporada — GERADO por')
  lines.push(' * scripts/collect-squads-2027.mjs a partir dos snapshots do FotMob em')
  lines.push(' * data/source-snapshots/fotmob/ (ver docs/elencos-2027.md). NÃO EDITAR À MÃO.')
  lines.push(' *')
  lines.push(' * Fonte: FotMob — elenco atual por clube (página do time, `__NEXT_DATA__`) e')
  lines.push(' * estatísticas por temporada de Série A/B (`data.fotmob.com/stats`, arquivos')
  lines.push(` * por métrica). Coleta: ${meta.collectedAt}.`)
  lines.push(' * Cada jogador é identificado pelo id do FotMob; clubes usam os ids de')
  lines.push(' * data/serie-a-2027.json. Jogador de clube promovido em 2026 tem estatística')
  lines.push(" * da Série B (`league: 'B'`); quem não jogou a liga na temporada fica sem registro.")
  lines.push(' */')
  lines.push('')
  lines.push("export type SquadPositionGroup = 'GK' | 'DEF' | 'MID' | 'ATT'")
  lines.push('')
  lines.push('export interface SquadPlayer2027 {')
  lines.push('  id: number')
  lines.push('  name: string')
  lines.push('  shirt: number | null')
  lines.push('  group: SquadPositionGroup')
  lines.push('  positionCodes: string | null')
  lines.push('  age: number | null')
  lines.push('  birthDate: string | null')
  lines.push('  nationality: string | null')
  lines.push('  heightCm: number | null')
  lines.push('}')
  lines.push('')
  lines.push('export interface ClubSquad2027 {')
  lines.push('  clubId: string')
  lines.push('  name: string')
  lines.push('  teamId: number')
  lines.push('  sourceUrl: string')
  lines.push('  players: readonly SquadPlayer2027[]')
  lines.push('}')
  lines.push('')
  lines.push('export interface PlayerSeasonStats {')
  lines.push("  league: 'A' | 'B'")
  lines.push('  matches: number')
  lines.push('  minutes: number')
  lines.push('  goals: number')
  lines.push('  assists: number')
  lines.push('  yellow: number')
  lines.push('  red: number')
  lines.push('  xG: number')
  lines.push('  xA: number')
  lines.push('  /** Clube em que jogou a temporada quando ele está na Série A 2027; null se a fonte só traz o nome. */')
  lines.push('  clubId: string | null')
  lines.push('  teamName: string')
  lines.push('}')
  lines.push('')
  lines.push(`export type PlayerStatsSeason = ${seasons.length > 0 ? seasonTypeUnion(seasons) : 'never'}`)
  lines.push('')
  lines.push('export const SQUADS_SOURCE = {')
  lines.push("  name: 'FotMob',")
  lines.push(`  collectedAt: ${literal(meta.collectedAt)},`)
  lines.push(`  seasons: ${literal(seasons)},`)
  lines.push(`  clubs: ${squads.length},`)
  lines.push(`  players: ${playerCount},`)
  lines.push(`  statsFiles: ${meta.statsFiles},`)
  lines.push(`  playerPages: ${meta.playerPages},`)
  lines.push('  coverage: {')
  for (const season of seasons) {
    const seasonStats = statsBySeason.get(season)
    let covered = 0
    for (const playerId of seasonStats.keys()) if (squadPlayerIds.has(playerId)) covered += 1
    lines.push(`    ${literal(season)}: { playersWithStats: ${covered} },`)
  }
  lines.push('  },')
  lines.push('  sha256: {')
  lines.push(`    teams: ${literal(meta.teamsSha256)},`)
  lines.push(`    stats: ${literal(meta.statsSha256)},`)
  lines.push(`    maps: ${literal(meta.mapsSha256)},`)
  lines.push('  },')
  lines.push('} as const')
  lines.push('')
  lines.push('export const squads2027: readonly ClubSquad2027[] = [')
  for (const squad of squads) {
    lines.push('  {')
    lines.push(`    clubId: ${literal(squad.clubId)},`)
    lines.push(`    name: ${literal(squad.clubName)},`)
    lines.push(`    teamId: ${squad.teamId},`)
    lines.push(`    sourceUrl: ${literal(squad.sourceUrl)},`)
    lines.push('    players: [')
    for (const player of squad.players) lines.push(renderPlayerLine(player))
    lines.push('    ],')
    lines.push('  },')
  }
  lines.push(']')
  lines.push('')
  lines.push('export const playerStatsBySeason: Readonly<')
  lines.push('  Record<PlayerStatsSeason, Readonly<Record<number, PlayerSeasonStats>>>')
  lines.push('> = {')
  for (const season of seasons) {
    const entries = [...statsBySeason.get(season).entries()].sort((left, right) => left[0] - right[0])
    lines.push(`  ${literal(season)}: {`)
    for (const entry of entries) lines.push(renderStatsLine(entry))
    lines.push('  },')
  }
  lines.push('}')
  lines.push('')
  return lines.join('\n')
}

export function renderPlayerMapsModule({ mapsBySeason, meta }) {
  const seasons = [...mapsBySeason.keys()].sort()
  const lines = []
  lines.push('/**')
  lines.push(' * Mapas de calor e de chutes dos jogadores — GERADO por scripts/collect-squads-2027.mjs')
  lines.push(' * a partir de data/source-snapshots/fotmob/player-maps-<temporada>.json (páginas do')
  lines.push(' * jogador do FotMob, `__NEXT_DATA__` → firstSeasonStats.heatmap/shotmap). NÃO EDITAR À MÃO.')
  lines.push(' *')
  lines.push(` * Coleta: ${meta.collectedAt}.`)
  lines.push(' * `grid` codifica a grade 10x6 em base36 separada por ponto (linha = largura do')
  lines.push(' * campo, coluna = comprimento; ataque para a direita). `shots` empacota')
  lines.push(' * `x,y,xgMil,flags` por chute, separados por ponto e vírgula: flags = resultado')
  lines.push(' * (0 chute para fora, 1 bloqueado, 2 no alvo, 3 gol) + 4 se dentro da área + 8 se cabeceio.')
  lines.push(' * Coordenadas: x 0–100 do gol próprio ao gol adversário, y 0–100 de uma lateral à outra.')
  lines.push(' * A competição é a do bloco `firstSeasonStats` (Série A ou Série B na temporada).')
  lines.push(' */')
  lines.push('')
  lines.push('export interface PlayerMapData {')
  lines.push('  competition: string')
  lines.push('  leagueId: number | null')
  lines.push('  heatPoints: number')
  lines.push('  grid: string')
  lines.push('  shots: string')
  lines.push('}')
  lines.push('')
  lines.push(`export type PlayerMapSeason = ${seasons.length > 0 ? seasonTypeUnion(seasons) : 'never'}`)
  lines.push('')
  lines.push('export const PLAYER_MAPS_SOURCE = {')
  lines.push("  name: 'FotMob',")
  lines.push(`  collectedAt: ${literal(meta.collectedAt)},`)
  lines.push(`  seasons: ${literal(seasons)},`)
  lines.push(`  gridCols: ${meta.gridCols},`)
  lines.push(`  gridRows: ${meta.gridRows},`)
  lines.push(`  playerPages: ${meta.playerPages},`)
  lines.push('  coverage: {')
  for (const season of seasons) {
    const seasonMaps = mapsBySeason.get(season)
    let shotCount = 0
    for (const map of seasonMaps.values()) shotCount += map.shots.length
    lines.push(`    ${literal(season)}: { players: ${seasonMaps.size}, shots: ${shotCount} },`)
  }
  lines.push('  },')
  lines.push(`  sha256: ${literal(meta.mapsSha256)},`)
  lines.push('} as const')
  lines.push('')
  lines.push('export const playerMapsBySeason: Readonly<')
  lines.push('  Record<PlayerMapSeason, Readonly<Record<number, PlayerMapData>>>')
  lines.push('> = {')
  for (const season of seasons) {
    const entries = [...mapsBySeason.get(season).entries()].sort((left, right) => left[0] - right[0])
    lines.push(`  ${literal(season)}: {`)
    for (const entry of entries) lines.push(renderMapLine(entry))
    lines.push('  },')
  }
  lines.push('}')
  lines.push('')
  return lines.join('\n')
}
