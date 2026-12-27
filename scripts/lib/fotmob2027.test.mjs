import { describe, expect, it } from 'vitest'
import {
  FOTMOB_TEAMS_2027,
  HEATMAP_COLS,
  HEATMAP_ROWS,
  aggregateHeatmap,
  buildPlayerStats,
  decodeGrid,
  encodeGrid,
  extractLeagueSeasons,
  heatGridIndex,
  mergeLeagueStats,
  packShots,
  parseNextData,
  parsePlayerPage,
  parseStatFile,
  parseTeamPage,
  playerFallback,
  resolvePlayerCompetition,
  sha256Hex,
  slugify,
  teamFallback,
  unpackShots,
  validateSquads2027,
} from './fotmob2027.mjs'

const SQUAD_GROUPS = {
  keepers: ['Goleiro Um'],
  defenders: ['Zagueiro Um', 'Lateral Um', 'Zagueiro Dois', 'Lateral Dois'],
  midfielders: ['Volante Um', 'Meia Um', 'Meia Dois', 'Meia Três'],
  attackers: ['Ponta Um', 'Centroavante Um'],
}

function teamMember(id, name, extra = {}) {
  return {
    id,
    name,
    shirtNumber: id % 50,
    ccode: 'BRA',
    role: { key: 'player_long', fallback: 'Player' },
    positionIdsDesc: 'CM',
    height: 180,
    age: 25,
    dateOfBirth: '2001-01-01',
    ...extra,
  }
}

function teamFixture({ teamId = 1, dropCoachOnly = false } = {}) {
  let nextId = 100
  const groups = [
    { title: 'coach', members: [{ id: 9, name: 'Técnico' }] },
    ...Object.entries(SQUAD_GROUPS).map(([title, names]) => ({
      title,
      members: dropCoachOnly && title === 'keepers' ? [] : names.map((name) => teamMember((nextId += 1), name)),
    })),
  ]
  const fallback = {
    [`team-${teamId}`]: {
      details: { id: teamId, name: 'Clube Teste', latestSeason: '2027' },
      squad: { squad: groups, isNationalTeam: false },
      stats: {
        tournamentSeasons: [
          { name: 'Série A 2026', season: '2026', leagueName: 'Série A', tournamentId: '9001', parentLeagueId: '268' },
          { name: 'Série A 2027', season: '2027', leagueName: 'Série A', tournamentId: '9007', parentLeagueId: '268' },
          { name: 'Série B 2026', season: '2026', leagueName: 'Série B', tournamentId: '9002', parentLeagueId: '8814' },
          { name: 'Carioca 2026', season: '2026', leagueName: 'Carioca', tournamentId: '8001', parentLeagueId: '10272' },
        ],
      },
    },
  }
  const html = `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { fallback } } })}</script></body></html>`
  return html
}

function statRow(id, name, teamId, teamName, value, matches = 10, minutes = 900) {
  return { ParticipantName: name, ParticiantId: id, TeamId: teamId, TeamName: teamName, StatValue: value, MinutesPlayed: minutes, MatchesPlayed: matches, Rank: 1 }
}

function statFile(statKey, rows) {
  return JSON.stringify({ LeagueName: 'Série A', TopLists: [{ StatName: statKey, StatList: rows }] })
}

function playerPageFixture({ playerId = 555, season = '2026', tournament = { name: 'Série A', tournamentId: 268 }, shots, heat } = {}) {
  const data = {
    id: playerId,
    name: 'Jogador Teste',
    statSeasons: [{ seasonName: season, tournaments: [tournament, { name: 'Copa do Brasil', tournamentId: 9067 }] }],
    firstSeasonStats: {
      statsSection: {
        items: [
          { title: 'Shooting', items: [{ localizedTitleId: 'goals', statValue: '2' }, { localizedTitleId: 'shots', statValue: '3' }] },
          { title: 'Passing', items: [{ localizedTitleId: 'assists', statValue: '1' }] },
        ],
      },
      heatmap: { coordinates: heat ?? [{ x: 80, y: 10 }, { x: 82, y: 12 }, { x: 50, y: 50 }, { x: 10, y: 90 }] },
      shotmap: shots ?? [
        { x: 90.2, y: 40.6, expectedGoals: 0.45, eventType: 'Goal', isFromInsideBox: true, shotType: 'RightFoot', isBlocked: false },
        { x: 70.4, y: 55.5, expectedGoals: 0.08, eventType: 'Miss', isFromInsideBox: false, shotType: 'LeftFoot', isBlocked: false },
        { x: 95.5, y: 30.1, expectedGoals: 0.2, eventType: 'AttemptSaved', isFromInsideBox: true, shotType: 'Header', isBlocked: false },
      ],
    },
  }
  const fallback = { [`player:${playerId}`]: data }
  return `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { fallback } } })}</script></body></html>`
}

describe('fotmob2027 — página do time', () => {
  it('normaliza elenco por posição, descarta o técnico e extrai temporadas de liga', () => {
    const snapshot = parseTeamPage({
      html: teamFixture({ teamId: 10273 }),
      url: 'https://www.fotmob.com/en-GB/teams/10273/athletico-paranaense',
      fetchedAt: '2026-12-27T00:00:00Z',
      clubId: 'athletico-pr',
      clubName: 'Athletico-PR',
      teamId: 10273,
    })
    expect(snapshot.teamName).toBe('Clube Teste')
    expect(snapshot.players.length).toBe(11)
    expect(snapshot.players.map((player) => player.group)).toEqual([
      'GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'ATT', 'ATT',
    ])
    expect(snapshot.players.some((player) => player.name === 'Técnico')).toBe(false)
    expect(snapshot.players.every((player) => typeof player.id === 'number')).toBe(true)
    expect(snapshot.players[0]).toMatchObject({ name: 'Goleiro Um', group: 'GK', nationality: 'BRA', heightCm: 180, age: 25 })
    expect(snapshot.leagueSeasons).toEqual([
      { league: 'A', season: '2026', seasonId: '9001', name: 'Série A 2026' },
      { league: 'B', season: '2026', seasonId: '9002', name: 'Série B 2026' },
      { league: 'A', season: '2027', seasonId: '9007', name: 'Série A 2027' },
    ])
    expect(snapshot.htmlSha256).toBe(sha256Hex(teamFixture({ teamId: 10273 })))
  })

  it('falha quando a página devolve outro time ou não tem elenco', () => {
    expect(() => parseTeamPage({
      html: teamFixture({ teamId: 999 }),
      url: 'https://exemplo/1',
      fetchedAt: '2026-12-27T00:00:00Z',
      clubId: 'athletico-pr',
      clubName: 'Athletico-PR',
      teamId: 10273,
    })).toThrow(/fallback sem team-10273/)
    expect(() => parseTeamPage({
      html: teamFixture({ teamId: 10273 }).replace('"details":{"id":10273', '"details":{"id":999'),
      url: 'https://exemplo/1',
      fetchedAt: '2026-12-27T00:00:00Z',
      clubId: 'athletico-pr',
      clubName: 'Athletico-PR',
      teamId: 10273,
    })).toThrow(/esperado 10273/)
    expect(() => parseTeamPage({
      html: '<html></html>',
      url: 'https://exemplo/1',
      fetchedAt: '2026-12-27T00:00:00Z',
      clubId: 'x',
      clubName: 'X',
      teamId: 1,
    })).toThrow(/__NEXT_DATA__/)
  })

  it('resolve o fallback com hífen ou dois-pontos e ignora ligas fora de Série A/B', () => {
    const nd = parseNextData(`<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"fallback":{"team:7":{"x":1},"player:8":{"y":2}}}}}</script>`)
    expect(teamFallback(nd, 7)).toEqual({ x: 1 })
    expect(playerFallback(nd, 8)).toEqual({ y: 2 })
    expect(extractLeagueSeasons({
      stats: {
        tournamentSeasons: [
          { leagueName: 'Carioca', season: '2026', tournamentId: '1', parentLeagueId: '10272' },
          { leagueName: 'Série A', season: '2026', tournamentId: '2', parentLeagueId: '268' },
          { leagueName: 'Série A', season: '2025', tournamentId: '3', parentLeagueId: '268' },
        ],
      },
    })).toEqual([
      { league: 'A', season: '2025', seasonId: '3', name: undefined },
      { league: 'A', season: '2026', seasonId: '2', name: undefined },
    ])
  })
})

describe('fotmob2027 — arquivos de estatística e merge', () => {
  const files = () => ({
    mins_played: parseStatFile(statFile('mins_played', [statRow(1, 'A', 10273, 'Athletico Paranaense', 900), statRow(2, 'B', 8517, 'Botafogo', 450, 10, 450)]), 'mins_played'),
    goals: parseStatFile(statFile('goals', [statRow(1, 'A', 10273, 'Athletico Paranaense', 5)]), 'goals'),
    goal_assist: parseStatFile(statFile('goal_assist', [statRow(1, 'A', 10273, 'Athletico Paranaense', 3)]), 'goal_assist'),
    yellow_card: parseStatFile(statFile('yellow_card', [statRow(1, 'A', 10273, 'Athletico Paranaense', 2)]), 'yellow_card'),
    red_card: parseStatFile(statFile('red_card', [statRow(2, 'B', 8517, 'Botafogo', 1)]), 'red_card'),
    expected_goals: parseStatFile(statFile('expected_goals', [statRow(1, 'A', 10273, 'Athletico Paranaense', 4.26)]), 'expected_goals'),
    expected_assists: parseStatFile(statFile('expected_assists', [statRow(1, 'A', 10273, 'Athletico Paranaense', 2.345)]), 'expected_assists'),
  })

  it('valida StatName e linhas essenciais', () => {
    expect(() => parseStatFile(statFile('goals', [statRow(1, 'A', 1, 'T', 1)]), 'goal_assist')).toThrow(/StatName=goals/)
    expect(() => parseStatFile('{"TopLists":[]}', 'goals')).toThrow(/TopLists/)
  })

  it('junta as métricas com mins_played como base e reporta extras', () => {
    const merged = mergeLeagueStats({ leagueKey: 'A', season: '2026', seasonId: '9001', files: files() })
    const first = merged.players.get(1)
    expect(first).toMatchObject({
      league: 'A', matches: 10, minutes: 900, goals: 5, assists: 3, yellow: 2, red: 0, xG: 4.26, xA: 2.35,
    })
    const second = merged.players.get(2)
    expect(second).toMatchObject({ matches: 10, minutes: 450, goals: 0, assists: 0, yellow: 0, red: 1, xG: 0, xA: 0 })
    const withExtras = mergeLeagueStats({
      leagueKey: 'A',
      season: '2026',
      seasonId: '9001',
      files: { ...files(), goals: parseStatFile(statFile('goals', [statRow(99, 'Z', 1, 'T', 1)]), 'goals') },
    })
    expect(withExtras.extras).toEqual([{ key: 'goals', id: 99, name: 'Z' }])
    const { mins_played: _omitted, ...withoutBase } = files()
    expect(() => mergeLeagueStats({ leagueKey: 'A', season: '2026', seasonId: '9001', files: withoutBase })).toThrow(/mins_played/)
    const badBase = parseStatFile(statFile('mins_played', [statRow(1, 'A', 1, 'T', 0, 0, 0)]), 'mins_played')
    expect(() => mergeLeagueStats({ leagueKey: 'A', season: '2026', seasonId: '9001', files: { ...files(), mins_played: badBase } })).toThrow(/mins_played inválido/)
  })

  it('prioriza Série A sobre Série B e preenche clube 2027 quando conhecido', () => {
    const serieA = mergeLeagueStats({ leagueKey: 'A', season: '2026', seasonId: '9001', files: files() })
    const serieB = mergeLeagueStats({ leagueKey: 'B', season: '2026', seasonId: '9002', files: files() })
    const map = buildPlayerStats({
      statsByLeague: { A: serieA, B: serieB },
      teamIdToClubId: new Map([[10273, 'athletico-pr']]),
    })
    expect(map.get(1).league).toBe('A')
    expect(map.get(1).clubId).toBe('athletico-pr')
    expect(map.get(2).clubId).toBeNull()
    expect(map.get(2).teamName).toBe('Botafogo')
  })
})

describe('fotmob2027 — página do jogador e mapas', () => {
  it('agrega o heatmap na grade 10x6 e empacota os chutes com flags', () => {
    const page = parsePlayerPage({
      html: playerPageFixture(),
      url: 'https://www.fotmob.com/en-GB/players/555/jogador-teste',
      fetchedAt: '2026-12-27T00:00:00Z',
      playerId: 555,
    })
    expect(page.season).toBe('2026')
    expect(page.competition).toBe('Série A')
    expect(page.leagueId).toBe(268)
    expect(page.heatPoints).toBe(4)
    expect(page.grid.length).toBe(HEATMAP_COLS * HEATMAP_ROWS)
    expect(page.grid.reduce((sum, value) => sum + value, 0)).toBe(4)
    expect(page.grid[heatGridIndex(80, 10)]).toBe(2)
    expect(page.grid[heatGridIndex(50, 50)]).toBe(1)
    expect(page.grid[heatGridIndex(10, 90)]).toBe(1)
    expect(page.statsSection).toMatchObject({ goals: 2, shots: 3, assists: 1 })
    expect(page.shots.length).toBe(3)
    const unpacked = unpackShots(packShots(page.shots))
    expect(unpacked[0]).toMatchObject({ x: 90, y: 41, outcome: 'goal', insideBox: true, header: false })
    expect(unpacked[0].xG).toBeCloseTo(0.45, 3)
    expect(unpacked[1]).toMatchObject({ outcome: 'miss', insideBox: false, header: false })
    expect(unpacked[2]).toMatchObject({ outcome: 'saved', insideBox: true, header: true })
  })

  it('lê a competição do bloco de temporada e cai para o primeiro torneio quando não é Série A/B', () => {
    expect(resolvePlayerCompetition({
      statSeasons: [{ tournaments: [{ name: 'Série B', tournamentId: 8814 }] }],
    })).toEqual({ competition: 'Série B', leagueId: 8814 })
    expect(resolvePlayerCompetition({
      statSeasons: [{ tournaments: [{ name: 'Paulista A1', tournamentId: 10244 }] }],
    })).toEqual({ competition: 'Paulista A1', leagueId: null })
    expect(resolvePlayerCompetition({})).toEqual({ competition: 'Outras competições', leagueId: null })
  })

  it('faz roundtrip de grade e chutes e deriva slug/heat index', () => {
    const grid = aggregateHeatmap([{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 100, y: 100 }])
    expect(decodeGrid(encodeGrid(grid))).toEqual(grid)
    expect(grid[0]).toBe(1)
    expect(grid.at(-1)).toBe(2)
    expect(encodeGrid([35, 1, 0])).toBe('z.1.0')
    expect(slugify('André Gómez')).toBe('andre-gomez')
    expect(heatGridIndex(-10, 500)).toBe(heatGridIndex(0, 99.99))
  })
})

describe('fotmob2027 — validação do pacote', () => {
  function buildFixture({ duplicate = false, missingClub = false, badGrid = false } = {}) {
    const clubIds = Object.keys(FOTMOB_TEAMS_2027)
    const clubs = Object.fromEntries(clubIds.map((id) => [id, id]))
    const squads = []
    const stats = new Map()
    const maps = new Map()
    let nextPlayerId = 1000
    clubIds.forEach((clubId, clubIndex) => {
      if (missingClub && clubIndex === 0) return
      const players = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'ATT', 'ATT'].map((group, index) => ({
        id: duplicate && clubIndex === 1 && index === 0 ? 1001 : (nextPlayerId += 1),
        name: `${clubId} ${index}`,
        shirt: index + 1,
        group,
        positionCodes: group,
        age: 25,
        birthDate: '2001-01-01',
        nationality: 'BRA',
        heightCm: 180,
      }))
      squads.push({ clubId, clubName: clubId, teamId: FOTMOB_TEAMS_2027[clubId].teamId, sourceUrl: `https://www.fotmob.com/en-GB/teams/${FOTMOB_TEAMS_2027[clubId].teamId}/x`, players })
      if (clubIndex === 0) {
        stats.set(players[0].id, { league: 'A', matches: 10, minutes: 900, goals: 1, assists: 1, yellow: 1, red: 0, xG: 1.2, xA: 0.8, clubId, teamName: 'Clube' })
        const grid = new Array(HEATMAP_COLS * HEATMAP_ROWS).fill(0)
        grid[0] = 5
        maps.set(players[0].id, { competition: 'Série A', leagueId: 268, heatPoints: badGrid ? 9 : 5, grid, shots: [[90, 40, 200, 7]] })
      }
    })
    return { clubs, squads, stats, maps }
  }

  it('aprova o pacote completo e resume a cobertura', () => {
    const fixture = buildFixture()
    const summary = validateSquads2027({ ...fixture, season: '2026' })
    expect(summary.clubs).toBe(20)
    expect(summary.players).toBe(220)
    expect(summary.withStats).toBe(1)
    expect(summary.withMaps).toBe(1)
    expect(summary.shots).toBe(1)
    expect(summary.byGroup.GK).toBe(20)
    expect(summary.byGroup.ATT).toBe(40)
  })

  it('reprova jogador duplicado, clube ausente e grade que não fecha o heatPoints', () => {
    expect(() => validateSquads2027({ ...buildFixture({ duplicate: true }) })).toThrow(/dois clubes/)
    expect(() => validateSquads2027({ ...buildFixture({ missingClub: true }) })).toThrow(/sem elenco/)
    expect(() => validateSquads2027({ ...buildFixture({ badGrid: true }) })).toThrow(/esperado 9/)
  })
})
