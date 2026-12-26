import { describe, expect, it } from 'vitest'
import type { CbfOfficialFixture } from './cbfOfficialSchedule'
import type { CurrentSeasonMatch } from './currentSeasonResults'
import { buildLeaderForm } from './leaderForm'
import { currentClubs } from './projectionData'

const match = (home: string, away: string, homeGoals: number, awayGoals: number): CurrentSeasonMatch => ({
  home,
  away,
  homeGoals,
  awayGoals,
  kickoff: '2026-01-01T00:00',
  source: 'football-data',
  sourceRef: `${home}-${away}`,
})

// data-fixa: fixture sintética de 7 rodadas montada para este teste
const schedule: CbfOfficialFixture[] = [
  ['r1', 1, 'clube-a', 'clube-b'],
  ['r2', 2, 'clube-c', 'clube-a'],
  ['r3', 3, 'clube-a', 'clube-d'],
  ['r4', 4, 'clube-e', 'clube-a'],
  ['r5', 5, 'clube-a', 'clube-f'],
  ['r6', 6, 'clube-g', 'clube-a'],
  ['r7', 7, 'clube-a', 'clube-h'],
  ['x1', 1, 'clube-b', 'clube-c'],
]

const matches: CurrentSeasonMatch[] = [
  match('clube-a', 'clube-b', 2, 0),
  match('clube-c', 'clube-a', 1, 1),
  match('clube-a', 'clube-d', 0, 1),
  match('clube-e', 'clube-a', 0, 3),
  match('clube-a', 'clube-f', 2, 2),
  match('clube-g', 'clube-a', 1, 0),
  match('clube-a', 'clube-h', 1, 0),
  match('clube-b', 'clube-c', 0, 0),
]

describe('buildLeaderForm', () => {
  it('deriva últimos 5 e acumulado por rodada da fixture sintética', () => {
    const form = buildLeaderForm('clube-a', matches, schedule)

    expect(form.recent).toHaveLength(5) // data-fixa: recorte de 5 fixado pela especificação
    expect(form.recent.map((entry) => entry.round)).toEqual([3, 4, 5, 6, 7]) // data-fixa: 7 rodadas da fixture
    expect(form.recent[0]).toEqual({
      round: 3,
      opponentId: 'clube-d',
      venue: 'home',
      homeGoals: 0,
      awayGoals: 1,
      result: 'D',
      points: 0,
    })
    expect(form.recent[1]).toMatchObject({ opponentId: 'clube-e', venue: 'away', result: 'V', points: 3 })
    expect(form.recent[2]).toMatchObject({ opponentId: 'clube-f', venue: 'home', result: 'E', points: 1 })
    expect(form.byRound).toEqual([
      { round: 1, points: 3, cumulative: 3 },
      { round: 2, points: 1, cumulative: 4 },
      { round: 3, points: 0, cumulative: 4 },
      { round: 4, points: 3, cumulative: 7 },
      { round: 5, points: 1, cumulative: 8 },
      { round: 6, points: 0, cumulative: 8 },
      { round: 7, points: 3, cumulative: 11 }, // data-fixa: soma conferida à mão da fixture
    ])
  })

  it('clube sem jogos no corte retorna arrays vazios', () => {
    expect(buildLeaderForm('clube-z', matches, schedule)).toEqual({ recent: [], byRound: [] })
    expect(buildLeaderForm('clube-a', [], schedule)).toEqual({ recent: [], byRound: [] })
  })

  it('invariante do pacote: acumulado final do líder é o total dele e recent cabe em 5', () => {
    const leader = currentClubs[0]!
    const form = buildLeaderForm(leader.id)

    expect(form.recent.length).toBeLessThanOrEqual(5)
    expect(form.byRound.length).toBeGreaterThan(0)
    expect(form.byRound[form.byRound.length - 1]!.cumulative).toBe(leader.points)
  })
})
