import { describe, expect, it } from 'vitest'
import { currentSeasonResults } from './currentSeasonResults'
import { cbfOfficialSchedule } from './cbfOfficialSchedule'

type FixtureRow = { ref: string, round: number, home: string, away: string, dates: string[] }
type SeasonHistoryEntry = { year: number, matches: unknown[] }
type SeasonsModule = {
  history2027: SeasonHistoryEntry[]
  legacy2026: typeof currentSeasonResults
  fixtures2027: FixtureRow[]
  validateSchedule: (rows: FixtureRow[]) => void
}

const seasonsModules = import.meta.glob('./seasons.ts', { eager: true }) as Record<string, SeasonsModule>
const seasons = seasonsModules['./seasons.ts']
const requireSeasons = (): SeasonsModule => {
  if (!seasons) throw new Error('src/seasons.ts ainda não existe')
  return seasons
}

const cloneFixtures = (rows: FixtureRow[]): FixtureRow[] => rows.map(row => ({ ...row, dates: [...row.dates] }))

describe('seasons.ts', () => {
  it('expõe o módulo de virada de temporada', () => {
    expect(seasons).toBeDefined()
    const api = requireSeasons()
    const archivedByPair = new Map<string, (typeof api.legacy2026)[number]>()
    for (const match of api.legacy2026) {
      archivedByPair.set(`${match.home}|${match.away}`, match)
    }

    expect(archivedByPair.size).toBe(currentSeasonResults.length)
    for (const original of currentSeasonResults) {
      expect(archivedByPair.get(`${original.home}|${original.away}`)).toMatchObject(original)
    }

    expect(api.fixtures2027[0]).toMatchObject({
      ref: '001',
      home: 'fluminense',
      away: 'mirassol',
      dates: ['2027-01-27', '2027-01-28'],
    })

    expect(api.fixtures2027[329]).toMatchObject({
      ref: '330',
      round: 33,
      home: 'vila-nova',
      away: 'novorizontino',
    })
    expect(requireSeasons().legacy2026).toHaveLength(cbfOfficialSchedule.length)
  })

  it('history2027 cobre o histórico até 2026 uma única vez e sem 2027', () => {
    const history = requireSeasons().history2027
    expect(Array.isArray(history)).toBe(true)
    expect(history.length).toBeGreaterThan(0)
    const years = history.map(entry => entry.year)
    expect(new Set(years).size).toBe(years.length)
    expect(years.filter(year => year === 2026)).toHaveLength(1)
    expect(years.every(year => year <= 2026)).toBe(true)
    expect(years).not.toContain(2027)
    for (const entry of history) {
      expect(Array.isArray(entry.matches)).toBe(true)
    }
  })

  it('validateSchedule aceita fixtures2027 intactas', () => {
    const api = requireSeasons()
    expect(() => api.validateSchedule(api.fixtures2027)).not.toThrow()
  })

  it('validateSchedule rejeita duplicata, data inválida e rodada trocada sem mutar originais', () => {
    const api = requireSeasons()
    const fixtures = api.fixtures2027
    const snapshot = cloneFixtures(fixtures)

    const duplicated = cloneFixtures(fixtures)
    const first = duplicated[0]!
    duplicated.push({ ...first, dates: [...first.dates] })
    expect(() => api.validateSchedule(duplicated)).toThrow()

    const invalidDate = cloneFixtures(fixtures)
    invalidDate[0]!.dates = ['27/01/2027']
    expect(() => api.validateSchedule(invalidDate)).toThrow()

    const dateWithTime = cloneFixtures(fixtures)
    dateWithTime[0]!.dates = ['2027-01-27T00:00:00']
    expect(() => api.validateSchedule(dateWithTime)).toThrow()

    const swappedRound = cloneFixtures(fixtures)
    const firstRow = swappedRound[0]!
    const secondIndex = swappedRound.findIndex((row, index) => index > 0 && row.round !== firstRow.round)
    expect(secondIndex).toBeGreaterThan(-1)
    const secondRow = swappedRound[secondIndex]!
    const tempRound = firstRow.round
    firstRow.round = secondRow.round
    secondRow.round = tempRound
    expect(() => api.validateSchedule(swappedRound)).toThrow()

    expect(fixtures).toEqual(snapshot)
  })
})
