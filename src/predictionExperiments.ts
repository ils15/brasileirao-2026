/**
 * Experimentos P2 (E1–E5) sobre o baseline walk-forward de `predictionBaseline.ts`.
 *
 * Regra do módulo: nada aqui altera o modelo de produção. Cada experimento é um
 * candidato puro e determinístico que troca apenas a função de previsão (ou o
 * pós-processamento das probabilidades) e é julgado pelo gate comum relativo ao
 * baseline: Brier/log-loss pareados, ECE, temporadas não piores, seleção
 * 2012–2018 e validação 2019–2025.
 */

import {
  SHRINKAGE_CANDIDATES,
  XG_BLEND_CANDIDATES,
  XG_BLEND_WEIGHT,
} from './projectionConfig'
import {
  annualWalkForwardFolds,
  baselineAnnualForecasts,
  evaluateForecastMetrics,
  logLossScore,
  outcomeFrequencies,
  outcomeIndexOf,
  pairedMetricComparison,
  scoreXgBlendWalkForward,
  type AnnualBaselineObservation,
  type AnnualWalkForwardFold,
  type ForecastComparison,
  type OutcomeIndex,
  type OutcomeProbabilities,
  type PairedBootstrapOptions,
  type PredictionLike,
} from './predictionBaseline'
import {
  estimateDixonColesRho,
  historicalGoalAverages,
  MODEL_PARAMETERS,
  poissonResultProbabilities,
  type ExpectedGoals,
  type ModelMatch,
} from './matchModel'
import { EloTable } from './eloModel'

export { estimateDixonColesRho, poissonResultProbabilities } from './matchModel'

/** Regras do gate comum dos experimentos P2, relativas ao baseline. */
export const EXPERIMENT_GATE_RULES = {
  eceTolerance: 0.002,
  minSeasonsNotWorse: 9,
  selectionEndYear: 2018,
} as const

// ---------------------------------------------------------------------------
// E1 — decaimento temporal e prior de promovidos
// ---------------------------------------------------------------------------

export interface HomeAwayDecayOptions {
  historicalHalfLifeYears?: number
  seasonHalfLifeGames?: number
  seasonHalfLifeDays?: number
  promotedPriorMultiplier?: number
  promotedExtraPriorMatches?: number
  referenceKickoff?: string
}

type Venue = 'home' | 'away'
type Rate = 'attack' | 'defense'

interface ResolvedDecayOptions {
  historicalHalfLifeYears: number
  seasonHalfLifeGames: number | null
  seasonHalfLifeDays: number | null
  promotedPriorMultiplier: number
  promotedExtraPriorMatches: number
  referenceKickoff: string | null
}

function resolveDecayOptions(options: HomeAwayDecayOptions): ResolvedDecayOptions {
  const historicalHalfLifeYears = options.historicalHalfLifeYears ?? MODEL_PARAMETERS.h2hHalfLifeYears
  const hasSeasonGames = options.seasonHalfLifeGames !== undefined
  const hasSeasonDays = options.seasonHalfLifeDays !== undefined
  if (hasSeasonGames && hasSeasonDays) {
    throw new Error('HomeAwayDecayOptions: escolha seasonHalfLifeGames OU seasonHalfLifeDays, nunca ambos')
  }
  const positive = (name: string, value: number): number => {
    if (!Number.isFinite(value) || value <= 0) throw new Error(`HomeAwayDecayOptions: ${name} deve ser > 0 (recebido: ${value})`)
    return value
  }
  return {
    historicalHalfLifeYears: positive('historicalHalfLifeYears', historicalHalfLifeYears),
    seasonHalfLifeGames: hasSeasonGames ? positive('seasonHalfLifeGames', options.seasonHalfLifeGames!) : null,
    seasonHalfLifeDays: hasSeasonDays ? positive('seasonHalfLifeDays', options.seasonHalfLifeDays!) : null,
    promotedPriorMultiplier: Math.max(0, options.promotedPriorMultiplier ?? 1),
    promotedExtraPriorMatches: Math.max(0, options.promotedExtraPriorMatches ?? 0),
    referenceKickoff: options.referenceKickoff ?? null,
  }
}

interface HistoricalVenueTotals {
  games: number
  attackGoals: number
  defenseGoals: number
}

interface HistoricalClubTotals {
  home: HistoricalVenueTotals
  away: HistoricalVenueTotals
}

interface VenueTotals {
  games: number
  goalsFor: number
  goalsAgainst: number
}

interface SeasonClubTotals {
  home: VenueTotals
  away: VenueTotals
}

function emptyHistoricalVenue(): HistoricalVenueTotals {
  return { games: 0, attackGoals: 0, defenseGoals: 0 }
}

function emptyVenueTotals(): VenueTotals {
  return { games: 0, goalsFor: 0, goalsAgainst: 0 }
}

function historicalClubTotals(map: Map<string, HistoricalClubTotals>, clubId: string): HistoricalClubTotals {
  const existing = map.get(clubId)
  if (existing) return existing
  const created: HistoricalClubTotals = { home: emptyHistoricalVenue(), away: emptyHistoricalVenue() }
  map.set(clubId, created)
  return created
}

function seasonClubTotals(map: Map<string, SeasonClubTotals>, clubId: string): SeasonClubTotals {
  const existing = map.get(clubId)
  if (existing) return existing
  const created: SeasonClubTotals = { home: emptyVenueTotals(), away: emptyVenueTotals() }
  map.set(clubId, created)
  return created
}

function collectHistoricalTotals(
  trainingMatches: readonly ModelMatch[],
  referenceYear: number,
  historicalHalfLifeYears: number,
): Map<string, HistoricalClubTotals> {
  const totals = new Map<string, HistoricalClubTotals>()
  for (const match of trainingMatches) {
    if (match.seasonYear >= referenceYear) continue
    const age = Math.max(0, referenceYear - match.seasonYear)
    const weight = 0.5 ** (age / historicalHalfLifeYears)
    const home = historicalClubTotals(totals, match.home).home
    home.games += weight
    home.attackGoals += weight * match.homeGoals
    home.defenseGoals += weight * match.awayGoals
    const away = historicalClubTotals(totals, match.away).away
    away.games += weight
    away.attackGoals += weight * match.awayGoals
    away.defenseGoals += weight * match.homeGoals
  }
  return totals
}

function kickoffMs(kickoff: string): number {
  const parsed = Date.parse(kickoff)
  if (!Number.isFinite(parsed)) throw new Error(`Kickoff inválido para decaimento em dias: ${kickoff}`)
  return parsed
}

function latestTrainingKickoffMs(trainingMatches: readonly ModelMatch[]): number {
  let latest: string | null = null
  for (const match of trainingMatches) {
    if (latest === null || match.kickoff > latest) latest = match.kickoff
  }
  if (latest === null || latest === '') throw new Error('Decaimento em dias sem kickoff de referência no treino')
  return kickoffMs(latest)
}

function addSeasonMatch(
  totals: Map<string, SeasonClubTotals>,
  match: ModelMatch,
  homeWeight: number,
  awayWeight: number,
): void {
  const home = seasonClubTotals(totals, match.home).home
  home.games += homeWeight
  home.goalsFor += homeWeight * match.homeGoals
  home.goalsAgainst += homeWeight * match.awayGoals
  const away = seasonClubTotals(totals, match.away).away
  away.games += awayWeight
  away.goalsFor += awayWeight * match.awayGoals
  away.goalsAgainst += awayWeight * match.homeGoals
}

function collectSeasonTotals(
  trainingMatches: readonly ModelMatch[],
  referenceYear: number,
  options: ResolvedDecayOptions,
): Map<string, SeasonClubTotals> {
  const totals = new Map<string, SeasonClubTotals>()
  const seasonMatches = trainingMatches.filter((match) => match.seasonYear === referenceYear)
  if (seasonMatches.length === 0) return totals

  if (options.seasonHalfLifeGames !== null) {
    const halfLife = options.seasonHalfLifeGames
    const indicesByClub = new Map<string, number[]>()
    seasonMatches.forEach((match, index) => {
      for (const club of [match.home, match.away]) {
        const list = indicesByClub.get(club) ?? []
        list.push(index)
        indicesByClub.set(club, list)
      }
    })
    const weightsByClub = new Map<string, Map<number, number>>()
    for (const [club, indices] of indicesByClub) {
      indices.sort((left, right) => {
        const a = seasonMatches[left]!
        const b = seasonMatches[right]!
        return a.kickoff.localeCompare(b.kickoff)
          || a.sourceOrdinal - b.sourceOrdinal
          || left - right
      })
      const weights = new Map<number, number>()
      const lastPosition = indices.length - 1
      indices.forEach((matchIndex, position) => {
        const gamesAgo = lastPosition - position
        weights.set(matchIndex, 0.5 ** (gamesAgo / halfLife))
      })
      weightsByClub.set(club, weights)
    }
    seasonMatches.forEach((match, index) => {
      const homeWeight = weightsByClub.get(match.home)!.get(index)!
      const awayWeight = weightsByClub.get(match.away)!.get(index)!
      addSeasonMatch(totals, match, homeWeight, awayWeight)
    })
    return totals
  }

  if (options.seasonHalfLifeDays !== null) {
    const halfLife = options.seasonHalfLifeDays
    const referenceMs = options.referenceKickoff !== null
      ? kickoffMs(options.referenceKickoff)
      : latestTrainingKickoffMs(trainingMatches)
    for (const match of seasonMatches) {
      const daysAgo = (referenceMs - kickoffMs(match.kickoff)) / 86_400_000
      const weight = 0.5 ** (daysAgo / halfLife)
      addSeasonMatch(totals, match, weight, weight)
    }
    return totals
  }

  for (const match of seasonMatches) addSeasonMatch(totals, match, 1, 1)
  return totals
}

function collectPreviousSeasonClubs(
  trainingMatches: readonly ModelMatch[],
  referenceYear: number,
): Set<string> | null {
  const previousYear = referenceYear - 1
  let hasPreviousSeason = false
  const clubs = new Set<string>()
  for (const match of trainingMatches) {
    if (match.seasonYear !== previousYear) continue
    hasPreviousSeason = true
    clubs.add(match.home)
    clubs.add(match.away)
  }
  return hasPreviousSeason ? clubs : null
}

interface ClubRates {
  homeAttack: number
  homeDefense: number
  awayAttack: number
  awayDefense: number
}

interface PreparedHomeAwayModel {
  expectedFor(homeId: string, awayId: string): ExpectedGoals
}

function prepareHomeAwayModel(
  trainingMatches: readonly ModelMatch[],
  referenceYear: number,
  shrinkageMatches: number,
  rawOptions: HomeAwayDecayOptions = {},
): PreparedHomeAwayModel {
  const options = resolveDecayOptions(rawOptions)
  const averages = historicalGoalAverages(trainingMatches)
  const historicalTotals = collectHistoricalTotals(trainingMatches, referenceYear, options.historicalHalfLifeYears)
  const seasonTotals = collectSeasonTotals(trainingMatches, referenceYear, options)
  const previousSeasonClubs = collectPreviousSeasonClubs(trainingMatches, referenceYear)
  const cache = new Map<string, ClubRates>()

  const ratesFor = (clubId: string): ClubRates => {
    const cached = cache.get(clubId)
    if (cached) return cached
    const historical = historicalTotals.get(clubId)
    const season = seasonTotals.get(clubId)
    const promoted = previousSeasonClubs !== null && !previousSeasonClubs.has(clubId)
    const priorMatches = MODEL_PARAMETERS.homeAwayHistoricalPriorMatches
      + (promoted ? options.promotedExtraPriorMatches : 0)

    const historicalRate = (venue: Venue, rate: Rate, leagueAverage: number): number => {
      const totals = historical?.[venue]
      const weightedGames = totals?.games ?? 0
      const weightedGoals = totals ? (rate === 'attack' ? totals.attackGoals : totals.defenseGoals) : 0
      let value: number
      if (weightedGames === 0) {
        value = leagueAverage
      } else {
        const reliability = weightedGames / (weightedGames + priorMatches)
        value = reliability * (weightedGoals / weightedGames) + (1 - reliability) * leagueAverage
      }
      return promoted ? value * options.promotedPriorMultiplier : value
    }

    const rateFor = (venue: Venue, rate: Rate, leagueAverage: number): number => {
      const totals = season?.[venue]
      const currentGames = totals?.games ?? 0
      const currentGoals = totals ? (rate === 'attack' ? totals.goalsFor : totals.goalsAgainst) : 0
      const historical = historicalRate(venue, rate, leagueAverage)
      return (currentGoals + shrinkageMatches * historical) / (currentGames + shrinkageMatches)
    }

    const rates: ClubRates = {
      homeAttack: rateFor('home', 'attack', averages.home),
      homeDefense: rateFor('home', 'defense', averages.away),
      awayAttack: rateFor('away', 'attack', averages.away),
      awayDefense: rateFor('away', 'defense', averages.home),
    }
    cache.set(clubId, rates)
    return rates
  }

  return {
    expectedFor(homeId: string, awayId: string): ExpectedGoals {
      const home = ratesFor(homeId)
      const away = ratesFor(awayId)
      return {
        home: Math.max(0.05, averages.home * (home.homeAttack / averages.home) * (away.awayDefense / averages.home)),
        away: Math.max(0.05, averages.away * (away.awayAttack / averages.away) * (home.homeDefense / averages.away)),
      }
    },
  }
}

/** Mesmo modelo casa/fora de produção, com opções experimentais de decaimento/prior. */
export function expectedGoalsHomeAwayWithOptions(
  homeId: string,
  awayId: string,
  trainingMatches: readonly ModelMatch[],
  referenceYear: number,
  shrinkageMatches: number,
  options: HomeAwayDecayOptions = {},
): ExpectedGoals {
  return prepareHomeAwayModel(trainingMatches, referenceYear, shrinkageMatches, options).expectedFor(homeId, awayId)
}

// ---------------------------------------------------------------------------
// Pontuação walk-forward a partir de probabilidades prontas
// ---------------------------------------------------------------------------

export type AnnualProbabilityForecastFunction = (
  match: ModelMatch,
  fold: AnnualWalkForwardFold,
) => OutcomeProbabilities

/** Mesma saída de `scoreAnnualWalkForward`, mas o experimento devolve H/E/F diretamente. */
export function scoreAnnualWalkForwardProbabilities(
  forecast: AnnualProbabilityForecastFunction,
  folds: readonly AnnualWalkForwardFold[] = annualWalkForwardFolds(),
): AnnualBaselineObservation[] {
  const observations: AnnualBaselineObservation[] = []
  for (const fold of folds) {
    const referenceProbabilities = outcomeFrequencies(fold.training)
    for (const match of fold.test) {
      observations.push({
        year: fold.year,
        home: match.home,
        away: match.away,
        actual: outcomeIndexOf(match.homeGoals, match.awayGoals),
        probabilities: forecast(match, fold),
        shrinkageMatches: fold.homeAwayShrinkageMatches,
        referenceProbabilities,
      })
    }
  }
  return observations
}

// ---------------------------------------------------------------------------
// Calibração pura: temperatura (Platt), isotônica (PAV) e nested
// ---------------------------------------------------------------------------

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function uniformProbabilities(): OutcomeProbabilities {
  return [1 / 3, 1 / 3, 1 / 3]
}

/** Aplica softmax(ln p / T) a um vetor H/E/F (T > 0). */
export function applyTemperatureCalibration(
  probabilities: OutcomeProbabilities,
  temperature: number,
): OutcomeProbabilities {
  if (!Number.isFinite(temperature) || temperature <= 0) {
    throw new Error(`Temperatura inválida: ${temperature} (deve ser > 0)`)
  }
  const [p0, p1, p2] = probabilities
  const sum = p0 + p1 + p2
  if (temperature === 1 && sum > 0) {
    if (Math.abs(sum - 1) < 1e-12) return [p0, p1, p2]
    return [p0 / sum, p1 / sum, p2 / sum]
  }
  const logs = [p0, p1, p2].map((probability) => (
    probability > 0 ? Math.log(probability) / temperature : Number.NEGATIVE_INFINITY
  ))
  const maxLog = Math.max(logs[0]!, logs[1]!, logs[2]!)
  if (!Number.isFinite(maxLog)) return uniformProbabilities()
  const exps = logs.map((value) => (value === Number.NEGATIVE_INFINITY ? 0 : Math.exp(value - maxLog)))
  const total = exps[0]! + exps[1]! + exps[2]!
  if (!(total > 0)) return uniformProbabilities()
  return [exps[0]! / total, exps[1]! / total, exps[2]! / total]
}

function meanLogLossAtTemperature(predictions: readonly PredictionLike[], temperature: number): number {
  let total = 0
  for (const prediction of predictions) {
    const probabilities = applyTemperatureCalibration(prediction.probabilities, temperature)
    total += logLossScore(probabilities, prediction.actual)
  }
  return predictions.length === 0 ? 0 : total / predictions.length
}

/**
 * Escolhe T > 0 em grade fixa (0,05 a 5, passo 0,05) minimizando o log-loss.
 * Empate fica com T = 1 (identidade).
 */
export function fitTemperature(predictions: readonly PredictionLike[]): number {
  if (predictions.length === 0) return 1
  let bestTemperature = 1
  let bestLoss = meanLogLossAtTemperature(predictions, 1)
  const gridSteps = 100
  for (let index = 1; index <= gridSteps; index += 1) {
    const temperature = Number((index / 20).toFixed(2))
    const loss = meanLogLossAtTemperature(predictions, temperature)
    if (loss < bestLoss - 1e-12) {
      bestLoss = loss
      bestTemperature = temperature
    }
  }
  return bestTemperature
}

export interface IsotonicBlock {
  predictedMin: number
  predictedMax: number
  meanPredicted: number
  /** Frequência observada isotônica (média do desfecho no bloco PAV). */
  value: number
  samples: number
}

export interface IsotonicCalibration {
  outcomes: [IsotonicBlock[], IsotonicBlock[], IsotonicBlock[]]
}

function fitIsotonicOutcome(predictions: readonly PredictionLike[], outcome: OutcomeIndex): IsotonicBlock[] {
  if (predictions.length === 0) return []
  const samples = predictions.map((prediction, index) => ({
    predicted: clampUnit(prediction.probabilities[outcome] ?? 0),
    observed: prediction.actual === outcome ? 1 : 0,
    index,
  }))
  samples.sort((left, right) => left.predicted - right.predicted || left.index - right.index)

  interface Group {
    predicted: number
    weight: number
    observedSum: number
  }
  const groups: Group[] = []
  for (const sample of samples) {
    const last = groups[groups.length - 1]
    if (last && last.predicted === sample.predicted) {
      last.weight += 1
      last.observedSum += sample.observed
    } else {
      groups.push({ predicted: sample.predicted, weight: 1, observedSum: sample.observed })
    }
  }

  interface PoolBlock {
    minPredicted: number
    maxPredicted: number
    predictedSum: number
    observedSum: number
    weight: number
    value: number
  }
  const blocks: PoolBlock[] = []
  for (const group of groups) {
    blocks.push({
      minPredicted: group.predicted,
      maxPredicted: group.predicted,
      predictedSum: group.predicted * group.weight,
      observedSum: group.observedSum,
      weight: group.weight,
      value: group.observedSum / group.weight,
    })
    while (blocks.length >= 2) {
      const last = blocks[blocks.length - 1]!
      const previous = blocks[blocks.length - 2]!
      if (previous.value <= last.value) break
      previous.maxPredicted = last.maxPredicted
      previous.predictedSum += last.predictedSum
      previous.observedSum += last.observedSum
      previous.weight += last.weight
      previous.value = previous.observedSum / previous.weight
      blocks.pop()
    }
  }
  return blocks.map((block) => ({
    predictedMin: block.minPredicted,
    predictedMax: block.maxPredicted,
    meanPredicted: block.predictedSum / block.weight,
    value: block.value,
    samples: block.weight,
  }))
}

/** Regressão isotônica (PAV) por desfecho, sobre as previsões fornecidas. */
export function fitIsotonic(predictions: readonly PredictionLike[]): IsotonicCalibration {
  return {
    outcomes: [
      fitIsotonicOutcome(predictions, 0),
      fitIsotonicOutcome(predictions, 1),
      fitIsotonicOutcome(predictions, 2),
    ],
  }
}

function isotonicValue(blocks: readonly IsotonicBlock[], predicted: number): number {
  if (blocks.length === 0) return predicted
  let value = blocks[0]!.value
  for (const block of blocks) {
    if (block.predictedMin <= predicted) value = block.value
    else break
  }
  return value
}

function withProbabilities<T extends PredictionLike>(prediction: T, probabilities: OutcomeProbabilities): T {
  return { ...prediction, probabilities } as T
}

/** Aplica a isotônica por desfecho e renormaliza cada linha para somar 1. */
export function applyIsotonicCalibration<T extends PredictionLike>(
  predictions: readonly T[],
  calibration: IsotonicCalibration,
): T[]
export function applyIsotonicCalibration<T extends PredictionLike>(
  calibration: IsotonicCalibration,
  predictions: readonly T[],
): T[]
export function applyIsotonicCalibration<T extends PredictionLike>(
  first: readonly T[] | IsotonicCalibration,
  second: readonly T[] | IsotonicCalibration,
): T[] {
  const predictions = (Array.isArray(first) ? first : second) as readonly T[]
  const calibration = (Array.isArray(first) ? second : first) as IsotonicCalibration
  return predictions.map((prediction) => {
    const raw: [number, number, number] = [0, 1, 2].map((outcome) => {
      const blocks = calibration.outcomes[outcome as OutcomeIndex] ?? []
      const predicted = clampUnit(prediction.probabilities[outcome as OutcomeIndex] ?? 0)
      return blocks.length === 0 ? predicted : clampUnit(isotonicValue(blocks, predicted))
    }) as [number, number, number]
    const sum = raw[0] + raw[1] + raw[2]
    const probabilities: OutcomeProbabilities = sum > 0
      ? [raw[0] / sum, raw[1] / sum, raw[2] / sum]
      : uniformProbabilities()
    return withProbabilities(prediction, probabilities)
  })
}

function nestedTemperatureCalibration(
  baseline: readonly AnnualBaselineObservation[],
): { observations: AnnualBaselineObservation[]; temperatureByYear: Record<string, number> } {
  const years = [...new Set(baseline.map(({ year }) => year))].sort((left, right) => left - right)
  const temperatureByYear: Record<string, number> = {}
  const temperatureByYearMap = new Map<number, number>()
  for (const year of years) {
    const prior = baseline.filter((observation) => observation.year < year)
    const temperature = prior.length === 0 ? 1 : fitTemperature(prior)
    temperatureByYear[String(year)] = temperature
    temperatureByYearMap.set(year, temperature)
  }
  const observations = baseline.map((observation) => {
    const temperature = temperatureByYearMap.get(observation.year) ?? 1
    if (temperature === 1) return { ...observation }
    return withProbabilities(observation, applyTemperatureCalibration(observation.probabilities, temperature))
  })
  return { observations, temperatureByYear }
}

function nestedIsotonicCalibration(
  baseline: readonly AnnualBaselineObservation[],
): AnnualBaselineObservation[] {
  const years = [...new Set(baseline.map(({ year }) => year))].sort((left, right) => left - right)
  const calibrationByYear = new Map<number, IsotonicCalibration | null>()
  for (const year of years) {
    const prior = baseline.filter((observation) => observation.year < year)
    calibrationByYear.set(year, prior.length === 0 ? null : fitIsotonic(prior))
  }
  return baseline.map((observation) => {
    const calibration = calibrationByYear.get(observation.year) ?? null
    if (!calibration) return { ...observation }
    return applyIsotonicCalibration([observation], calibration)[0]!
  })
}

/** Temperatura nested: ano Y ajusta só com baseline de anos < Y (2012 = identidade). */
export function applyNestedTemperatureCalibration(
  baseline: readonly AnnualBaselineObservation[],
): AnnualBaselineObservation[] {
  return nestedTemperatureCalibration(baseline).observations
}

/** Isotônica nested: ano Y ajusta só com baseline de anos < Y (2012 = identidade). */
export function applyNestedIsotonicCalibration(
  baseline: readonly AnnualBaselineObservation[],
): AnnualBaselineObservation[] {
  return nestedIsotonicCalibration(baseline)
}

// ---------------------------------------------------------------------------
// Gate comum relativo ao baseline
// ---------------------------------------------------------------------------

export interface ExperimentBlockMetrics {
  matches: number
  brier: number
  logLoss: number
}

export interface ExperimentGateResult {
  comparison: ForecastComparison
  ece: number
  eceBaseline: number
  ecePassed: boolean
  seasonsBetter: number
  seasonsTotal: number
  seasonsPassed: boolean
  /** Agregado do candidato no bloco de seleção (year <= selectionEndYear). */
  selection: ExperimentBlockMetrics
  /** Comparação pareada no bloco de validação (year > selectionEndYear). */
  validation: ForecastComparison
  passed: boolean
}

function blockMetrics(observations: readonly PredictionLike[]): ExperimentBlockMetrics {
  const metrics = evaluateForecastMetrics(observations)
  return { matches: metrics.matches, brier: metrics.brier, logLoss: metrics.logLoss }
}

/**
 * Gate P2: comparação pareada completa aceita, ECE dentro da tolerância,
 * Brier não pior em pelo menos `minSeasonsNotWorse` temporadas e ganho de Brier
 * repetido na validação (year > 2018) com IC95% do bootstrap abaixo de zero.
 */
export function evaluateExperimentGate(
  baseline: readonly AnnualBaselineObservation[],
  candidate: readonly AnnualBaselineObservation[],
  options: PairedBootstrapOptions = {},
): ExperimentGateResult {
  if (baseline.length !== candidate.length) {
    throw new Error(`Previsões pareadas com tamanhos diferentes: ${baseline.length} vs ${candidate.length}`)
  }
  for (let index = 0; index < baseline.length; index += 1) {
    const reference = baseline[index]!
    const tested = candidate[index]!
    if (reference.actual !== tested.actual) {
      throw new Error(`Previsões pareadas fora de ordem: desfecho observado difere na posição ${index}`)
    }
    if (reference.year !== tested.year) {
      throw new Error(`Previsões pareadas com anos diferentes na posição ${index}`)
    }
  }

  const comparison = pairedMetricComparison(baseline, candidate, options)
  const ece = comparison.candidate.calibration.ece
  const eceBaseline = comparison.reference.calibration.ece
  const ecePassed = ece <= eceBaseline + EXPERIMENT_GATE_RULES.eceTolerance

  const years = [...new Set(baseline.map(({ year }) => year))].sort((left, right) => left - right)
  let seasonsBetter = 0
  for (const year of years) {
    const baselineYear = baseline.filter((observation) => observation.year === year)
    const candidateYear = candidate.filter((observation) => observation.year === year)
    const baselineBrier = evaluateForecastMetrics(baselineYear).brier
    const candidateBrier = evaluateForecastMetrics(candidateYear).brier
    if (candidateBrier <= baselineBrier) seasonsBetter += 1
  }
  const seasonsTotal = years.length
  const seasonsPassed = seasonsBetter >= EXPERIMENT_GATE_RULES.minSeasonsNotWorse

  const selectionBaseline = baseline.filter(({ year }) => year <= EXPERIMENT_GATE_RULES.selectionEndYear)
  const selectionCandidate = candidate.filter(({ year }) => year <= EXPERIMENT_GATE_RULES.selectionEndYear)
  if (selectionBaseline.length !== selectionCandidate.length) {
    throw new Error('Previsões pareadas divergentes no bloco de seleção')
  }
  const selection = blockMetrics(selectionCandidate)

  const validationBaseline = baseline.filter(({ year }) => year > EXPERIMENT_GATE_RULES.selectionEndYear)
  const validationCandidate = candidate.filter(({ year }) => year > EXPERIMENT_GATE_RULES.selectionEndYear)
  const validation = pairedMetricComparison(validationBaseline, validationCandidate, options)
  const validationPassed = validation.deltaBrier < 0 && validation.brierBootstrap.upper95 < 0

  return {
    comparison,
    ece,
    eceBaseline,
    ecePassed,
    seasonsBetter,
    seasonsTotal,
    seasonsPassed,
    selection,
    validation,
    passed: comparison.accepted && ecePassed && seasonsPassed && validationPassed,
  }
}

// ---------------------------------------------------------------------------
// Infraestrutura dos runners
// ---------------------------------------------------------------------------

interface FoldScorer {
  shrinkageMatches?: number
  probabilitiesFor(match: ModelMatch): OutcomeProbabilities
}

function scoreFolds(
  folds: readonly AnnualWalkForwardFold[],
  buildScorer: (fold: AnnualWalkForwardFold) => FoldScorer,
): AnnualBaselineObservation[] {
  const observations: AnnualBaselineObservation[] = []
  for (const fold of folds) {
    const referenceProbabilities = outcomeFrequencies(fold.training)
    const scorer = buildScorer(fold)
    const shrinkageMatches = scorer.shrinkageMatches ?? fold.homeAwayShrinkageMatches
    for (const match of fold.test) {
      observations.push({
        year: fold.year,
        home: match.home,
        away: match.away,
        actual: outcomeIndexOf(match.homeGoals, match.awayGoals),
        probabilities: scorer.probabilitiesFor(match),
        shrinkageMatches,
        referenceProbabilities,
      })
    }
  }
  return observations
}

function poissonScorer(
  model: PreparedHomeAwayModel,
  rho = 0,
  shrinkageMatches?: number,
): FoldScorer {
  return {
    shrinkageMatches,
    probabilitiesFor: (match) => poissonResultProbabilities(model.expectedFor(match.home, match.away), rho),
  }
}

interface ExperimentContext {
  folds: AnnualWalkForwardFold[]
  baseline: AnnualBaselineObservation[]
}

function createExperimentContext(): ExperimentContext {
  const folds = annualWalkForwardFolds()
  return { folds, baseline: baselineAnnualForecasts(folds) }
}

interface GatedCandidate {
  gate: ExperimentGateResult
  selected: boolean
}

function compareTieValues(left: number | string, right: number | string): number {
  if (typeof left === 'number' && typeof right === 'number') return left - right
  return String(left).localeCompare(String(right))
}

function selectBySelection<T extends { selected: boolean }>(
  candidates: T[],
  selectionOf: (candidate: T) => ExperimentBlockMetrics,
  tieValue: (candidate: T) => number | string,
): T | null {
  let best: T | null = null
  for (const candidate of candidates) candidate.selected = false
  for (const candidate of candidates) {
    if (best === null) {
      best = candidate
      continue
    }
    const candidateSelection = selectionOf(candidate)
    const bestSelection = selectionOf(best)
    const brierDiff = candidateSelection.brier - bestSelection.brier
    if (brierDiff < 0) {
      best = candidate
      continue
    }
    if (brierDiff > 0) continue
    const logLossDiff = candidateSelection.logLoss - bestSelection.logLoss
    if (logLossDiff < 0) {
      best = candidate
      continue
    }
    if (logLossDiff > 0) continue
    if (compareTieValues(tieValue(candidate), tieValue(best)) < 0) best = candidate
  }
  if (best) best.selected = true
  return best
}

// ---------------------------------------------------------------------------
// E1 — decaimento temporal (half-life)
// ---------------------------------------------------------------------------

export type E1DecayAxis = 'historicalHalfLifeYears' | 'seasonHalfLifeGames' | 'seasonHalfLifeDays'

export interface E1DecayCandidate extends GatedCandidate {
  axis: E1DecayAxis
  value: number
  options: HomeAwayDecayOptions
}

export interface E1DecayResult {
  family: 'E1Decay'
  candidates: E1DecayCandidate[]
  selected: E1DecayCandidate | null
  selectedValue: number | null
}

function runE1DecayFrom(context: ExperimentContext, options: PairedBootstrapOptions): E1DecayResult {
  const definitions: { axis: E1DecayAxis; value: number; options: HomeAwayDecayOptions }[] = [
    ...[1.5, 2.5, 4, 6].map((value) => ({
      axis: 'historicalHalfLifeYears' as const,
      value,
      options: { historicalHalfLifeYears: value },
    })),
    ...[5, 10, 15, 20].map((value) => ({
      axis: 'seasonHalfLifeGames' as const,
      value,
      options: { seasonHalfLifeGames: value },
    })),
    ...[60, 120, 180].map((value) => ({
      axis: 'seasonHalfLifeDays' as const,
      value,
      options: { seasonHalfLifeDays: value },
    })),
  ]
  const candidates: E1DecayCandidate[] = definitions.map(({ axis, value, options: decayOptions }) => {
    const observations = scoreFolds(context.folds, (fold) => {
      const model = prepareHomeAwayModel(
        fold.training,
        fold.year,
        fold.homeAwayShrinkageMatches,
        decayOptions,
      )
      return poissonScorer(model)
    })
    return {
      axis,
      value,
      options: decayOptions,
      gate: evaluateExperimentGate(context.baseline, observations, options),
      selected: false,
    }
  })
  const selected = selectBySelection(candidates, (candidate) => candidate.gate.selection, (candidate) => candidate.value)
  return {
    family: 'E1Decay',
    candidates,
    selected,
    selectedValue: selected?.value ?? null,
  }
}

export function runE1Decay(options: PairedBootstrapOptions = {}): E1DecayResult {
  return runE1DecayFrom(createExperimentContext(), options)
}

// ---------------------------------------------------------------------------
// E2 — blend Elo (eloModel)
// ---------------------------------------------------------------------------

export interface E2EloCandidate extends GatedCandidate {
  alpha: number
}

export interface E2EloResult {
  family: 'E2Elo'
  candidates: E2EloCandidate[]
  selected: E2EloCandidate | null
  selectedAlpha: number | null
}

const ELO_BLEND_ALPHAS = [0.05, 0.1, 0.2, 0.3, 0.5] as const

function runE2EloFrom(context: ExperimentContext, options: PairedBootstrapOptions): E2EloResult {
  const foldData = new Map<AnnualWalkForwardFold, { model: PreparedHomeAwayModel; elo: EloTable }>()
  for (const fold of context.folds) {
    const model = prepareHomeAwayModel(fold.training, fold.year, fold.homeAwayShrinkageMatches)
    let draws = 0
    for (const match of fold.training) {
      if (match.homeGoals === match.awayGoals) draws += 1
    }
    const drawRate = fold.training.length === 0 ? 0 : draws / fold.training.length
    foldData.set(fold, { model, elo: new EloTable(fold.training, drawRate) })
  }
  const candidates: E2EloCandidate[] = ELO_BLEND_ALPHAS.map((alpha) => {
    const observations = scoreFolds(context.folds, (fold) => {
      const { model, elo } = foldData.get(fold)!
      return {
        probabilitiesFor: (match) => {
          const poisson = poissonResultProbabilities(model.expectedFor(match.home, match.away))
          const eloProbabilities = elo.resultProbabilities(match.home, match.away)
          return [
            (1 - alpha) * poisson[0] + alpha * eloProbabilities[0],
            (1 - alpha) * poisson[1] + alpha * eloProbabilities[1],
            (1 - alpha) * poisson[2] + alpha * eloProbabilities[2],
          ]
        },
      }
    })
    return {
      alpha,
      gate: evaluateExperimentGate(context.baseline, observations, options),
      selected: false,
    }
  })
  const selected = selectBySelection(candidates, (candidate) => candidate.gate.selection, (candidate) => candidate.alpha)
  return {
    family: 'E2Elo',
    candidates,
    selected,
    selectedAlpha: selected?.alpha ?? null,
  }
}

export function runE2Elo(options: PairedBootstrapOptions = {}): E2EloResult {
  return runE2EloFrom(createExperimentContext(), options)
}

// ---------------------------------------------------------------------------
// E3 — prior de recém-promovidos
// ---------------------------------------------------------------------------

export interface E3PromotedCandidate extends GatedCandidate {
  multiplier: number
  extraPriorMatches: number
  promotedMatches: number
  promotedComparison: ForecastComparison
  /** Gate comum E aceite no subconjunto de promovidos. */
  passed: boolean
}

export interface E3PromotedResult {
  family: 'E3Promoted'
  candidates: E3PromotedCandidate[]
  selected: E3PromotedCandidate | null
  selectedMultiplier: number | null
  selectedExtraPriorMatches: number | null
}

function promotedSubsetMask(folds: readonly AnnualWalkForwardFold[]): boolean[] {
  const mask: boolean[] = []
  for (const fold of folds) {
    const previousYear = fold.year - 1
    const previousClubs = new Set<string>()
    for (const match of fold.training) {
      if (match.seasonYear !== previousYear) continue
      previousClubs.add(match.home)
      previousClubs.add(match.away)
    }
    for (const match of fold.test) {
      const promoted = fold.year > 2012
        && (!previousClubs.has(match.home) || !previousClubs.has(match.away))
      mask.push(promoted)
    }
  }
  return mask
}

function runE3PromotedFrom(context: ExperimentContext, options: PairedBootstrapOptions): E3PromotedResult {
  const definitions: { multiplier: number; extraPriorMatches: number }[] = [
    ...[0.9, 0.95, 1, 1.05, 1.1].map((multiplier) => ({ multiplier, extraPriorMatches: 0 })),
    ...[10, 20].map((extraPriorMatches) => ({ multiplier: 1, extraPriorMatches })),
  ]
  const mask = promotedSubsetMask(context.folds)
  const promotedMatches = mask.filter(Boolean).length
  const baselinePromoted = context.baseline.filter((_, index) => mask[index])
  const candidates: E3PromotedCandidate[] = definitions.map(({ multiplier, extraPriorMatches }) => {
    const observations = scoreFolds(context.folds, (fold) => {
      const model = prepareHomeAwayModel(fold.training, fold.year, fold.homeAwayShrinkageMatches, {
        promotedPriorMultiplier: multiplier,
        promotedExtraPriorMatches: extraPriorMatches,
      })
      return poissonScorer(model)
    })
    const gate = evaluateExperimentGate(context.baseline, observations, options)
    const candidatePromoted = observations.filter((_, index) => mask[index])
    const promotedComparison = pairedMetricComparison(baselinePromoted, candidatePromoted, options)
    return {
      multiplier,
      extraPriorMatches,
      promotedMatches,
      promotedComparison,
      gate,
      passed: gate.passed && promotedComparison.accepted,
      selected: false,
    }
  })
  const selected = selectBySelection(candidates, (candidate) => candidate.gate.selection, (candidate) => (
    candidate.multiplier === 1 && candidate.extraPriorMatches > 0
      ? candidate.extraPriorMatches
      : candidate.multiplier
  ))
  return {
    family: 'E3Promoted',
    candidates,
    selected,
    selectedMultiplier: selected?.multiplier ?? null,
    selectedExtraPriorMatches: selected?.extraPriorMatches ?? null,
  }
}

export function runE3Promoted(options: PairedBootstrapOptions = {}): E3PromotedResult {
  return runE3PromotedFrom(createExperimentContext(), options)
}

// ---------------------------------------------------------------------------
// E4 — reajuste de SHRINKAGE_MATCHES (k) e XG_BLEND_WEIGHT
// ---------------------------------------------------------------------------

export type ShrinkageCandidateKind = 'fixed' | 'kSample' | 'kEarly'

export interface E4ShrinkageCandidate extends GatedCandidate {
  kind: ShrinkageCandidateKind
  /** k fixo quando kind='fixed'; média dos k por dobra nas políticas. */
  value: number
  /** k fixo (ou null nas políticas). */
  k: number | null
  shrinkageByYear: Record<string, number>
}

export interface E4ShrinkageResult {
  family: 'E4Shrinkage'
  candidates: E4ShrinkageCandidate[]
  selected: E4ShrinkageCandidate | null
  kSampleByYear: Record<string, number>
  kEarlyByYear: Record<string, number>
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value))
}

function shrinkagePolicyKs(
  folds: readonly AnnualWalkForwardFold[],
): { sampleByYear: Record<string, number>; earlyByYear: Record<string, number> } {
  const sampleByYear: Record<string, number> = {}
  const earlyByYear: Record<string, number> = {}
  for (const fold of folds) {
    const seasonMatches = fold.training.filter((match) => match.seasonYear === fold.year)
    const clubs = new Set<string>()
    for (const match of seasonMatches) {
      clubs.add(match.home)
      clubs.add(match.away)
    }
    const clubCount = clubs.size
    const averageHomeGames = clubCount === 0 ? 0 : seasonMatches.length / clubCount
    const averageClubGames = clubCount === 0 ? 0 : (2 * seasonMatches.length) / clubCount
    const kSample = clamp(Math.round(0.5 * averageHomeGames), 2, 30)
    const progress = averageClubGames / 38
    const kEarly = Math.max(2, Math.round(fold.homeAwayShrinkageMatches * progress))
    sampleByYear[String(fold.year)] = kSample
    earlyByYear[String(fold.year)] = kEarly
  }
  return { sampleByYear, earlyByYear }
}

function runE4ShrinkageFrom(context: ExperimentContext, options: PairedBootstrapOptions): E4ShrinkageResult {
  const { sampleByYear, earlyByYear } = shrinkagePolicyKs(context.folds)
  const definitions: { kind: ShrinkageCandidateKind; k: number | null }[] = [
    ...SHRINKAGE_CANDIDATES.map((k) => ({ kind: 'fixed' as const, k })),
    { kind: 'kSample', k: null },
    { kind: 'kEarly', k: null },
  ]
  const candidates: E4ShrinkageCandidate[] = definitions.map(({ kind, k }) => {
    const kForFold = (fold: AnnualWalkForwardFold): number => {
      if (kind === 'fixed') return k!
      if (kind === 'kSample') return sampleByYear[String(fold.year)]!
      return earlyByYear[String(fold.year)]!
    }
    const shrinkageByYear: Record<string, number> = {}
    const ks: number[] = []
    for (const fold of context.folds) {
      const usedK = kForFold(fold)
      shrinkageByYear[String(fold.year)] = usedK
      ks.push(usedK)
    }
    const observations = scoreFolds(context.folds, (fold) => {
      const usedK = kForFold(fold)
      const model = prepareHomeAwayModel(fold.training, fold.year, usedK)
      return poissonScorer(model, 0, usedK)
    })
    const value = kind === 'fixed'
      ? k!
      : (ks.length === 0 ? 0 : ks.reduce((sum, current) => sum + current, 0) / ks.length)
    return {
      kind,
      value,
      k,
      shrinkageByYear,
      gate: evaluateExperimentGate(context.baseline, observations, options),
      selected: false,
    }
  })
  const selected = selectBySelection(candidates, (candidate) => candidate.gate.selection, (candidate) => candidate.value)
  return {
    family: 'E4Shrinkage',
    candidates,
    selected,
    kSampleByYear: sampleByYear,
    kEarlyByYear: earlyByYear,
  }
}

export function runE4Shrinkage(options: PairedBootstrapOptions = {}): E4ShrinkageResult {
  return runE4ShrinkageFrom(createExperimentContext(), options)
}

export interface E4XgWeightCandidate {
  weight: number
  comparison: ForecastComparison
  accepted: boolean
  selection: ExperimentBlockMetrics
  selected: boolean
}

export interface E4XgWeightResult {
  family: 'E4XgWeight'
  productionWeight: number
  matches: number
  productionSelection: ExperimentBlockMetrics
  candidates: E4XgWeightCandidate[]
  selected: E4XgWeightCandidate | null
  selectedWeight: number | null
}

export function runE4XgWeight(options: PairedBootstrapOptions = {}): E4XgWeightResult {
  const observationsByWeight = scoreXgBlendWalkForward()
  const production = observationsByWeight.get(XG_BLEND_WEIGHT)
  if (!production) throw new Error(`Peso de produção ausente no baseline B: ${XG_BLEND_WEIGHT}`)
  const productionSelection = blockMetrics(production)
  const candidates: E4XgWeightCandidate[] = XG_BLEND_CANDIDATES
    .filter((weight) => weight !== XG_BLEND_WEIGHT)
    .map((weight) => {
      const candidate = observationsByWeight.get(weight)
      if (!candidate) throw new Error(`Peso candidato ausente no baseline B: ${weight}`)
      const comparison = pairedMetricComparison(production, candidate, options)
      const selection = blockMetrics(candidate)
      return {
        weight,
        comparison,
        accepted: comparison.accepted,
        selection,
        selected: false,
      }
    })
  const selected = selectBySelection(candidates, (candidate) => candidate.selection, (candidate) => candidate.weight)
  return {
    family: 'E4XgWeight',
    productionWeight: XG_BLEND_WEIGHT,
    matches: production.length,
    productionSelection,
    candidates,
    selected,
    selectedWeight: selected?.weight ?? null,
  }
}

// ---------------------------------------------------------------------------
// E5 — Dixon-Coles (rho) e calibração nested
// ---------------------------------------------------------------------------

export interface E5DixonColesCandidate extends GatedCandidate {
  kind: 'fixed' | 'estimated'
  rho: number | null
  rhoByYear: Record<string, number>
}

export interface E5DixonColesResult {
  family: 'E5DixonColes'
  candidates: E5DixonColesCandidate[]
  selected: E5DixonColesCandidate | null
  selectedRho: number | null
  selectedKind: 'fixed' | 'estimated' | null
}

const DIXON_COLES_RHOS = [-0.1, -0.05, 0, 0.05] as const

function runE5DixonColesFrom(context: ExperimentContext, options: PairedBootstrapOptions): E5DixonColesResult {
  const models = new Map<AnnualWalkForwardFold, PreparedHomeAwayModel>()
  for (const fold of context.folds) {
    models.set(fold, prepareHomeAwayModel(fold.training, fold.year, fold.homeAwayShrinkageMatches))
  }
  const estimatedByYear: Record<string, number> = {}
  for (const fold of context.folds) {
    estimatedByYear[String(fold.year)] = estimateDixonColesRho(
      fold.training,
      fold.year,
      fold.homeAwayShrinkageMatches,
    )
  }
  const definitions: { kind: 'fixed' | 'estimated'; rho: number | null }[] = [
    ...DIXON_COLES_RHOS.map((rho) => ({ kind: 'fixed' as const, rho })),
    { kind: 'estimated', rho: null },
  ]
  const candidates: E5DixonColesCandidate[] = definitions.map(({ kind, rho }) => {
    const rhoByYear: Record<string, number> = {}
    for (const fold of context.folds) {
      rhoByYear[String(fold.year)] = kind === 'fixed' ? rho! : estimatedByYear[String(fold.year)]!
    }
    const observations = scoreFolds(context.folds, (fold) => {
      const model = models.get(fold)!
      const usedRho = rhoByYear[String(fold.year)]!
      return poissonScorer(model, usedRho)
    })
    return {
      kind,
      rho,
      rhoByYear,
      gate: evaluateExperimentGate(context.baseline, observations, options),
      selected: false,
    }
  })
  const selected = selectBySelection(candidates, (candidate) => candidate.gate.selection, (candidate) => {
    if (candidate.kind === 'fixed') return candidate.rho ?? 0
    const values = Object.values(candidate.rhoByYear)
    return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length
  })
  return {
    family: 'E5DixonColes',
    candidates,
    selected,
    selectedRho: selected?.rho ?? null,
    selectedKind: selected?.kind ?? null,
  }
}

export function runE5DixonColes(options: PairedBootstrapOptions = {}): E5DixonColesResult {
  return runE5DixonColesFrom(createExperimentContext(), options)
}

export type CalibrationMethod = 'platt' | 'isotonic'

export interface E5CalibrationCandidate extends GatedCandidate {
  method: CalibrationMethod
  /** candidate.ece < baseline.ece (barra dupla da calibração). */
  eceStrict: boolean
  passed: boolean
  temperatureByYear: Record<string, number> | null
}

export interface E5CalibrationResult {
  family: 'E5Calibration'
  candidates: E5CalibrationCandidate[]
  selected: E5CalibrationCandidate | null
}

function runE5CalibrationFrom(context: ExperimentContext, options: PairedBootstrapOptions): E5CalibrationResult {
  const platt = nestedTemperatureCalibration(context.baseline)
  const isotonic = nestedIsotonicCalibration(context.baseline)
  const definitions: { method: CalibrationMethod; observations: AnnualBaselineObservation[]; temperatureByYear: Record<string, number> | null }[] = [
    { method: 'platt', observations: platt.observations, temperatureByYear: platt.temperatureByYear },
    { method: 'isotonic', observations: isotonic, temperatureByYear: null },
  ]
  const candidates: E5CalibrationCandidate[] = definitions.map(({ method, observations, temperatureByYear }) => {
    const gate = evaluateExperimentGate(context.baseline, observations, options)
    const eceStrict = gate.ece < gate.eceBaseline
    return {
      method,
      gate,
      eceStrict,
      passed: gate.passed && eceStrict,
      temperatureByYear,
      selected: false,
    }
  })
  const selected = selectBySelection(candidates, (candidate) => candidate.gate.selection, (candidate) => candidate.method)
  return { family: 'E5Calibration', candidates, selected }
}

export function runE5Calibration(options: PairedBootstrapOptions = {}): E5CalibrationResult {
  return runE5CalibrationFrom(createExperimentContext(), options)
}

// ---------------------------------------------------------------------------
// Agregado
// ---------------------------------------------------------------------------

export interface PredictionExperimentsResult {
  gateRules: typeof EXPERIMENT_GATE_RULES
  e1Decay: E1DecayResult
  e2Elo: E2EloResult
  e3Promoted: E3PromotedResult
  e4Shrinkage: E4ShrinkageResult
  e4XgWeight: E4XgWeightResult
  e5DixonColes: E5DixonColesResult
  e5Calibration: E5CalibrationResult
}

export function runPredictionExperiments(options: PairedBootstrapOptions = {}): PredictionExperimentsResult {
  const context = createExperimentContext()
  return {
    gateRules: EXPERIMENT_GATE_RULES,
    e1Decay: runE1DecayFrom(context, options),
    e2Elo: runE2EloFrom(context, options),
    e3Promoted: runE3PromotedFrom(context, options),
    e4Shrinkage: runE4ShrinkageFrom(context, options),
    e4XgWeight: runE4XgWeight(options),
    e5DixonColes: runE5DixonColesFrom(context, options),
    e5Calibration: runE5CalibrationFrom(context, options),
  }
}
