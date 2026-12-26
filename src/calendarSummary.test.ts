import { describe, expect, it } from 'vitest'
import { buildCalendarSummary, type CalendarFixtureLike } from './calendarSummary'
import { fixtures2027 } from './seasons'

// data-fixa: grade sintética mínima montada para este teste
const fixtures: CalendarFixtureLike[] = [
  { round: 2, dates: ['2027-02-10', '2027-02-11'] },
  { round: 1, dates: ['2027-01-27', '2027-01-28'] },
  { round: 1, dates: ['2027-01-27', '2027-01-29'] },
  { round: 2, dates: ['2027-02-10', '2027-02-12'] },
]

describe('buildCalendarSummary', () => {
  it('deriva totais, próxima janela e distribuição por mês da fixture sintética', () => {
    const summary = buildCalendarSummary(fixtures)

    expect(summary.totalMatches).toBe(fixtures.length) // data-fixa: 4 jogos da fixture
    expect(summary.roundCount).toBe(2) // data-fixa: rodadas 1 e 2 da fixture
    expect(summary.matchesPerRound).toBe(2) // data-fixa: 2 jogos por rodada da fixture
    expect(summary.nextWindow).toEqual({ round: 1, start: '2027-01-27', end: '2027-01-29' })
    expect(summary.byMonth).toEqual([
      { month: '2027-01', label: 'jan', count: 2 },
      { month: '2027-02', label: 'fev', count: 2 },
    ])
    expect(summary.byMonth.reduce((sum, month) => sum + month.count, 0)).toBe(summary.totalMatches)
  })

  it('lista vazia retorna zeros e janela nula', () => {
    expect(buildCalendarSummary([])).toEqual({
      totalMatches: 0,
      roundCount: 0,
      matchesPerRound: 0,
      nextWindow: null,
      byMonth: [],
    })
  })

  it('invariantes do pacote 2027: soma por mês é o total e a janela é a menor data de início', () => {
    const summary = buildCalendarSummary()

    expect(summary.totalMatches).toBe(fixtures2027.length)
    expect(summary.byMonth.reduce((sum, month) => sum + month.count, 0)).toBe(summary.totalMatches)
    expect(summary.roundCount).toBe(new Set(fixtures2027.map((fixture) => fixture.round)).size)
    expect(summary.matchesPerRound * summary.roundCount).toBe(summary.totalMatches)

    const earliest = [...fixtures2027.map((fixture) => fixture.dates[0]!)].sort()[0]!
    expect(summary.nextWindow!.start).toBe(earliest)
    const earliestRound = Math.min(...fixtures2027.filter((fixture) => fixture.dates[0] === earliest).map((fixture) => fixture.round))
    expect(summary.nextWindow!.round).toBe(earliestRound)
    expect(summary.nextWindow!.end >= summary.nextWindow!.start).toBe(true)
  })
})
