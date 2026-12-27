import { describe, expect, it } from 'vitest'
import {
  clubs2027Projection,
  fixtures2027Projection,
  runProjection2027,
  runProjection2027Raw,
  season2027ExpectedGoals,
  PROJECTION_2027_SEASON,
  PROJECTION_2027_TRAINING_REFERENCE_YEAR,
} from './projection2027'
import { runMonteCarloProjection } from './projection'
import {
  projection2027ClubMeta,
  projection2027Promoted,
} from './projection2027Meta'
import { deriveProjection2027Result } from './projection2027Derived'
import { clubs2027, fixtures2027, legacy2026 } from './seasons'
import {
  LEGACY_LIBERTADORES_SCENARIO,
  LIBERTADORES_LINES,
  XG_BLEND_WEIGHT,
  resolveLibertadoresZones,
  scenarioForLine,
  scenarioFromKey,
} from './projectionConfig'
import {
  productionTrainingMatches,
  productionXgMatches,
  runFeatureBacktest,
  runXgBlendAblation,
} from './modelBacktest'
import {
  blendExpectedGoals,
  expectedGoalsForVariant,
  expectedGoalsFromXg,
} from './matchModel'

const SIMULATIONS = 36
const BACKTEST_SIMULATIONS = 12
const SEED = 20_270_101

const raw = runProjection2027Raw({
  simulations: SIMULATIONS,
  seed: SEED,
  backtestSimulations: BACKTEST_SIMULATIONS,
})

describe('pacote pré-temporada 2027', () => {
  it('carrega os 20 clubes e as 380 fixtures da tabela básica, todos zerados', () => {
    expect(clubs2027Projection.map(({ id }) => id)).toEqual(Object.keys(clubs2027))
    expect(fixtures2027Projection).toHaveLength(clubs2027Projection.length * (clubs2027Projection.length - 1))
    expect(fixtures2027.length).toBe(fixtures2027Projection.length)
    for (const club of clubs2027Projection) {
      expect(club).toMatchObject({ points: 0, played: 0, wins: 0, goalsFor: 0, goalsAgainst: 0 })
      expect(club.club).toBe(clubs2027[club.id])
    }
    fixtures2027Projection.forEach((fixture, index) => {
      expect(fixture.home).toBe(fixtures2027[index]!.home)
      expect(fixture.away).toBe(fixtures2027[index]!.away)
      expect(fixture.round).toBe(String(fixtures2027[index]!.round))
      expect(fixture.cbfRef).toBe(fixtures2027[index]!.ref)
    })
    const pairs = new Set(fixtures2027Projection.map(({ home, away }) => `${home}>${away}`))
    expect(pairs.size).toBe(fixtures2027Projection.length)
  })

  it('reconhece promovidos (sem 2026) e o prior de cada clube', () => {
    const participants2026 = new Set(legacy2026.flatMap((match) => [match.home, match.away]))
    const meta = projection2027ClubMeta()
    expect(meta.map(({ id }) => id)).toEqual(Object.keys(clubs2027))
    expect([...projection2027Promoted()].sort()).toEqual(
      Object.keys(clubs2027).filter((id) => !participants2026.has(id)).sort(),
    )
    for (const club of meta) {
      expect(club.promoted).toBe(!participants2026.has(club.id))
      expect(club.matches2026).toBe(club.promoted ? 0 : 38)
      expect(club.prior).toBe(club.historicalMatches > 0 ? 'historical' : 'league-average')
      expect(club.historicalMatches).toBeGreaterThanOrEqual(0)
    }
    // O pacote tem promovidos com histórico modelável e sem histórico (prior = média da liga).
    expect(meta.some((club) => club.promoted && club.prior === 'historical')).toBe(true)
    expect(meta.some((club) => club.promoted && club.prior === 'league-average')).toBe(true)
    expect(projection2027ClubMeta()).toEqual(meta)
  })

  it('congela o λ no modelo de 2026 (2012–2025 + 2026 final) e aplica xG só onde há cobertura', () => {
    expect(PROJECTION_2027_SEASON).toBe(2027)
    expect(PROJECTION_2027_TRAINING_REFERENCE_YEAR).toBe(2026)
    const expected = season2027ExpectedGoals()
    expect(expected).toHaveLength(fixtures2027Projection.length)
    for (const goals of expected) {
      expect(Number.isFinite(goals.home)).toBe(true)
      expect(Number.isFinite(goals.away)).toBe(true)
      expect(goals.home).toBeGreaterThanOrEqual(0.05)
      expect(goals.away).toBeGreaterThanOrEqual(0.05)
    }

    const backtest = runFeatureBacktest()
    const variant = backtest.productionUsesH2H ? 'combined' : 'home-away'
    const shrinkage = backtest.productionShrinkageMatches
    const covered = new Set(productionXgMatches.flatMap(({ home, away }) => [home, away]))
    const ablation = runXgBlendAblation()
    const goalsOnly = (home: string, away: string) =>
      expectedGoalsForVariant(home, away, productionTrainingMatches, 2026, variant, shrinkage)

    const uncoveredFixtureIndex = fixtures2027Projection.findIndex(
      ({ home, away }) => !covered.has(home) || !covered.has(away),
    )
    expect(uncoveredFixtureIndex).toBeGreaterThanOrEqual(0)
    const uncovered = fixtures2027Projection[uncoveredFixtureIndex]!
    expect(expected[uncoveredFixtureIndex]).toEqual(goalsOnly(uncovered.home, uncovered.away))

    const coveredFixtureIndex = fixtures2027Projection.findIndex(
      ({ home, away }) => covered.has(home) && covered.has(away),
    )
    expect(coveredFixtureIndex).toBeGreaterThanOrEqual(0)
    const coveredFixture = fixtures2027Projection[coveredFixtureIndex]!
    const goals = goalsOnly(coveredFixture.home, coveredFixture.away)
    const expectedCovered = XG_BLEND_WEIGHT > 0 && ablation.eligible
      ? blendExpectedGoals(
        goals,
        expectedGoalsFromXg(coveredFixture.home, coveredFixture.away, productionXgMatches, shrinkage),
        XG_BLEND_WEIGHT,
      )
      : goals
    expect(expected[coveredFixtureIndex]).toEqual(expectedCovered)
    if (XG_BLEND_WEIGHT > 0 && ablation.eligible) {
      expect(expected[coveredFixtureIndex]).not.toEqual(goals)
    }
  })

  it('é determinística com a mesma semente e respeita os totais por clube', () => {
    const again = runProjection2027Raw({ simulations: SIMULATIONS, seed: SEED, backtestSimulations: BACKTEST_SIMULATIONS })
    expect(JSON.stringify(again)).toBe(JSON.stringify(raw))
    expect(raw.simulations).toBe(SIMULATIONS)
    expect(raw.seed).toBe(SEED)
    expect(raw.clubs).toHaveLength(clubs2027Projection.length)
    for (const club of raw.clubs) {
      expect(club.currentPoints).toBe(0)
      expect(club.currentPosition).toBe(0)
      expect(club.positionCounts).toHaveLength(21)
      expect(club.positionCounts[0]).toBe(0)
      expect(club.positionCounts.reduce((sum, count) => sum + count, 0)).toBe(SIMULATIONS)
      expect(club.pointsStats.samples).toBe(SIMULATIONS)
      expect(club.pointsStats.min).toBeGreaterThanOrEqual(0)
      expect(club.pointsStats.max).toBeLessThanOrEqual(114)
    }
    const rowsTotal = raw.pointsByPosition.reduce(
      (sum, row) => sum + row.positionCounts.reduce((total, count) => total + count, 0),
      0,
    )
    expect(rowsTotal).toBe(SIMULATIONS * clubs2027Projection.length)
    expect(raw.pointCurve.simulationCount).toBe(SIMULATIONS)
    expect(raw.pointCurve.points.length).toBeGreaterThan(0)
    expect(raw.pointCurve.points).toEqual([...raw.pointCurve.points].sort((left, right) => left - right))
  })

  it('reaproveita o motor genérico: o mesmo pacote no runMonteCarloProjection reproduz o bruto', () => {
    const engineRaw = runMonteCarloProjection(SIMULATIONS, SEED, {
      clubs: clubs2027Projection,
      fixtures: fixtures2027Projection,
      expectedGoals: season2027ExpectedGoals(),
      initialHeadToHead: new Map(),
      leagueAverageGoals: raw.leagueAverageGoals,
      trainingGoalAverages: raw.trainingGoalAverages,
      backtest: raw.backtest,
      featureBacktest: raw.featureBacktest,
    })
    expect(engineRaw).toEqual(raw)
  })
})

describe('derivação das probabilidades 2027', () => {
  it('mantém os invariantes de título, vagas e rebaixamento no cenário legado G-6', () => {
    const result = runProjection2027({
      simulations: SIMULATIONS,
      seed: SEED,
      backtestSimulations: BACKTEST_SIMULATIONS,
    })
    expect(result.season).toBe(PROJECTION_2027_SEASON)
    expect(result.preSeason).toBe(true)
    expect(result.trainingReferenceYear).toBe(2026)
    expect(result.scenario).toEqual(LEGACY_LIBERTADORES_SCENARIO)
    expect(result.libertadoresZones).toEqual(resolveLibertadoresZones(LEGACY_LIBERTADORES_SCENARIO))
    expect(result.clubs).toHaveLength(clubs2027Projection.length)

    const sum = (pick: (club: (typeof result.clubs)[number]) => number): number =>
      result.clubs.reduce((total, club) => total + pick(club), 0)
    expect(sum((club) => club.title)).toBeCloseTo(1, 10)
    expect(sum((club) => club.libertadores)).toBeCloseTo(result.libertadoresZones.libertadoresTo, 10)
    expect(sum((club) => club.libertadoresDirect)).toBeCloseTo(result.libertadoresZones.directTo, 10)
    expect(sum((club) => club.sudamericana)).toBeCloseTo(6, 10)
    expect(sum((club) => club.relegation)).toBeCloseTo(4, 10)
    expect(sum((club) => club.expectedPoints)).toBeGreaterThan(0)

    const metaById = new Map(projection2027ClubMeta().map((entry) => [entry.id, entry]))
    for (const club of result.clubs) {
      const meta = metaById.get(club.id)!
      expect(club.expectedPoints).toBe(club.pointsStats.mean)
      expect(club.promoted).toBe(meta.promoted)
      expect(club.prior).toBe(meta.prior)
      expect(club.historicalMatches).toBe(meta.historicalMatches)
      expect(club.matches2026).toBe(meta.matches2026)
      expect(club.expectedPoints).toBeGreaterThanOrEqual(0)
      expect(club.expectedPoints).toBeLessThanOrEqual(114)
      expect(club.positionCounts).toHaveLength(21)
      expect(club.lineCounts).toHaveLength(16)
      for (const interval of [
        club.titleInterval,
        club.libertadoresInterval,
        club.libertadoresDirectInterval,
        club.sudamericanaInterval,
        club.relegationInterval,
      ]) {
        expect(interval.lower95).toBeLessThanOrEqual(interval.probability)
        expect(interval.probability).toBeLessThanOrEqual(interval.upper95)
        expect(interval.lower95).toBeGreaterThanOrEqual(0)
        expect(interval.upper95).toBeLessThanOrEqual(1)
      }
    }
    expect(result.promotedClubs).toEqual(result.clubs.filter((club) => club.promoted).map((club) => club.id))
  })

  it('deriva G-5…G-9 do mesmo bruto sem re-simular', () => {
    for (const line of LIBERTADORES_LINES) {
      const scenario = scenarioForLine(line)
      const derived = deriveProjection2027Result(raw, scenario)
      expect(derived.libertadoresZones.libertadoresTo).toBe(line)
      expect(derived.clubs.reduce((total, club) => total + club.libertadores, 0)).toBeCloseTo(line, 10)
      expect(derived.clubs.reduce((total, club) => total + club.libertadoresDirect, 0))
        .toBeCloseTo(derived.libertadoresZones.directTo, 10)
      expect(derived.clubs.reduce((total, club) => total + club.sudamericana, 0)).toBeCloseTo(6, 10)
      expect(derived.clubs.reduce((total, club) => total + club.relegation, 0)).toBeCloseTo(4, 10)
    }
    for (let key = 0; key < 16; key += 1) {
      const scenario = scenarioFromKey(key)
      const derived = deriveProjection2027Result(raw, scenario)
      const zones = resolveLibertadoresZones(scenario)
      expect(derived.clubs.reduce((total, club) => total + club.libertadores, 0))
        .toBeCloseTo(zones.libertadoresTo, 10)
      expect(derived.clubs.reduce((total, club) => total + club.libertadoresDirect, 0))
        .toBeCloseTo(zones.directTo, 10)
      for (const club of derived.clubs) {
        const entry = club.lineCounts[key]!
        expect(entry.scenarioKey).toBe(key)
        expect(entry.libertadoresTo).toBe(zones.libertadoresTo)
        expect(entry.directTo).toBe(zones.directTo)
      }
    }
  })
})
