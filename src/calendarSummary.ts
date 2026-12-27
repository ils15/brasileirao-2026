import { fixtures2027 } from './serieA2027'

export interface CalendarFixtureLike {
  round: number
  dates: readonly string[]
}

export interface CalendarMonthCount {
  month: string
  label: string
  count: number
}

export interface CalendarNextWindow {
  round: number
  start: string
  end: string
}

export interface CalendarSummary {
  totalMatches: number
  roundCount: number
  matchesPerRound: number
  nextWindow: CalendarNextWindow | null
  byMonth: CalendarMonthCount[]
}

const MONTH_LABELS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'] as const

/**
 * Janela de datas das fixtures em pt-BR (ex.: "27 de jan. de 2027 – 28 de jan.
 * de 2027"); uma data só não vira intervalo.
 */
export function formatCalendarWindow(dates: readonly string[]): string {
  if (dates.length === 0) return 'Data pendente'
  const format = (iso: string): string => {
    const [year, month, day] = iso.split('-').map(Number)
    if (!year || !month || !day) return iso
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'UTC',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(Date.UTC(year, month - 1, day)))
  }
  const first = dates[0]
  const last = dates[dates.length - 1]
  if (!first || !last || dates.length === 1) return first ? format(first) : 'Data pendente'
  return `${format(first)} – ${format(last)}`
}

/**
 * Resumo leve do calendário 2027, derivado das fixtures: total, rodadas,
 * jogos por rodada (valor uniforme; em grade irregular, a média inteira),
 * próxima janela (menor `dates[0]`, com fim na maior data das fixtures que
 * a compartilham) e jogos por mês do início. Puro, com parâmetro opcional.
 */
export function buildCalendarSummary(
  fixtures: readonly CalendarFixtureLike[] = fixtures2027,
): CalendarSummary {
  const countsByRound = new Map<number, number>()
  const countsByMonth = new Map<string, number>()
  let nextStart: string | null = null
  let nextEnd: string | null = null
  let nextRound: number | null = null

  for (const fixture of fixtures) {
    countsByRound.set(fixture.round, (countsByRound.get(fixture.round) ?? 0) + 1)

    const dated = fixture.dates.filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    if (dated.length === 0) continue
    const start = dated[0]!
    const month = start.slice(0, 7)
    countsByMonth.set(month, (countsByMonth.get(month) ?? 0) + 1)

    const end = dated[dated.length - 1]!
    if (nextStart === null || start < nextStart) {
      nextStart = start
      nextEnd = end
      nextRound = fixture.round
    } else if (start === nextStart) {
      if (end > (nextEnd ?? '')) nextEnd = end
      if (fixture.round < (nextRound ?? Number.POSITIVE_INFINITY)) nextRound = fixture.round
    }
  }

  const roundCount = countsByRound.size
  const totalMatches = fixtures.length
  const roundSizes = [...countsByRound.values()]
  const uniformPerRound = roundSizes.length > 0 && roundSizes.every((size) => size === roundSizes[0])
  const matchesPerRound = roundCount === 0
    ? 0
    : uniformPerRound
      ? roundSizes[0]!
      : Math.round(totalMatches / roundCount)

  const byMonth: CalendarMonthCount[] = [...countsByMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, count]) => ({
      month,
      label: MONTH_LABELS[Number(month.slice(5, 7)) - 1] ?? month.slice(5, 7),
      count,
    }))

  return {
    totalMatches,
    roundCount,
    matchesPerRound,
    nextWindow: nextStart !== null && nextEnd !== null && nextRound !== null
      ? { round: nextRound, start: nextStart, end: nextEnd }
      : null,
    byMonth,
  }
}
