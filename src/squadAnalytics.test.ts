import { describe, expect, it } from 'vitest'
import {
  HEAT_COLS,
  HEAT_ROWS,
  allPlayers,
  availableSeasons,
  buildComparison,
  comparisonSummary,
  decodeGridCells,
  decodePlayerMap,
  decodeShots,
  defaultComparisonPair,
  filterShots,
  formatMetric,
  getClubById,
  getPlayerById,
  groupSquadByPosition,
  latestSeason,
  listClubs,
  mapOfPlayer,
  nationalityLabel,
  per90,
  statsForSeason,
  statsOfPlayer,
  summarizeShots,
  zoneDescription,
} from './squadAnalytics'

const season = latestSeason()

describe('squadAnalytics — índices e temporadas', () => {
  it('lista os 20 clubes e todos os jogadores com id único', () => {
    expect(listClubs().length).toBe(20)
    const ids = new Set<number>()
    for (const { player } of allPlayers()) {
      expect(ids.has(player.id)).toBe(false)
      ids.add(player.id)
    }
    expect(ids.size).toBe(allPlayers().length)
  })

  it('agrupa o elenco por posição preservando a ordem goleiro → atacante', () => {
    const club = listClubs()[0]!
    const groups = groupSquadByPosition(club)
    expect(groups.map((group) => group.group)).toEqual(['GK', 'DEF', 'MID', 'ATT'].filter((key) => groups.some((group) => group.group === key)))
    expect(groups.reduce((sum, group) => sum + group.players.length, 0)).toBe(club.players.length)
  })

  it('expõe temporadas disponíveis com a mais recente ao final', () => {
    const seasons = availableSeasons()
    expect(seasons.length).toBeGreaterThan(0)
    expect(seasons.at(-1)).toBe(season)
    expect(statsForSeason(season)).not.toBeNull()
  })

  it('encontra jogador e clube pelo id', () => {
    const sample = allPlayers().find(({ player }) => statsOfPlayer(player.id, season) !== null)!
    expect(getPlayerById(sample.player.id)?.player.name).toBe(sample.player.name)
    expect(getClubById(sample.club.clubId)?.clubId).toBe(sample.club.clubId)
    expect(getPlayerById(-1)).toBeUndefined()
    expect(getClubById('nao-existe')).toBeUndefined()
  })
})

describe('squadAnalytics — comparador', () => {
  it('monta linhas de totais e por 90 com líder coerente com o valor exibido', () => {
    const pair = defaultComparisonPair(season)!
    expect(pair[0]).not.toBe(pair[1])
    const rows = buildComparison(pair[0], pair[1], season)
    expect(rows.some((row) => row.group === 'total')).toBe(true)
    expect(rows.some((row) => row.group === 'per90')).toBe(true)

    const statsA = statsOfPlayer(pair[0], season)!
    const statsB = statsOfPlayer(pair[1], season)!
    const goals = rows.find((row) => row.id === 'total-goals')!
    expect(goals.a).toBe(statsA.goals)
    expect(goals.b).toBe(statsB.goals)
    if (statsA.goals > statsB.goals) expect(goals.leader).toBe('a')
    else if (statsB.goals > statsA.goals) expect(goals.leader).toBe('b')
    else expect(goals.leader).toBe('empate')

    const minutesPerMatch = rows.find((row) => row.id === 'per90-minutesPerMatch')!
    expect(minutesPerMatch.leader).toBeNull()
    expect(minutesPerMatch.higherIsBetter).toBeNull()
    expect(minutesPerMatch.a).toBe(Math.round((statsA.minutes / statsA.matches) * 10) / 10)

    const yellow = rows.find((row) => row.id === 'total-yellow')!
    expect(yellow.higherIsBetter).toBe(false)
    if (statsA.yellow !== statsB.yellow) {
      expect(yellow.leader).toBe(statsA.yellow < statsB.yellow ? 'a' : 'b')
    }

    for (const row of rows) {
      expect(row.aShare).toBeGreaterThanOrEqual(0)
      expect(row.aShare).toBeLessThanOrEqual(1)
      expect(row.bShare).toBeGreaterThanOrEqual(0)
      expect(row.bShare).toBeLessThanOrEqual(1)
    }
    const summary = comparisonSummary(rows)
    expect(summary.decided).toBe(summary.a + summary.b)
    expect(summary.ties).toBeLessThanOrEqual(rows.length - summary.decided)
  })

  it('devolve linhas vazias e sem líder para jogador sem estatística na temporada', () => {
    const withStats = allPlayers().find(({ player }) => statsOfPlayer(player.id, season) !== null)!
    const withoutStats = allPlayers().find(({ player }) => statsOfPlayer(player.id, season) === null)!
    const rows = buildComparison(withStats.player.id, withoutStats.player.id, season)
    expect(rows.every((row) => row.b === null || row.b === 0)).toBe(true)
    expect(rows.every((row) => row.leader === null)).toBe(true)
    expect(comparisonSummary(rows).decided).toBe(0)
  })

  it('escolhe como padrão os dois maiores goleadores da temporada', () => {
    const pair = defaultComparisonPair(season)!
    const stats = statsForSeason(season)!
    const topGoals = Math.max(...allPlayers().map(({ player }) => stats[player.id]?.goals ?? -1))
    const goalsA = stats[pair[0]]!.goals
    const goalsB = stats[pair[1]]!.goals
    expect(Math.min(goalsA, goalsB)).toBe(topGoals)
  })

  it('formata métricas em pt-BR e trata nulo', () => {
    expect(formatMetric(null, 'int')).toBe('—')
    expect(formatMetric(1234, 'int')).toBe(new Intl.NumberFormat('pt-BR').format(1234))
    expect(formatMetric(0.5, 'dec2')).toBe('0,50')
    expect(per90(10, 0)).toBeNull()
    expect(per90(10, 450)).toBeCloseTo(2, 5)
  })
})

describe('squadAnalytics — mapas e chutes', () => {
  it('decodifica grade e chutes do jogador com mapa', () => {
    const ref = allPlayers().find(({ player }) => mapOfPlayer(player.id, season) !== null)!
    const map = decodePlayerMap(mapOfPlayer(ref.player.id, season))!
    expect(map.cells.length).toBe(HEAT_COLS * HEAT_ROWS)
    expect(map.cells.reduce((sum, value) => sum + value, 0)).toBe(map.heatPoints)
    expect(map.maxCell).toBe(Math.max(...map.cells))
    expect(map.dominant?.count).toBe(map.maxCell)
    expect(map.shots.length).toBe(map.shotSummary.total)
    expect(map.shotSummary.goals).toBeLessThanOrEqual(map.shotSummary.total)
    expect(map.shotSummary.onTarget).toBeGreaterThanOrEqual(map.shotSummary.goals)
    expect(map.shotSummary.blocked).toBeLessThanOrEqual(map.shotSummary.total)
    expect(map.shotSummary.outsideBox).toBeLessThanOrEqual(map.shotSummary.total)
  })

  it('filtra chutes por dentro/fora da área sem perder a contagem original', () => {
    const ref = allPlayers().find(({ player }) => {
      const decoded = decodePlayerMap(mapOfPlayer(player.id, season))
      return decoded !== null && decoded.shots.length > 0
    })!
    const map = decodePlayerMap(mapOfPlayer(ref.player.id, season))!
    const inside = filterShots(map.shots, 'inside')
    const outside = filterShots(map.shots, 'outside')
    expect(inside.length + outside.length).toBe(map.shots.length)
    expect(inside.every((shot) => shot.insideBox)).toBe(true)
    expect(outside.every((shot) => !shot.insideBox)).toBe(true)
    expect(filterShots(map.shots, 'all').length).toBe(map.shots.length)
  })

  it('faz roundtrip de grade e chutes sintéticos', () => {
    const grid = [0, 1, 2, 35, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    const encoded = grid.map((count) => count.toString(36)).join('.')
    expect(decodeGridCells(encoded)).toEqual(grid)
    const packed = '83,26,73,0;95,50,300,7;100,44,0,12'
    const shots = decodeShots(packed)
    expect(shots.length).toBe(3)
    expect(shots[0]).toMatchObject({ x: 83, y: 26, xG: 0.073, outcome: 'miss', insideBox: false, header: false })
    expect(shots[1]).toMatchObject({ x: 95, y: 50, xG: 0.3, outcome: 'goal', insideBox: true, header: false })
    expect(shots[2]).toMatchObject({ x: 100, y: 44, xG: 0, outcome: 'miss', insideBox: true, header: true })
    expect(summarizeShots(shots)).toMatchObject({ total: 3, goals: 1, onTarget: 1, blocked: 0, outsideBox: 1, headers: 1 })
    expect(decodeShots('')).toEqual([])
  })

  it('descreve a zona dominante e nacionalidade a partir do código do país', () => {
    expect(zoneDescription({ col: 9, row: 0, count: 10 })).toMatch(/95% do comprimento/)
    expect(zoneDescription({ col: 4, row: 2, count: 10 })).toMatch(/faixa central/)
    expect(zoneDescription(null)).toBeNull()
    expect(nationalityLabel('BRA')).toMatch(/Brasil|BRA/)
    expect(nationalityLabel(null)).toBeNull()
  })
})
