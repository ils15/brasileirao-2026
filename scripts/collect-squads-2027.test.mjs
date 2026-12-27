import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { collectSquads2027 } from './collect-squads-2027.mjs'
import { FOTMOB_TEAMS_2027, PLAYER_STAT_KEYS, sha256Hex } from './lib/fotmob2027.mjs'

const roots = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const CLUB_IDS = Object.keys(FOTMOB_TEAMS_2027)
const GROUPS = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'ATT', 'ATT']

function statFileText(statKey, rows) {
  return JSON.stringify({
    LeagueName: 'Série A teste',
    TopLists: [{
      StatName: statKey,
      StatList: rows.map((row) => ({
        ParticipantName: row.name,
        ParticiantId: row.id,
        TeamId: row.teamId,
        TeamName: 'Clube Teste',
        StatValue: row.value,
        MinutesPlayed: row.minutes ?? 900,
        MatchesPlayed: row.matches ?? 10,
        Rank: 1,
      })),
    }],
  })
}

function makeRoot({ seasons = ['2026'] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'br27-squads-'))
  roots.push(root)
  mkdirSync(join(root, 'data'), { recursive: true })
  const snapshotDir = join(root, 'data/source-snapshots/fotmob')
  mkdirSync(snapshotDir, { recursive: true })
  writeFileSync(join(root, 'data/serie-a-2027.json'), JSON.stringify({
    year: 2027,
    clubs: Object.fromEntries(CLUB_IDS.map((clubId) => [clubId, clubId.toUpperCase()])),
  }))

  const leagueSeasonsBySeason = {
    2026: [
      { league: 'A', season: '2026', seasonId: '9001', name: 'Série A 2026' },
      { league: 'B', season: '2026', seasonId: '9002', name: 'Série B 2026' },
    ],
    2027: [{ league: 'A', season: '2027', seasonId: '9007', name: 'Série A 2027' }],
  }

  CLUB_IDS.forEach((clubId, clubIndex) => {
    const team = FOTMOB_TEAMS_2027[clubId]
    const players = GROUPS.map((group, index) => ({
      id: 1000 + clubIndex * 100 + index,
      name: `${clubId} Jogador ${index + 1}`,
      shirt: index + 1,
      group,
      positionCodes: group,
      age: 24 + (index % 5),
      birthDate: '2002-01-01',
      nationality: 'BRA',
      heightCm: 175 + index,
    }))
    const snapshot = {
      clubId,
      clubName: clubId.toUpperCase(),
      teamId: team.teamId,
      teamName: team.name,
      sourceUrl: `https://www.fotmob.com/en-GB/teams/${team.teamId}/${team.slug}`,
      fetchedAt: '2026-12-27T00:00:00Z',
      htmlSha256: sha256Hex(clubId),
      leagueSeasons: seasons.flatMap((season) => leagueSeasonsBySeason[season] ?? []),
      players,
    }
    writeFileSync(join(snapshotDir, `team-${clubId}.json`), `${JSON.stringify(snapshot, null, 1)}\n`)
  })

  const statRows = (season) => {
    const goals = season === '2027' ? 7 : 5
    return {
      mins_played: statFileText('mins_played', [{ id: 1000, name: 'Clube0 Jogador 1', teamId: FOTMOB_TEAMS_2027[CLUB_IDS[0]].teamId, value: 900 }]),
      goals: statFileText('goals', [{ id: 1000, name: 'Clube0 Jogador 1', teamId: FOTMOB_TEAMS_2027[CLUB_IDS[0]].teamId, value: goals }]),
      goal_assist: statFileText('goal_assist', [{ id: 1000, name: 'Clube0 Jogador 1', teamId: FOTMOB_TEAMS_2027[CLUB_IDS[0]].teamId, value: 3 }]),
      yellow_card: statFileText('yellow_card', [{ id: 1000, name: 'Clube0 Jogador 1', teamId: FOTMOB_TEAMS_2027[CLUB_IDS[0]].teamId, value: 2 }]),
      red_card: statFileText('red_card', []),
      expected_goals: statFileText('expected_goals', [{ id: 1000, name: 'Clube0 Jogador 1', teamId: FOTMOB_TEAMS_2027[CLUB_IDS[0]].teamId, value: 4.25 }]),
      expected_assists: statFileText('expected_assists', [{ id: 1000, name: 'Clube0 Jogador 1', teamId: FOTMOB_TEAMS_2027[CLUB_IDS[0]].teamId, value: 1.5 }]),
    }
  }

  const filesBySeason = Object.fromEntries(seasons.map((season) => [season, statRows(season)]))
  for (const season of seasons) {
    const leagues = season === '2026' ? [['serie-a', '9001'], ['serie-b', '9002']] : [['serie-a', '9007']]
    for (const [leagueKey, seasonId] of leagues) {
      void seasonId
      for (const statKey of PLAYER_STAT_KEYS) {
        const text = filesBySeason[season][statKey]
        writeFileSync(join(snapshotDir, `stats-${leagueKey}-${season}-${statKey}.json`), `${text}\n`)
      }
    }
    writeFileSync(join(snapshotDir, `player-maps-${season}.json`), `${JSON.stringify({
      version: 1,
      season,
      collectedAt: '2026-12-27T00:00:00Z',
      grid: { cols: 10, rows: 6 },
      players: {},
    })}\n`)
  }
  writeFileSync(join(snapshotDir, 'manifest.json'), `${JSON.stringify({
    version: 1,
    seasons,
    collectedAt: '2026-12-27T00:00:00Z',
    files: {},
  }, null, 1)}\n`)
  return root
}

describe('collect-squads-2027 — modo offline', () => {
  it('regenera os módulos das duas temporadas e é estável na segunda execução', async () => {
    const root = makeRoot({ seasons: ['2026', '2027'] })
    const first = await collectSquads2027({ root, offline: true, seasons: ['2026', '2027'] })
    expect(first.seasons).toEqual(['2026', '2027'])
    expect(first.network.requests).toBe(0)
    expect(first.squads).toBe(20)
    expect(first.players).toBe(220)
    expect(first.statsFiles).toBe(21)
    expect(first.modules).toEqual({ squads: 'written', maps: 'written' })
    expect(first.coverage['2026'].withStats).toBe(1)
    expect(first.coverage['2027'].withStats).toBe(1)

    const squadsModule = readFileSync(join(root, 'src/squads2027.ts'), 'utf8')
    const mapsModule = readFileSync(join(root, 'src/playerMaps2027.ts'), 'utf8')
    expect(squadsModule).toContain('export type PlayerStatsSeason = "2026" | "2027"')
    expect(squadsModule).toContain('export const squads2027: readonly ClubSquad2027[] = [')
    expect(squadsModule).toContain('clubId: "flamengo"')
    expect(squadsModule).toContain('"2027": { playersWithStats: 1 },')
    expect(squadsModule).toMatch(/1000: \{ league: "A", matches: 10, minutes: 900, goals: 5/)
    expect(mapsModule).toContain('export type PlayerMapSeason = "2026" | "2027"')
    expect(squadsModule).toMatch(/sha256: \{\n    teams: "[0-9a-f]{64}",\n    stats: "[0-9a-f]{64}",\n    maps: "[0-9a-f]{64}",/)

    const second = await collectSquads2027({ root, offline: true, seasons: ['2026', '2027'] })
    expect(second.modules).toEqual({ squads: 'unchanged', maps: 'unchanged' })
    expect(readFileSync(join(root, 'src/squads2027.ts'), 'utf8')).toBe(squadsModule)
    expect(readFileSync(join(root, 'src/playerMaps2027.ts'), 'utf8')).toBe(mapsModule)
  })

  it('gera o mesmo módulo em raízes diferentes (determinismo byte a byte)', async () => {
    const rootA = makeRoot()
    const rootB = makeRoot()
    const summaryA = await collectSquads2027({ root: rootA, offline: true, seasons: ['2026'] })
    const summaryB = await collectSquads2027({ root: rootB, offline: true, seasons: ['2026'] })
    expect(summaryA.coverage).toEqual(summaryB.coverage)
    expect(readFileSync(join(rootA, 'src/squads2027.ts'), 'utf8')).toBe(readFileSync(join(rootB, 'src/squads2027.ts'), 'utf8'))
    expect(readFileSync(join(rootA, 'src/playerMaps2027.ts'), 'utf8')).toBe(readFileSync(join(rootB, 'src/playerMaps2027.ts'), 'utf8'))
    expect(summaryA.seasons).toEqual(['2026'])
  })

  it('em --dry-run não escreve módulos', async () => {
    const root = makeRoot()
    const summary = await collectSquads2027({ root, offline: true, dryRun: true, seasons: ['2026'] })
    expect(summary.modules).toEqual({ squads: 'skipped', maps: 'skipped' })
    expect(existsSync(join(root, 'src/squads2027.ts'))).toBe(false)
    expect(existsSync(join(root, 'src/playerMaps2027.ts'))).toBe(false)
  })

  it('falha alto quando falta um snapshot local', async () => {
    const root = makeRoot()
    rmSync(join(root, 'data/source-snapshots/fotmob/team-flamengo.json'))
    await expect(collectSquads2027({ root, offline: true })).rejects.toThrow(/snapshot local ausente.*team-flamengo\.json/)
  })
})
