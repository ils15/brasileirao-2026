import { describe, expect, it } from 'vitest'
import { fixtureDateRange, resolveActiveSeason, resultDateRange } from './seasonCalendar.mjs'

const SEASONS = [
  { year: 2026, start: '2026-01-28', end: '2026-12-03' },
  { year: 2027, start: '2027-01-27', end: '2027-12-01' },
]

describe('seasonCalendar', () => {
  it('deriva a janela das fixtures (lista de datas) e dos resultados (kickoff)', () => {
    expect(fixtureDateRange([
      { dates: ['2027-01-28', '2027-01-27'] },
      { dates: ['2027-12-01'] },
    ])).toEqual({ start: '2027-01-27', end: '2027-12-01' })
    expect(resultDateRange([
      { kickoff: '2026-11-29T19:00:00Z' },
      { kickoff: '2026-01-28T22:00' },
    ])).toEqual({ start: '2026-01-28', end: '2026-11-29' })
  })

  it('resolve pré-temporada 2027 entre o fim de 2026 e a rodada 1', () => {
    expect(resolveActiveSeason({ today: '2026-12-27', seasons: SEASONS })).toMatchObject({ year: 2027, phase: 'pre-season' })
    expect(resolveActiveSeason({ today: '2027-01-26', seasons: SEASONS })).toMatchObject({ year: 2027, phase: 'pre-season' })
  })

  it('resolve temporada em andamento e temporada encerrada', () => {
    expect(resolveActiveSeason({ today: '2026-12-03', seasons: SEASONS })).toMatchObject({ year: 2026, phase: 'in-season' })
    expect(resolveActiveSeason({ today: '2027-01-27', seasons: SEASONS })).toMatchObject({ year: 2027, phase: 'in-season' })
    expect(resolveActiveSeason({ today: '2027-12-02', seasons: SEASONS })).toMatchObject({ year: 2027, phase: 'complete' })
  })

  it('rejeita datas inválidas, janela invertida e sobreposição', () => {
    expect(() => resolveActiveSeason({ today: '2026-02-30', seasons: SEASONS })).toThrow(/inexistente/)
    expect(() => resolveActiveSeason({ today: '2026-12-27', seasons: [] })).toThrow(/ao menos uma/)
    expect(() => resolveActiveSeason({ today: '2026-12-27', seasons: [{ year: 2027, start: '2027-12-01', end: '2027-01-27' }] })).toThrow(/invertida/)
    expect(() => resolveActiveSeason({
      today: '2026-12-27',
      seasons: [
        { year: 2026, start: '2026-01-28', end: '2026-12-10' },
        { year: 2027, start: '2026-12-01', end: '2027-12-01' },
      ],
    })).toThrow(/sobrepostas/)
  })
})
