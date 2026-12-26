import { cbfOfficialSchedule, type CbfOfficialFixture } from './cbfOfficialSchedule'
import { currentSeasonResults, type CurrentSeasonMatch } from './currentSeasonResults'
import { filterAtOrBeforeAnalyticalCutoff } from './sourceMetadata'

export type LeaderMatchResult = 'V' | 'E' | 'D'

export interface LeaderRecentMatch {
  round: number
  opponentId: string
  venue: 'home' | 'away'
  homeGoals: number
  awayGoals: number
  result: LeaderMatchResult
  points: 0 | 1 | 3
}

export interface LeaderRoundPoints {
  round: number
  points: number
  cumulative: number
}

export interface LeaderForm {
  recent: LeaderRecentMatch[]
  byRound: LeaderRoundPoints[]
}

interface ResolvedMatch extends LeaderRecentMatch {
  ref: string
}

/**
 * Forma recente do clube do líder: últimos 5 jogos (ordem crescente de
 * rodada) e pontos por rodada com acumulado. Puro — recebe resultados e
 * tabela por parâmetros opcionais para teste com fixture sintética.
 * Jogos sem correspondente na tabela oficial não têm rodada e são ignorados.
 */
export function buildLeaderForm(
  clubId: string,
  matches: readonly CurrentSeasonMatch[] = filterAtOrBeforeAnalyticalCutoff(currentSeasonResults),
  schedule: readonly CbfOfficialFixture[] = cbfOfficialSchedule,
): LeaderForm {
  const roundByPair = new Map<string, { ref: string; round: number }>()
  for (const [ref, round, home, away] of schedule) {
    roundByPair.set(`${home}>${away}`, { ref, round })
  }

  const resolved: ResolvedMatch[] = []
  for (const match of matches) {
    if (match.home !== clubId && match.away !== clubId) continue
    const scheduled = roundByPair.get(`${match.home}>${match.away}`)
    if (!scheduled) continue
    const venue = match.home === clubId ? 'home' : 'away'
    const ownGoals = venue === 'home' ? match.homeGoals : match.awayGoals
    const opponentGoals = venue === 'home' ? match.awayGoals : match.homeGoals
    const result: LeaderMatchResult = ownGoals > opponentGoals ? 'V' : ownGoals === opponentGoals ? 'E' : 'D'
    resolved.push({
      ref: scheduled.ref,
      round: scheduled.round,
      opponentId: venue === 'home' ? match.away : match.home,
      venue,
      homeGoals: match.homeGoals,
      awayGoals: match.awayGoals,
      result,
      points: result === 'V' ? 3 : result === 'E' ? 1 : 0,
    })
  }

  resolved.sort((a, b) => a.round - b.round || a.ref.localeCompare(b.ref))

  const pointsByRound = new Map<number, number>()
  for (const match of resolved) {
    pointsByRound.set(match.round, (pointsByRound.get(match.round) ?? 0) + match.points)
  }
  let cumulative = 0
  const byRound: LeaderRoundPoints[] = [...pointsByRound.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([round, points]) => {
      cumulative += points
      return { round, points, cumulative }
    })

  const recent: LeaderRecentMatch[] = resolved.slice(-5).map(({ ref: _ref, ...match }) => match)

  return { recent, byRound }
}
