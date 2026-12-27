/**
 * Elencos 2027 + estatísticas 2026 de jogadores — parsers e validações puras.
 *
 * Fonte: FotMob. As páginas de clube e de jogador carregam o payload em
 * `script#__NEXT_DATA__` (props.pageProps.fallback). A temporada 2026 vem dos
 * arquivos públicos de estatística por liga em data.fotmob.com/stats, um por
 * métrica (`mins_played`, `goals`, `goal_assist`, `yellow_card`, `red_card`,
 * `expected_goals`, `expected_assists`).
 *
 * Este módulo não faz I/O: recebe strings/objetos já baixados (ou lidos dos
 * snapshots) e devolve estruturas normalizadas. O coletor
 * (`scripts/collect-squads-2027.mjs`) cuida de rede, snapshots e escrita.
 */

import { createHash } from 'node:crypto'

export const FOTMOB_TEAM_URL = (teamId, slug) => `https://www.fotmob.com/en-GB/teams/${teamId}/${slug}`
export const FOTMOB_PLAYER_URL = (playerId, slug) => `https://www.fotmob.com/en-GB/players/${playerId}/${slug}`
export const FOTMOB_STATS_URL = (leagueId, seasonId, statKey) =>
  `https://data.fotmob.com/stats/${leagueId}/season/${seasonId}/${statKey}.json`

export const FOTMOB_LEAGUES = {
  A: { id: 268, name: 'Série A', key: 'serie-a' },
  B: { id: 8814, name: 'Série B', key: 'serie-b' },
}

/** Métricas por jogador coletadas por temporada (ordem estável para hashes). */
export const PLAYER_STAT_KEYS = [
  'mins_played',
  'goals',
  'goal_assist',
  'yellow_card',
  'red_card',
  'expected_goals',
  'expected_assists',
]

/** Grade do mapa de calor: 10 colunas (comprimento) x 6 linhas (largura). */
export const HEATMAP_COLS = 10
export const HEATMAP_ROWS = 6

/**
 * Clube do Brasileirão 2027 (id em data/serie-a-2027.json) → time no FotMob.
 * IDs conferidos pela API de sugestão do FotMob em 2026-12-27; o coletor
 * valida `details.id` da página do time contra esta tabela.
 */
export const FOTMOB_TEAMS_2027 = {
  'athletico-pr': { teamId: 10273, name: 'Athletico Paranaense', slug: 'athletico-paranaense' },
  'atletico-mg': { teamId: 10272, name: 'Atlético-MG', slug: 'atletico-mg' },
  bahia: { teamId: 7877, name: 'Bahia', slug: 'bahia' },
  corinthians: { teamId: 9808, name: 'Corinthians', slug: 'corinthians' },
  coritiba: { teamId: 9767, name: 'Coritiba', slug: 'coritiba' },
  cruzeiro: { teamId: 9781, name: 'Cruzeiro', slug: 'cruzeiro' },
  flamengo: { teamId: 9770, name: 'Flamengo', slug: 'flamengo' },
  fluminense: { teamId: 9863, name: 'Fluminense', slug: 'fluminense' },
  fortaleza: { teamId: 8287, name: 'Fortaleza', slug: 'fortaleza' },
  gremio: { teamId: 9769, name: 'Grêmio', slug: 'gremio' },
  juventude: { teamId: 10274, name: 'Juventude', slug: 'juventude' },
  mirassol: { teamId: 163782, name: 'Mirassol', slug: 'mirassol' },
  novorizontino: { teamId: 581838, name: 'Novorizontino', slug: 'novorizontino' },
  palmeiras: { teamId: 10283, name: 'Palmeiras', slug: 'palmeiras' },
  bragantino: { teamId: 109705, name: 'RB Bragantino', slug: 'rb-bragantino' },
  santos: { teamId: 8514, name: 'Santos', slug: 'santos' },
  'sao-paulo': { teamId: 10277, name: 'São Paulo', slug: 'sao-paulo' },
  vasco: { teamId: 10276, name: 'Vasco da Gama', slug: 'vasco-da-gama' },
  'vila-nova': { teamId: 109706, name: 'Vila Nova', slug: 'vila-nova' },
  vitoria: { teamId: 7733, name: 'Vitória', slug: 'vitoria' },
}

export const POSITION_GROUP_ORDER = ['GK', 'DEF', 'MID', 'ATT']
const SQUAD_GROUP_TO_CODE = { keepers: 'GK', defenders: 'DEF', midfielders: 'MID', attackers: 'ATT' }
const SHOT_TYPES = { RightFoot: 0, LeftFoot: 1, Header: 2 }
const OUTCOMES = ['miss', 'blocked', 'saved', 'goal']
const OUTCOME_CODES = { miss: 0, blocked: 1, saved: 2, goal: 3 }

export function slugify(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'player'
}

export function sha256Hex(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

/** Conteúdo canônico (chaves ordenadas) para hashes estáveis entre snapshots. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

/** Extrai e faz parse do script#__NEXT_DATA__ da página. */
export function parseNextData(html) {
  const match = String(html).match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)
  if (!match) throw new Error('__NEXT_DATA__ ausente na página')
  try {
    return JSON.parse(match[1])
  } catch (error) {
    throw new Error(`__NEXT_DATA__ com JSON inválido: ${error.message}`)
  }
}

function fallbackOf(nextData) {
  return nextData?.props?.pageProps?.fallback ?? {}
}

/** Objeto do time dentro do fallback do Next (`team-<id>` ou `team:<id>`). */
export function teamFallback(nextData, teamId) {
  const fallback = fallbackOf(nextData)
  const team = fallback[`team-${teamId}`] ?? fallback[`team:${teamId}`]
  if (!team) throw new Error(`fallback sem team-${teamId}: chaves=${Object.keys(fallback).join(',')}`)
  return team
}

/** Objeto do jogador dentro do fallback do Next (`player:<id>` ou `player-<id>`). */
export function playerFallback(nextData, playerId) {
  const fallback = fallbackOf(nextData)
  const player = fallback[`player:${playerId}`] ?? fallback[`player-${playerId}`]
  if (!player) throw new Error(`fallback sem player:${playerId}: chaves=${Object.keys(fallback).join(',')}`)
  return player
}

function toInt(value) {
  return Number.isFinite(value) ? Math.trunc(value) : null
}

function normalizeSquadMember(member, group) {
  const id = toInt(member?.id)
  if (!id) throw new Error(`membro de elenco sem id: ${JSON.stringify(member).slice(0, 120)}`)
  const name = String(member?.name ?? '').trim()
  if (!name) throw new Error(`membro ${id} sem nome`)
  return {
    id,
    name,
    shirt: toInt(member?.shirtNumber),
    group,
    positionCodes: member?.positionIdsDesc ? String(member.positionIdsDesc) : null,
    age: toInt(member?.age),
    birthDate: member?.dateOfBirth ? String(member.dateOfBirth) : null,
    nationality: member?.ccode ? String(member.ccode) : null,
    heightCm: toInt(member?.height),
  }
}

/**
 * Temporadas de Série A/B declaradas pela página do time
 * (`stats.tournamentSeasons`). É assim que o coletor descobre o seasonId do
 * ano pedido sem chutar URLs — em 2026: Série A `1000000388`, Série B
 * `1000000394`.
 */
export function extractLeagueSeasons(teamData) {
  const list = teamData?.stats?.tournamentSeasons ?? []
  const byId = new Map(Object.values(FOTMOB_LEAGUES).map((league) => [String(league.id), league]))
  const found = new Map()
  for (const entry of list) {
    const parent = String(entry?.parentLeagueId ?? '')
    const league = byId.get(parent)
    if (!league) continue
    if (league.id === FOTMOB_LEAGUES.A.id && entry?.leagueName !== 'Série A') continue
    if (league.id === FOTMOB_LEAGUES.B.id && entry?.leagueName !== 'Série B') continue
    const seasonId = String(entry?.tournamentId ?? '')
    const season = String(entry?.season ?? '')
    if (!seasonId || !season) continue
    found.set(`${league.key}:${season}`, { league: league.id === FOTMOB_LEAGUES.A.id ? 'A' : 'B', season, seasonId, name: entry.name })
  }
  return [...found.values()].sort((a, b) => a.season.localeCompare(b.season) || a.league.localeCompare(b.league))
}

/**
 * Normaliza a página do time: identidade, temporadas de liga e elenco atual
 * agrupado por posição (goleiros, defensores, meias, atacantes). O técnico
 * (`coach`) não entra no elenco de jogadores.
 */
export function parseTeamPage({ html, url, fetchedAt, clubId, clubName, teamId }) {
  const nextData = parseNextData(html)
  const team = teamFallback(nextData, teamId)
  const details = team?.details ?? {}
  if (Number(details.id) !== Number(teamId)) {
    throw new Error(`página do time devolveu id ${details.id}, esperado ${teamId} (${clubId})`)
  }
  const groups = team?.squad?.squad
  if (!Array.isArray(groups)) throw new Error(`time ${teamId} sem lista de elenco`)
  const players = []
  for (const group of groups) {
    const code = SQUAD_GROUP_TO_CODE[group?.title]
    if (!code) continue
    for (const member of group?.members ?? []) players.push(normalizeSquadMember(member, code))
  }
  if (players.length === 0) throw new Error(`elenco vazio para ${clubId} (time ${teamId})`)
  players.sort((left, right) => {
    const groupDelta = POSITION_GROUP_ORDER.indexOf(left.group) - POSITION_GROUP_ORDER.indexOf(right.group)
    if (groupDelta !== 0) return groupDelta
    if (left.shirt !== null && right.shirt !== null && left.shirt !== right.shirt) return left.shirt - right.shirt
    if (left.shirt === null && right.shirt !== null) return 1
    if (left.shirt !== null && right.shirt === null) return -1
    return left.name.localeCompare(right.name, 'pt-BR')
  })
  return {
    clubId,
    clubName,
    teamId: Number(teamId),
    teamName: String(details.name ?? clubName),
    sourceUrl: url,
    fetchedAt,
    htmlSha256: sha256Hex(html),
    leagueSeasons: extractLeagueSeasons(team),
    players,
  }
}

/** Parse de um arquivo `data.fotmob.com/stats/.../<stat>.json`. */
export function parseStatFile(text, statKey) {
  const payload = JSON.parse(text)
  const list = payload?.TopLists?.[0]
  if (!list) throw new Error(`arquivo de estatística sem TopLists[0]: ${statKey}`)
  const name = String(list.StatName ?? '')
  if (name !== statKey) throw new Error(`arquivo de estatística ${statKey} trouxe StatName=${name}`)
  const rows = (list.StatList ?? []).map((row) => ({
    id: toInt(row?.ParticiantId),
    name: String(row?.ParticipantName ?? '').trim(),
    teamId: toInt(row?.TeamId),
    teamName: String(row?.TeamName ?? '').trim(),
    value: typeof row?.StatValue === 'number' ? row.StatValue : Number(row?.StatValue ?? 0),
    minutes: toInt(row?.MinutesPlayed) ?? 0,
    matches: toInt(row?.MatchesPlayed) ?? 0,
    rank: toInt(row?.Rank),
  }))
  if (rows.some((row) => !row.id || !row.name)) throw new Error(`linha sem jogador em ${statKey}`)
  return { statName: name, leagueName: String(payload?.LeagueName ?? ''), rows }
}

function roundTo(value, digits) {
  const factor = 10 ** digits
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor
}

/**
 * Junta os arquivos de estatística de UMA liga/temporada num mapa por jogador.
 * `mins_played` é a base (jogos e minutos de quem entrou em campo); as demais
 * métricas só aparecem para quem tem valor > 0, então ausência = zero.
 */
export function mergeLeagueStats({ leagueKey, season, seasonId, files }) {
  const base = files.mins_played
  if (!base) throw new Error(`faltou mins_played na liga ${leagueKey} ${season}`)
  const byId = new Map()
  for (const row of base.rows) {
    const matches = row.matches
    const minutes = row.minutes
    if (matches <= 0 || minutes <= 0) throw new Error(`mins_played inválido para ${row.id}: ${matches} jogos, ${minutes} min`)
    byId.set(row.id, {
      league: leagueKey,
      seasonId,
      matches,
      minutes,
      goals: 0,
      assists: 0,
      yellow: 0,
      red: 0,
      xG: 0,
      xA: 0,
      teamId: row.teamId,
      teamName: row.teamName,
    })
  }
  const extras = []
  const applyStat = (key, field, digits = 0) => {
    const file = files[key]
    if (!file) throw new Error(`faltou ${key} na liga ${leagueKey} ${season}`)
    for (const row of file.rows) {
      const entry = byId.get(row.id)
      if (!entry) {
        extras.push({ key, id: row.id, name: row.name })
        continue
      }
      entry[field] = digits === 0 ? Math.round(row.value) : roundTo(row.value, digits)
    }
  }
  applyStat('goals', 'goals')
  applyStat('goal_assist', 'assists')
  applyStat('yellow_card', 'yellow')
  applyStat('red_card', 'red')
  applyStat('expected_goals', 'xG', 2)
  applyStat('expected_assists', 'xA', 2)
  return { leagueKey, season, seasonId, players: byId, extras }
}

/**
 * Cruza as duas ligas (A tem prioridade quando o jogador aparece nas duas):
 * cada jogador recebe um único registro 2026 com a competição em que jogou.
 */
export function buildPlayerStats({ statsByLeague, teamIdToClubId }) {
  const merged = new Map()
  for (const leagueKey of ['B', 'A']) {
    const league = statsByLeague[leagueKey]
    if (!league) continue
    for (const [playerId, row] of league.players) {
      merged.set(playerId, {
        league: row.league,
        matches: row.matches,
        minutes: row.minutes,
        goals: row.goals,
        assists: row.assists,
        yellow: row.yellow,
        red: row.red,
        xG: row.xG,
        xA: row.xA,
        clubId: teamIdToClubId.get(row.teamId) ?? null,
        teamName: row.teamName,
      })
    }
  }
  return merged
}

/** Competição do bloco `firstSeasonStats` (primeira temporada/torneio do jogador). */
export function resolvePlayerCompetition(playerData) {
  const season = playerData?.statSeasons?.[0]
  const tournaments = season?.tournaments ?? []
  const leagueIds = new Set(Object.values(FOTMOB_LEAGUES).map((league) => league.id))
  const league = tournaments.find((tournament) => leagueIds.has(Number(tournament?.tournamentId)))
  if (league) {
    const info = Object.values(FOTMOB_LEAGUES).find((entry) => entry.id === Number(league.tournamentId))
    return { competition: info.name, leagueId: info.id }
  }
  const fallback = tournaments[0]
  return {
    competition: fallback?.name ? String(fallback.name) : 'Outras competições',
    leagueId: null,
  }
}

export function heatGridIndex(x, y, cols = HEATMAP_COLS, rows = HEATMAP_ROWS) {
  const clampedX = Math.min(99.999, Math.max(0, Number(x) || 0))
  const clampedY = Math.min(99.999, Math.max(0, Number(y) || 0))
  const col = Math.floor((clampedX / 100) * cols)
  const row = Math.floor((clampedY / 100) * rows)
  return row * cols + col
}

/** Agrega as coordenadas do heatmap numa grade fixa `cols x rows`. */
export function aggregateHeatmap(coordinates, cols = HEATMAP_COLS, rows = HEATMAP_ROWS) {
  const grid = new Array(cols * rows).fill(0)
  for (const point of coordinates ?? []) {
    grid[heatGridIndex(point?.x, point?.y, cols, rows)] += 1
  }
  return grid
}

function shotTuple(shot) {
  const x = Math.min(100, Math.max(0, Math.round(Number(shot?.x) || 0)))
  const y = Math.min(100, Math.max(0, Math.round(Number(shot?.y) || 0)))
  const xgMilli = Math.min(1000, Math.max(0, Math.round((Number(shot?.expectedGoals) || 0) * 1000)))
  let outcome = 'miss'
  if (shot?.eventType === 'Goal') outcome = 'goal'
  else if (shot?.eventType === 'AttemptSaved') outcome = 'saved'
  else if (shot?.isBlocked) outcome = 'blocked'
  const insideBox = shot?.isFromInsideBox === true || shot?.box === 'InsideBox'
  const header = shot?.shotType === 'Header'
  const code = (OUTCOME_CODES[outcome] ?? 0) + (insideBox ? 4 : 0) + (header ? 8 : 0)
  return [x, y, xgMilli, code]
}

function emptyStatsSection(playerData) {
  const section = playerData?.firstSeasonStats?.statsSection
  if (!section) return {}
  const out = {}
  for (const group of section.items ?? []) {
    for (const item of group?.items ?? []) {
      const key = String(item?.localizedTitleId ?? '')
      if (key === 'goals') out.goals = Math.round(Number(item.statValue))
      if (key === 'shots') out.shots = Math.round(Number(item.statValue))
      if (key === 'assists') out.assists = Math.round(Number(item.statValue))
    }
  }
  return out
}

/**
 * Normaliza a página do jogador nos mapas usados pela UI: grade de calor
 * (zonas de atividade) e chutes (x, y, xG, resultado, dentro da área, cabeceio).
 */
export function parsePlayerPage({ html, url, fetchedAt, playerId }) {
  const nextData = parseNextData(html)
  const data = playerFallback(nextData, playerId)
  if (Number(data?.id) !== Number(playerId)) {
    throw new Error(`página do jogador devolveu id ${data?.id}, esperado ${playerId}`)
  }
  const firstSeason = data?.firstSeasonStats ?? {}
  const coordinates = firstSeason?.heatmap?.coordinates ?? []
  const shots = Array.isArray(firstSeason?.shotmap) ? firstSeason.shotmap : []
  const season = String(data?.statSeasons?.[0]?.seasonName ?? '')
  const { competition, leagueId } = resolvePlayerCompetition(data)
  const grid = aggregateHeatmap(coordinates)
  const statsSection = emptyStatsSection(data)
  const shotTuples = shots.map(shotTuple)
  if (statsSection.shots !== undefined && Math.abs(statsSection.shots - shots.length) > 1) {
    statsSection.restrictedShots = shots.length
  }
  return {
    playerId: Number(playerId),
    name: String(data?.name ?? '').trim(),
    sourceUrl: url,
    fetchedAt,
    htmlSha256: sha256Hex(html),
    season,
    competition,
    leagueId,
    heatPoints: coordinates.length,
    grid,
    shots: shotTuples,
    statsSection,
  }
}

/** Empacota a grade em base36 separada por ponto (60 inteiros → texto curto). */
export function encodeGrid(grid) {
  return grid.map((count) => Math.max(0, Math.round(count)).toString(36)).join('.')
}

export function decodeGrid(encoded) {
  return encoded.split('.').map((token) => Number.parseInt(token, 36) || 0)
}

/** Empacota os chutes: `x,y,xgMil,flags` separados por `;`. */
export function packShots(shots) {
  return shots.map(([x, y, xg, code]) => `${x},${y},${xg},${code}`).join(';')
}

export function unpackShots(packed) {
  if (!packed) return []
  return packed.split(';').map((token) => {
    const [x, y, xg, code] = token.split(',').map(Number)
    return {
      x,
      y,
      xG: xg / 1000,
      outcome: OUTCOMES[code % 4] ?? 'miss',
      insideBox: (code & 4) !== 0,
      header: (code & 8) !== 0,
    }
  })
}

/**
 * Validação do pacote completo. Lança quando algo quebra invariantes; devolve
 * o resumo de cobertura quando passa.
 */
export function validateSquads2027({ clubs, squads, stats, maps, season = '2026' }) {
  const errors = []
  const clubIds = Object.keys(clubs)
  if (clubIds.length !== 20) errors.push(`esperados 20 clubes 2027, recebidos ${clubIds.length}`)
  const seenClubs = new Set()
  const playerClub = new Map()
  const groupCount = { GK: 0, DEF: 0, MID: 0, ATT: 0 }
  for (const squad of squads) {
    if (seenClubs.has(squad.clubId)) errors.push(`clube duplicado no elenco: ${squad.clubId}`)
    seenClubs.add(squad.clubId)
    if (!(squad.clubId in clubs)) errors.push(`clube fora de data/serie-a-2027.json: ${squad.clubId}`)
    if (squad.players.length < 11) errors.push(`elenco curto em ${squad.clubId}: ${squad.players.length}`)
    const positions = { GK: 0, DEF: 0, MID: 0, ATT: 0 }
    for (const player of squad.players) {
      if (playerClub.has(player.id)) {
        errors.push(`jogador ${player.id} (${player.name}) em dois clubes: ${playerClub.get(player.id)} e ${squad.clubId}`)
      }
      playerClub.set(player.id, squad.clubId)
      positions[player.group] = (positions[player.group] ?? 0) + 1
      groupCount[player.group] += 1
    }
    if (positions.GK < 1) errors.push(`${squad.clubId} sem goleiro`)
    if (positions.DEF + positions.MID + positions.ATT < 10) errors.push(`${squad.clubId} sem jogadores de linha suficientes`)
  }
  for (const clubId of clubIds) {
    if (!seenClubs.has(clubId)) errors.push(`clube sem elenco: ${clubId}`)
  }
  const playerCount = playerClub.size
  let withStats = 0
  let withMaps = 0
  for (const playerId of playerClub.keys()) {
    const stat = stats.get(playerId)
    if (stat) {
      withStats += 1
      if (!(stat.matches >= 1) || !(stat.minutes >= 1)) errors.push(`estatística inválida para ${playerId}`)
      if (stat.minutes > stat.matches * 130) errors.push(`minutos absurdos para ${playerId}: ${stat.minutes} em ${stat.matches} jogos`)
      if (stat.goals < 0 || stat.assists < 0 || stat.yellow < 0 || stat.red < 0) errors.push(`negativo na estatística de ${playerId}`)
      if (stat.league !== 'A' && stat.league !== 'B') errors.push(`liga inválida para ${playerId}: ${stat.league}`)
    }
    const map = maps.get(playerId)
    if (map) {
      withMaps += 1
      if (map.grid.length !== HEATMAP_COLS * HEATMAP_ROWS) errors.push(`grade inválida para ${playerId}`)
      const heatTotal = map.grid.reduce((sum, value) => sum + value, 0)
      if (heatTotal !== map.heatPoints) errors.push(`grade de ${playerId} soma ${heatTotal}, esperado ${map.heatPoints}`)
      if (map.leagueId !== null && map.leagueId !== 268 && map.leagueId !== 8814) errors.push(`liga do mapa inválida para ${playerId}`)
      for (const shot of map.shots) {
        if (shot[0] < 0 || shot[0] > 100 || shot[1] < 0 || shot[1] > 100) errors.push(`coordenada de chute fora do campo (${playerId})`)
        if (shot[2] < 0 || shot[2] > 1000) errors.push(`xG de chute fora da faixa (${playerId})`)
        if (shot[3] < 0 || shot[3] > 15) errors.push(`flags de chute inválidas (${playerId})`)
      }
      const restricted = map.statsSection?.restrictedShots
      if (restricted !== undefined && Math.abs(restricted - map.shots.length) > 1) {
        errors.push(`chutes do mapa (${map.shots.length}) divergem do statsSection (${restricted}) em ${playerId}`)
      }
    }
  }
  if (errors.length > 0) {
    const head = errors.slice(0, 12).join('\n  - ')
    throw new Error(`validateSquads2027 falhou (${errors.length} erros):\n  - ${head}`)
  }
  return {
    clubs: squads.length,
    players: playerCount,
    withStats,
    withMaps,
    shots: [...maps.values()].reduce((sum, map) => sum + map.shots.length, 0),
    heatPoints: [...maps.values()].reduce((sum, map) => sum + map.heatPoints, 0),
    byGroup: groupCount,
    season,
  }
}
