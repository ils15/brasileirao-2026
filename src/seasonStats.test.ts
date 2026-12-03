import { describe, expect, it } from 'vitest'
import { currentClubs, remainingFixtures } from './projectionData'
import { currentSeasonResults, CURRENT_SEASON_SOURCE, type CurrentSeasonMatch } from './currentSeasonResults'
import { ANALYTICAL_CUTOFF_LOCAL, ANALYTICAL_CUTOFF_UTC, filterAtOrBeforeAnalyticalCutoff, isAtOrBeforeAnalyticalCutoff } from './sourceMetadata'
import {
  __h2hIndexBuilds,
  __resetH2hIndexForTests,
  getCurrentVenueStats,
  getHeadToHeadSummary,
  getHistoricalVenueStats,
  validateCurrentSeason,
  type HeadToHeadMatch,
  type HeadToHeadSummary,
  type SplitStats,
  type VenueStats,
} from './seasonStats'
import { cbfOfficialSchedule } from './cbfOfficialSchedule'
import { historicalSeasons } from './historicalSeasons'
import { normalizeTeamId } from './clubIds'

describe('dados do snapshot 2026 e estatísticas por mando', () => {
  it('reconcilia resultados, 20 clubes, 380 jogos e pendentes sem ultrapassar o corte', () => {
    expect(CURRENT_SEASON_SOURCE.espn.sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(currentSeasonResults).toHaveLength(filterAtOrBeforeAnalyticalCutoff(currentSeasonResults).length)
    expect(currentSeasonResults.every((match) => Date.parse(match.kickoff) <= Date.parse(ANALYTICAL_CUTOFF_UTC))).toBe(true)
    expect(validateCurrentSeason()).toEqual({
      clubs: 20,
      completedMatches: currentSeasonResults.length,
      remainingMatches: remainingFixtures.length,
      scheduledMatches: 380,
      mismatchedClubs: 0,
    })
    expect(remainingFixtures.every((fixture) => fixture.cbfRef.length > 0)).toBe(true)
    expect(new Set(remainingFixtures.map((fixture) => fixture.cbfRef)).size).toBe(remainingFixtures.length)
    expect(cbfOfficialSchedule).toHaveLength(380)
    expect(CURRENT_SEASON_SOURCE.espn.completedMatches).toBe(currentSeasonResults.filter((match) => match.source === 'espn').length)

    const sourceByRef = new Map(cbfOfficialSchedule.map(([ref, round, home, away]) => [ref, { round, home, away }]))
    const playedRefs = new Set(currentSeasonResults.map((match) => {
      const source = cbfOfficialSchedule.find(([, , home, away]) => home === match.home && away === match.away)
      expect(source).toBeDefined()
      return source![0]
    }))
    for (const fixture of remainingFixtures) {
      const [roundLabel] = fixture.round.split(' ')
      expect(sourceByRef.get(fixture.cbfRef)).toEqual({
        round: Number(roundLabel),
        home: fixture.home,
        away: fixture.away,
      })
      expect(playedRefs.has(fixture.cbfRef)).toBe(false)
    }
    expect(playedRefs.size + remainingFixtures.length).toBe(cbfOfficialSchedule.length)
  })

  it('mantém o corte local de Brasília equivalente ao instante UTC publicado', () => {
    expect(Date.parse(ANALYTICAL_CUTOFF_LOCAL)).toBe(Date.parse(ANALYTICAL_CUTOFF_UTC))
  })

  it('reconcilia os números de casa e fora com cada linha da tabela empacotada', () => {
    for (const club of currentClubs) {
      const { home, away } = getCurrentVenueStats(club.id)
      const totalMatches = home.matches + away.matches
      const totalWins = home.wins + away.wins
      const totalDraws = home.draws + away.draws
      const totalLosses = home.losses + away.losses
      expect(totalMatches).toBe(club.played)
      expect(totalWins).toBe(club.wins)
      expect(totalDraws).toBe(club.draws)
      expect(totalLosses).toBe(club.losses)
      expect(home.goalsFor + away.goalsFor).toBe(club.goalsFor)
      expect(home.goalsAgainst + away.goalsAgainst).toBe(club.goalsAgainst)
      expect(home.points + away.points).toBe(club.points)
    }
  })

  it('oferece histórico 2003–2025 separado por mando e com fallback vazio explícito', () => {
    const flamengo = getHistoricalVenueStats('flamengo')
    expect(flamengo.home.matches).toBeGreaterThan(0)
    expect(flamengo.away.matches).toBeGreaterThan(0)
    expect(flamengo.home.pointsPerMatch).toBeGreaterThan(0)
    expect(getHistoricalVenueStats('mirassol').home.matches).toBeGreaterThan(0)
    expect(getHistoricalVenueStats('remo').home.matches).toBe(0)
    expect(getHistoricalVenueStats('remo').away.pointsPerMatch).toBeNull()
    // Ambos derivam do mesmo CSV: footballData (coleta vigente) e historical (pacote 2012–2025)
    expect(CURRENT_SEASON_SOURCE.historical.sha256).toMatch(/^[a-f0-9]{64}$/)
  })

  it('aplica o corte às estatísticas e ao retrospecto H2H 2026', () => {
    const futureResult = {
      home: 'flamengo', away: 'athletico-pr', homeGoals: 9, awayGoals: 0,
      kickoff: new Date(Date.parse(ANALYTICAL_CUTOFF_UTC) + 86_400_000).toISOString(), source: 'espn' as const, sourceRef: 'future-test-only',
    }
    const baseline = getCurrentVenueStats('flamengo')
    expect(getCurrentVenueStats('flamengo', [...currentSeasonResults, futureResult])).toEqual(baseline)

    // O H2H corrente do par é o que o pacote já tem: um jogo posterior ao corte
    // não pode entrar nem mudar contagem, mando ou pontos (sem cravar o
    // histórico do par, que muda quando a rodada acontece).
    const pairInPackage = (match: { home: string; away: string }): boolean =>
      (match.home === 'flamengo' && match.away === 'athletico-pr') || (match.home === 'athletico-pr' && match.away === 'flamengo')
    const pair2026 = currentSeasonResults.filter((match) => pairInPackage(match) && isAtOrBeforeAnalyticalCutoff(match.kickoff, match.source))
    const baselineH2h = getHeadToHeadSummary('flamengo', 'athletico-pr')
    const h2h = getHeadToHeadSummary('flamengo', 'athletico-pr', [...currentSeasonResults, futureResult])

    expect(h2h.current).toEqual(baselineH2h.current)
    expect(h2h.current.home.matches + h2h.current.away.matches).toBe(pair2026.length)
    expect(h2h.matches.some(({ sourceRef }) => sourceRef === 'future-test-only')).toBe(false)
    const pairFromH2h = h2h.matches
      .filter(({ seasonYear }) => seasonYear === 2026)
      .map(({ home, away, homeGoals, awayGoals }) => JSON.stringify({ home, away, homeGoals, awayGoals }))
    expect(pairFromH2h).toHaveLength(pair2026.length)
    expect(new Set(pairFromH2h)).toEqual(new Set(pair2026.map(({ home, away, homeGoals, awayGoals }) => JSON.stringify({ home, away, homeGoals, awayGoals }))))
    expect(h2h.historical.home.matches + h2h.historical.away.matches).toBeGreaterThan(0)
  })

  it('inclui 2003–2011 no H2H, preserva os replays de 2005 e identifica a fonte por era', () => {
    const h2h = getHeadToHeadSummary('corinthians', 'sao-paulo')
    const replays2005 = h2h.matches.filter(({ seasonYear }) => seasonYear === 2005)

    expect(replays2005).toHaveLength(3)
    expect(replays2005.every(({ source }) => source === 'openfootball')).toBe(true)
    expect(h2h.matches.some(({ seasonYear }) => seasonYear === 2003)).toBe(true)
    expect(h2h.matches.filter(({ seasonYear }) => seasonYear === 2012).every(({ source }) => source === 'football-data')).toBe(true)
  })

  it('mantém timestamps idênticos como um único bloco no corte', () => {
    // Relativo ao corte vigente: um instante no limite, um depois dele e um sem fuso.
    const atCutoff = ANALYTICAL_CUTOFF_UTC
    const afterCutoff = new Date(Date.parse(ANALYTICAL_CUTOFF_UTC) + 60_000).toISOString()
    const kept = filterAtOrBeforeAnalyticalCutoff([
      { kickoff: atCutoff, source: 'espn' as const, id: 'a' },
      { kickoff: atCutoff, source: 'espn' as const, id: 'b' },
      { kickoff: afterCutoff, source: 'espn' as const, id: 'after' },
      { kickoff: ANALYTICAL_CUTOFF_UTC.slice(0, 10) + 'T12:00:00', source: 'espn' as const, id: 'timezone-unknown' },
    ])
    expect(kept.map(({ id }) => id)).toEqual(['a', 'b'])
  })

  it('não interpreta horário exibido pela CBF como publicação nem atribui fuso sem evidência', () => {
    expect(CURRENT_SEASON_SOURCE.cbfStandings.displayedTimestampTimezone).toBe('not specified')
    expect(CURRENT_SEASON_SOURCE.cbfStandings).not.toHaveProperty('pageUpdatedAt')
  })

  it('reconcilia os resultados ESPN com o Football-Data sem duplicar pares nem furar o corte', () => {
    const espnMatches = currentSeasonResults.filter((match) => match.source === 'espn')
    expect(espnMatches.length).toBeGreaterThan(0)
    for (const match of espnMatches) {
      expect(match.sourceRef).toMatch(/^\d+$/)
      expect(isAtOrBeforeAnalyticalCutoff(match.kickoff, match.source)).toBe(true)
    }
    // Pares únicos
    const pairs = espnMatches.map((match) => `${match.home}:${match.away}`)
    expect(new Set(pairs).size).toBe(pairs.length)
  })
})

// Cópia literal do algoritmo anterior a T06. A equivalência golden compara as
// funções indexadas contra esta testemunha independente, não contra números cravados.
type LegacyScoreMatch = Pick<CurrentSeasonMatch, 'home' | 'away' | 'homeGoals' | 'awayGoals'>

const legacyEmptyVenueStats = (): VenueStats => ({
  matches: 0,
  wins: 0,
  draws: 0,
  losses: 0,
  points: 0,
  goalsFor: 0,
  goalsAgainst: 0,
  goalDifference: 0,
  pointsPerMatch: null,
})

function legacyAddResult(stats: VenueStats, goalsFor: number, goalsAgainst: number): void {
  stats.matches += 1
  stats.goalsFor += goalsFor
  stats.goalsAgainst += goalsAgainst
  if (goalsFor > goalsAgainst) {
    stats.wins += 1
    stats.points += 3
  } else if (goalsFor === goalsAgainst) {
    stats.draws += 1
    stats.points += 1
  } else {
    stats.losses += 1
  }
}

function legacyFinishStats(stats: VenueStats): VenueStats {
  stats.goalDifference = stats.goalsFor - stats.goalsAgainst
  stats.pointsPerMatch = stats.matches === 0 ? null : stats.points / stats.matches
  return stats
}

function legacySummarizeMatches(matches: readonly LegacyScoreMatch[], clubId: string): SplitStats {
  const home = legacyEmptyVenueStats()
  const away = legacyEmptyVenueStats()
  for (const match of matches) {
    if (match.home === clubId) legacyAddResult(home, match.homeGoals, match.awayGoals)
    if (match.away === clubId) legacyAddResult(away, match.awayGoals, match.homeGoals)
  }
  return { home: legacyFinishStats(home), away: legacyFinishStats(away) }
}

function legacyHistoricalMatchesFor(clubId: string): LegacyScoreMatch[] {
  const result: LegacyScoreMatch[] = []
  for (const season of historicalSeasons) {
    const ids = season.teamIds.map(normalizeTeamId)
    season.matches.forEach(([home, away, homeGoals, awayGoals]) => {
      const homeId = ids[home]!
      const awayId = ids[away]!
      if (homeId !== clubId && awayId !== clubId) return
      result.push({ home: homeId, away: awayId, homeGoals, awayGoals })
    })
  }
  return result
}

function legacySummarizeHeadToHead(matches: readonly HeadToHeadMatch[], clubId: string): SplitStats {
  const home = legacyEmptyVenueStats()
  const away = legacyEmptyVenueStats()
  for (const match of matches) {
    if (match.home === clubId) legacyAddResult(home, match.homeGoals, match.awayGoals)
    if (match.away === clubId) legacyAddResult(away, match.awayGoals, match.homeGoals)
  }
  return { home: legacyFinishStats(home), away: legacyFinishStats(away) }
}

function legacyGetHeadToHeadSummary(homeId: string, awayId: string): HeadToHeadSummary {
  const current = filterAtOrBeforeAnalyticalCutoff(currentSeasonResults)
    .filter((match) => (match.home === homeId && match.away === awayId)
      || (match.home === awayId && match.away === homeId))
    .map((match): HeadToHeadMatch => ({ ...match, seasonYear: 2026 }))
  const historical: HeadToHeadMatch[] = []
  for (const season of historicalSeasons) {
    const ids = season.teamIds.map(normalizeTeamId)
    season.matches.forEach(([home, away, homeGoals, awayGoals, kickoff]) => {
      const homeTeam = ids[home]!
      const awayTeam = ids[away]!
      if (!((homeTeam === homeId && awayTeam === awayId) || (homeTeam === awayId && awayTeam === homeId))) return
      historical.push({
        seasonYear: season.year,
        kickoff,
        home: homeTeam,
        away: awayTeam,
        homeGoals,
        awayGoals,
        source: season.provenance ? 'openfootball' : 'football-data',
        sourceRef: season.provenance?.rawUrl,
      })
    })
  }
  const matches = [...current, ...historical]
    .sort((left, right) => right.seasonYear - left.seasonYear || right.kickoff.localeCompare(left.kickoff))
  return {
    historical: legacySummarizeHeadToHead(matches.filter(({ seasonYear }) => seasonYear <= 2025), homeId),
    current: legacySummarizeHeadToHead(matches.filter(({ seasonYear }) => seasonYear === 2026), homeId),
    matches,
  }
}

describe('índice H2H e memoização das estatísticas', () => {
  it('equivale à varredura anterior para os 20 clubes e todos os pares pendentes', () => {
    __resetH2hIndexForTests()

    for (const club of currentClubs) {
      expect(getCurrentVenueStats(club.id)).toEqual(
        legacySummarizeMatches(filterAtOrBeforeAnalyticalCutoff(currentSeasonResults), club.id),
      )
      expect(getHistoricalVenueStats(club.id)).toEqual(
        legacySummarizeMatches(legacyHistoricalMatchesFor(club.id), club.id),
      )
    }

    // O retrospecto é o mesmo com o mando invertido; comparar as duas ordens
    // garante que a chave não ordenada do índice não colapsou confrontos distintos.
    for (const { home, away } of remainingFixtures) {
      expect(getHeadToHeadSummary(home, away)).toEqual(legacyGetHeadToHeadSummary(home, away))
      expect(getHeadToHeadSummary(away, home)).toEqual(legacyGetHeadToHeadSummary(away, home))
    }
  })

  it('constrói o índice H2H uma única vez para N chamadas', () => {
    __resetH2hIndexForTests()
    expect(__h2hIndexBuilds()).toBe(0)

    for (const club of currentClubs) {
      getHistoricalVenueStats(club.id)
      for (const { home, away } of remainingFixtures) {
        getHeadToHeadSummary(home, away)
      }
    }

    // O loop acima pode não consultar H2H (estado terminal: 380 disputados,
    // 0 pendentes). Um par fixo consultado três vezes prova a memoização nos
    // dois estados: a primeira consulta constrói o índice uma única vez e as
    // seguintes, ao mesmo par (inclusive com mando invertido), não reconstroem.
    const firstClub = currentClubs[0]!.id
    const secondClub = currentClubs[1]!.id
    const first = getHeadToHeadSummary(firstClub, secondClub)
    expect(__h2hIndexBuilds()).toBe(1)

    const second = getHeadToHeadSummary(firstClub, secondClub)
    const reversed = getHeadToHeadSummary(secondClub, firstClub)
    expect(__h2hIndexBuilds()).toBe(1)

    // O índice memoizado precisa devolver o mesmo resumo da varredura anterior.
    expect(first).toEqual(legacyGetHeadToHeadSummary(firstClub, secondClub))
    expect(second).toEqual(first)
    expect(reversed).toEqual(legacyGetHeadToHeadSummary(secondClub, firstClub))
  })
})
