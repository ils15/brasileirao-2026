import data from '../data/serie-a-2027.json'
import legacy from '../data/legacy-2026.json'
import type { CurrentSeasonMatch } from './currentSeasonResults'

const currentSeasonResults: CurrentSeasonMatch[] = legacy.matches
  .filter((match) => match.kickoff.startsWith('2026-'))
  .sort(
    (a, b) =>
      a.kickoff.localeCompare(b.kickoff) ||
      String(a.ref).localeCompare(String(b.ref)),
  )
  .map((match) => {
    const { source } = match
    if (source !== 'football-data' && source !== 'espn') {
      throw new Error(`Fonte desconhecida: ${source}`)
    }

    return {
      home: match.home,
      away: match.away,
      kickoff: match.kickoff,
      sourceRef: match.sourceRef,
      homeGoals: match.homeGoals,
      awayGoals: match.awayGoals,
      source,
    }
  })
import { cbfOfficialSchedule } from './cbfOfficialSchedule'
import { historicalSeasons, type HistoricalSeason } from './historicalSeasons'
import { filterAtOrBeforeAnalyticalCutoff } from './sourceMetadata'
export const clubs2027: Record<string, string> = data.clubs
export const fixtures2027 = data.fixtures
export const source2027 = data.url
const isoDate = /^\d{4}-\d{2}-\d{2}$/
export function validateSchedule(rows: typeof fixtures2027): void {
  if (rows.length !== 380) throw new Error('schedule: 380 fixtures expected')
  const valid = new Set(Object.keys(clubs2027))
  if (valid.size !== 20) throw new Error('schedule: 20 clubs expected')
  const pairs = new Map<string, { round: number, home: string, away: string }>(), clubsByRound = new Map<number, Set<string>>(), datesByRound = new Map<number, string[]>()
  rows.forEach((f, i) => {
    if (f.ref !== String(i + 1).padStart(3, '0')) throw new Error(`schedule: ref ${f.ref} out of order`)
    if (f.round !== Math.floor(i / 10) + 1) throw new Error(`schedule: round mismatch ${f.ref}`)
    if (!valid.has(f.home) || !valid.has(f.away) || f.home === f.away) throw new Error(`schedule: invalid clubs ${f.ref}`)
    const key = `${f.home}>${f.away}`
    if (pairs.has(key)) throw new Error(`schedule: duplicate pair ${key}`)
    pairs.set(key, { round: f.round, home: f.home, away: f.away })
    const rc = clubsByRound.get(f.round) ?? new Set<string>()
    rc.add(f.home).add(f.away)
    clubsByRound.set(f.round, rc)
    if (!f.dates.length) throw new Error(`schedule: missing dates ${f.ref}`)
    f.dates.forEach((d, j) => {
      const t = Date.parse(`${d}T00:00:00Z`)
      if (!isoDate.test(d) || d.slice(0, 4) !== '2027' || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== d) throw new Error(`schedule: invalid date ${d}`)
      if (j > 0 && d <= f.dates[j - 1]!) throw new Error(`schedule: dates not increasing ${f.ref}`)
    })
    const prev = datesByRound.get(f.round)
    if (prev === undefined) datesByRound.set(f.round, f.dates)
    else if (prev.join(',') !== f.dates.join(',')) throw new Error(`schedule: round dates differ ${f.round}`)
  })
  for (let r = 1; r <= 38; r++) {
    const dates = datesByRound.get(r), next = datesByRound.get(r + 1)
    if ((clubsByRound.get(r)?.size ?? 0) !== 20) throw new Error(`schedule: round ${r} clubs != 20`)
    if (r < 38 && (!dates || !next || dates[dates.length - 1]! >= next[0]!)) throw new Error(`schedule: round dates not increasing ${r}`)
  }
  for (const [key, { round, home, away }] of pairs) if (round <= 19) {
    const rev = pairs.get(`${away}>${home}`)
    if (!rev || rev.round !== round + 19) throw new Error(`schedule: missing return ${key}`)
  }
}
validateSchedule(fixtures2027)
export const legacy2026 = (() => {
  const rows = filterAtOrBeforeAnalyticalCutoff(currentSeasonResults)
  const official = new Set(cbfOfficialSchedule.map(([, , home, away]) => `${home}>${away}`))
  const keys = rows.map(r => `${r.home}>${r.away}`)
  const unique = new Set(keys)
  if (rows.length !== 380 || official.size !== 380 || unique.size !== 380) throw new Error('legacy2026: incomplete or duplicate schedule')
  if ([...unique].some(k => !official.has(k)) || [...official].some(k => !unique.has(k))) throw new Error('legacy2026: schedule mismatch')
  return rows
})()
export const history2027: HistoricalSeason[] = (() => {
  if (historicalSeasons.some(s => s.year === 2026)) throw new Error('history2027: 2026 duplicate')
  const teamIds = [...new Set(legacy2026.flatMap(r => [r.home, r.away]))].sort()
  const index = new Map(teamIds.map((id, i) => [id, i]))
  const matches = legacy2026.map((r, i) => [index.get(r.home)!, index.get(r.away)!, r.homeGoals, r.awayGoals, r.kickoff, i + 1] as [number, number, number, number, string, number])
  const season2026: HistoricalSeason = { year: 2026, teamIds, matches, validation: { matches: matches.length, clubs: teamIds.length, standingsVerified: false } }
  return [...historicalSeasons, season2026]
})()
