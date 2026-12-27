import { clubs2027, fixtures2027, meta2027, source2027, validateSchedule } from './serieA2027'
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
export { clubs2027, fixtures2027, meta2027, source2027, validateSchedule }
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
