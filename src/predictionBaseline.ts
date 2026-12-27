/**
 * Baseline de previsões (P1) — Brier H/E/F, log-loss e calibração (reliability)
 * do backtest walk-forward existente, mais o comparador pareado (bootstrap com
 * semente fixa) que os experimentos P2 precisam para reivindicar melhoria.
 *
 * Regra deste módulo: **não define λ nem toca no modelo**. Ele apenas consome as
 * mesmas dobras e o mesmo caminho de previsão de `modelBacktest.ts`
 * (`annualWalkForwardFolds` reusa o k walk-forward de `runFeatureBacktest`;
 * `xgBlendWalkForwardFolds` é a mesma dobra da ablação xG × gols) e mede.
 * Toda pontuação é determinística: os placares e as probabilidades de Poisson
 * são exatos, e a única aleatoriedade (o bootstrap pareado) usa seed fixa de
 * `projectionConfig.ts`.
 */

import {
  BACKTEST_CUTOFF,
  BASELINE_BOOTSTRAP_RESAMPLES,
  BASELINE_BOOTSTRAP_SEED,
  XG_BLEND_CANDIDATES,
  XG_BLEND_WEIGHT,
} from './projectionConfig'
import {
  historicalModelMatches,
  historicalSeasonModelMatches,
  runFeatureBacktest,
  xgBlendWalkForwardFolds,
  type XgBlendFold,
} from './modelBacktest'
import {
  blendExpectedGoals,
  expectedGoalsForVariant,
  expectedGoalsFromXg,
  poissonResultProbabilities,
  type ExpectedGoals,
  type ModelMatch,
} from './matchModel'
import { modelableHistoricalSeasons } from './historicalSeasons'
import { splitWalkForwardByKickoff } from './chronology'

/** Piso numérico do log-loss para uma probabilidade prevista igual a zero. */
export const LOG_LOSS_EPSILON = 1e-15
/** Número de bins de largura igual em [0, 1] para a curva de confiabilidade. */
export const RELIABILITY_BIN_COUNT = 10

/** Índice do desfecho: 0 = vitória do mandante, 1 = empate, 2 = vitória do visitante. */
export type OutcomeIndex = 0 | 1 | 2
/** Probabilidades previstas na ordem (mandante, empate, visitante). */
export type OutcomeProbabilities = readonly [number, number, number]

/** Mínimo que qualquer pontuação precisa: o desfecho observado e o vetor H/E/F. */
export interface PredictionLike {
  actual: OutcomeIndex
  probabilities: OutcomeProbabilities
}

export function outcomeIndexOf(homeGoals: number, awayGoals: number): OutcomeIndex {
  if (homeGoals > awayGoals) return 0
  if (homeGoals === awayGoals) return 1
  return 2
}

/** Brier multiclasse H/E/F (soma das três classes; 0 é perfeito, 2 é o pior). */
export function brierScore(probabilities: OutcomeProbabilities, actual: OutcomeIndex): number {
  return probabilities.reduce((sum, probability, index) => sum + (probability - Number(index === actual)) ** 2, 0)
}

/** Componentes do Brier por desfecho (mandante, empate, visitante). */
export function brierComponents(probabilities: OutcomeProbabilities, actual: OutcomeIndex): [number, number, number] {
  return [
    (probabilities[0] - Number(actual === 0)) ** 2,
    (probabilities[1] - Number(actual === 1)) ** 2,
    (probabilities[2] - Number(actual === 2)) ** 2,
  ]
}

/** Log-loss do desfecho observado: −ln p(observado), com p limitado a [ε, 1]. */
export function logLossScore(
  probabilities: OutcomeProbabilities,
  actual: OutcomeIndex,
  epsilon = LOG_LOSS_EPSILON,
): number {
  const probability = Math.min(1, Math.max(epsilon, probabilities[actual] ?? 0))
  const loss = -Math.log(probability)
  // Evita -0 quando a probabilidade é 1.
  return loss === 0 ? 0 : loss
}

export interface ReliabilityBin {
  /** Limite inferior do bin (inclusivo). */
  lower: number
  /** Limite superior do bin (exclusivo, exceto o último). */
  upper: number
  /** Pares (jogo, desfecho) cuja probabilidade prevista caiu no bin. */
  samples: number
  meanPredicted: number
  observedFrequency: number
  /** observedFrequency − meanPredicted (positivo = subconfiante). */
  gap: number
  /** Peso do bin no ECE: samples / total. */
  weight: number
}

export interface ReliabilityTable {
  /** Só bins com amostra (bins vazios são omitidos). */
  bins: ReliabilityBin[]
  samples: number
  ece: number
}

interface ReliabilityBucket {
  samples: number
  predictedSum: number
  observedSum: number
}

function addToBucket(buckets: readonly ReliabilityBucket[], predicted: number, observed: number, binCount: number): void {
  const bucket = buckets[Math.min(binCount - 1, Math.floor(predicted * binCount))]!
  bucket.samples += 1
  bucket.predictedSum += predicted
  bucket.observedSum += observed
}

function clampProbability(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function normalizedBins(buckets: readonly ReliabilityBucket[], binCount: number): ReliabilityBin[] {
  const total = buckets.reduce((sum, bucket) => sum + bucket.samples, 0)
  const bins: ReliabilityBin[] = []
  for (let index = 0; index < binCount; index += 1) {
    const bucket = buckets[index]!
    if (bucket.samples === 0) continue
    const meanPredicted = bucket.predictedSum / bucket.samples
    const observedFrequency = bucket.observedSum / bucket.samples
    bins.push({
      lower: index / binCount,
      upper: (index + 1) / binCount,
      samples: bucket.samples,
      meanPredicted,
      observedFrequency,
      gap: observedFrequency - meanPredicted,
      weight: total === 0 ? 0 : bucket.samples / total,
    })
  }
  return bins
}

function expectedCalibrationError(bins: readonly ReliabilityBin[]): number {
  return bins.reduce((sum, bin) => sum + bin.weight * Math.abs(bin.gap), 0)
}

/**
 * Curva de confiabilidade (reliability) multiclasse: empilha todos os pares
 * (jogo, desfecho) — para cada jogo, as três probabilidades previstas contra o
 * indicador 1{desfecho aconteceu}. Bins de largura igual em [0, 1].
 */
export function reliabilityTable(
  predictions: readonly PredictionLike[],
  binCount = RELIABILITY_BIN_COUNT,
): ReliabilityTable {
  if (!Number.isInteger(binCount) || binCount < 1) throw new Error(`Número de bins inválido: ${binCount}`)
  const buckets: ReliabilityBucket[] = Array.from({ length: binCount }, () => ({ samples: 0, predictedSum: 0, observedSum: 0 }))
  for (const prediction of predictions) {
    for (let outcome = 0; outcome < 3; outcome += 1) {
      const predicted = clampProbability(prediction.probabilities[outcome] ?? 0)
      addToBucket(buckets, predicted, Number(prediction.actual === outcome), binCount)
    }
  }
  const bins = normalizedBins(buckets, binCount)
  return {
    bins,
    samples: bins.reduce((sum, bin) => sum + bin.samples, 0),
    ece: expectedCalibrationError(bins),
  }
}

/** ECE de um único desfecho (só os pares daquele desfecho entram nos bins). */
export function outcomeCalibrationError(
  predictions: readonly PredictionLike[],
  outcome: OutcomeIndex,
  binCount = RELIABILITY_BIN_COUNT,
): number {
  if (!Number.isInteger(binCount) || binCount < 1) throw new Error(`Número de bins inválido: ${binCount}`)
  if (predictions.length === 0) return 0
  const buckets: ReliabilityBucket[] = Array.from({ length: binCount }, () => ({ samples: 0, predictedSum: 0, observedSum: 0 }))
  for (const prediction of predictions) {
    const predicted = clampProbability(prediction.probabilities[outcome] ?? 0)
    addToBucket(buckets, predicted, Number(prediction.actual === outcome), binCount)
  }
  return expectedCalibrationError(normalizedBins(buckets, binCount))
}

export interface ForecastCalibration {
  /** ECE multiclasse (todos os pares jogo × desfecho). */
  ece: number
  /** ECE por desfecho. */
  byOutcome: { home: number; draw: number; away: number }
  reliability: ReliabilityTable
}

export interface ForecastMetrics {
  matches: number
  /** Brier multiclasse H/E/F (menor é melhor). */
  brier: number
  /** Componentes do Brier por desfecho (a soma é o Brier). */
  brierByOutcome: { home: number; draw: number; away: number }
  logLoss: number
  calibration: ForecastCalibration
}

/** Agrega Brier H/E/F, log-loss e calibração de um conjunto de previsões (fold vazio → zeros, nunca NaN). */
export function evaluateForecastMetrics(predictions: readonly PredictionLike[]): ForecastMetrics {
  const matches = predictions.length
  let brierSum = 0
  const components: [number, number, number] = [0, 0, 0]
  let logLossSum = 0
  for (const prediction of predictions) {
    brierSum += brierScore(prediction.probabilities, prediction.actual)
    const parts = brierComponents(prediction.probabilities, prediction.actual)
    components[0] += parts[0]
    components[1] += parts[1]
    components[2] += parts[2]
    logLossSum += logLossScore(prediction.probabilities, prediction.actual)
  }
  const reliability = reliabilityTable(predictions)
  return {
    matches,
    brier: matches === 0 ? 0 : brierSum / matches,
    brierByOutcome: {
      home: matches === 0 ? 0 : components[0] / matches,
      draw: matches === 0 ? 0 : components[1] / matches,
      away: matches === 0 ? 0 : components[2] / matches,
    },
    logLoss: matches === 0 ? 0 : logLossSum / matches,
    calibration: {
      ece: reliability.ece,
      byOutcome: {
        home: outcomeCalibrationError(predictions, 0),
        draw: outcomeCalibrationError(predictions, 1),
        away: outcomeCalibrationError(predictions, 2),
      },
      reliability,
    },
  }
}

/** Brier por partida (para o bootstrap pareado). */
export function brierScoreSeries(predictions: readonly PredictionLike[]): number[] {
  return predictions.map(({ probabilities, actual }) => brierScore(probabilities, actual))
}

/** Log-loss por partida (para o bootstrap pareado). */
export function logLossScoreSeries(predictions: readonly PredictionLike[]): number[] {
  return predictions.map(({ probabilities, actual }) => logLossScore(probabilities, actual))
}

// ---------------------------------------------------------------------------
// Bootstrap pareado determinístico (semente fixa)
// ---------------------------------------------------------------------------

/** PRNG xorshift32 com a mesma mecânica do `createRandom` da projeção. */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0
  if (state === 0) state = 0x6d2b79f5
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4_294_967_296
  }
}

export interface PairedBootstrapOptions {
  /** Default: `BASELINE_BOOTSTRAP_SEED` (projectionConfig.ts). */
  seed?: number
  /** Default: `BASELINE_BOOTSTRAP_RESAMPLES` (projectionConfig.ts). */
  resamples?: number
}

export interface PairedBootstrapResult {
  matches: number
  resamples: number
  seed: number
  /** Média pareada (candidato − referência); negativa ⇒ candidato melhor. */
  delta: number
  lower95: number
  upper95: number
  /** Fração das reamostragens com delta < 0. */
  probabilityBetter: number
}

function percentile(sorted: readonly number[], quantile: number): number {
  if (sorted.length === 0) return 0
  const position = quantile * (sorted.length - 1)
  const lowIndex = Math.floor(position)
  const highIndex = Math.ceil(position)
  if (lowIndex === highIndex) return sorted[lowIndex]!
  const fraction = position - lowIndex
  return sorted[lowIndex]! * (1 - fraction) + sorted[highIndex]! * fraction
}

/**
 * Bootstrap pareado sobre as perdas por partida (menor é melhor): reamostra
 * partidas com reposição, recalcula a média de (candidato − referência) e
 * devolve IC95% percentílico. Determinístico pela semente.
 */
export function pairedBootstrapDelta(
  referenceScores: readonly number[],
  candidateScores: readonly number[],
  options: PairedBootstrapOptions = {},
): PairedBootstrapResult {
  if (referenceScores.length !== candidateScores.length) {
    throw new Error(`Séries pareadas com tamanhos diferentes: ${referenceScores.length} vs ${candidateScores.length}`)
  }
  const seed = options.seed ?? BASELINE_BOOTSTRAP_SEED
  const resamples = options.resamples ?? BASELINE_BOOTSTRAP_RESAMPLES
  if (!Number.isInteger(resamples) || resamples < 1) throw new Error(`Número de reamostragens inválido: ${resamples}`)
  const deltas = referenceScores.map((reference, index) => candidateScores[index]! - reference)
  const matches = deltas.length
  if (matches === 0) {
    return { matches: 0, resamples, seed, delta: 0, lower95: 0, upper95: 0, probabilityBetter: 0 }
  }
  const delta = deltas.reduce((sum, value) => sum + value, 0) / matches
  const random = createSeededRandom(seed)
  const means = new Array<number>(resamples)
  let better = 0
  for (let resample = 0; resample < resamples; resample += 1) {
    let sum = 0
    for (let draw = 0; draw < matches; draw += 1) {
      sum += deltas[Math.floor(random() * matches)]!
    }
    const mean = sum / matches
    means[resample] = mean
    if (mean < 0) better += 1
  }
  means.sort((left, right) => left - right)
  return {
    matches,
    resamples,
    seed,
    delta,
    lower95: percentile(means, 0.025),
    upper95: percentile(means, 0.975),
    probabilityBetter: better / resamples,
  }
}

export interface ForecastComparison {
  reference: ForecastMetrics
  candidate: ForecastMetrics
  deltaBrier: number
  deltaLogLoss: number
  brierBootstrap: PairedBootstrapResult
  logLossBootstrap: PairedBootstrapResult
  /**
   * Critério de aceite P2: Brier E log-loss menores que a referência e o IC95%
   * do bootstrap pareado inteiramente abaixo de zero nos dois critérios.
   */
  accepted: boolean
}

/**
 * Compara duas previsões para os MESMOS jogos na mesma ordem. O bootstrap é
 * pareado por partida — é isso que mede se a diferença é maior que o ruído.
 */
export function pairedMetricComparison(
  reference: readonly PredictionLike[],
  candidate: readonly PredictionLike[],
  options: PairedBootstrapOptions = {},
): ForecastComparison {
  if (reference.length !== candidate.length) {
    throw new Error(`Previsões pareadas com tamanhos diferentes: ${reference.length} vs ${candidate.length}`)
  }
  for (let index = 0; index < reference.length; index += 1) {
    if (reference[index]!.actual !== candidate[index]!.actual) {
      throw new Error(`Previsões pareadas fora de ordem: desfecho observado difere na posição ${index}`)
    }
  }
  const referenceMetrics = evaluateForecastMetrics(reference)
  const candidateMetrics = evaluateForecastMetrics(candidate)
  const brierBootstrap = pairedBootstrapDelta(brierScoreSeries(reference), brierScoreSeries(candidate), options)
  const logLossBootstrap = pairedBootstrapDelta(logLossScoreSeries(reference), logLossScoreSeries(candidate), options)
  return {
    reference: referenceMetrics,
    candidate: candidateMetrics,
    deltaBrier: candidateMetrics.brier - referenceMetrics.brier,
    deltaLogLoss: candidateMetrics.logLoss - referenceMetrics.logLoss,
    brierBootstrap,
    logLossBootstrap,
    accepted: brierBootstrap.upper95 < 0 && logLossBootstrap.upper95 < 0,
  }
}

// ---------------------------------------------------------------------------
// Baseline A — walk-forward anual (2012–2025), produção casa/fora
// ---------------------------------------------------------------------------

export interface AnnualWalkForwardFold {
  year: number
  /** Temporadas anteriores + os primeiros `BACKTEST_CUTOFF` jogos da temporada (kickoffs empatados nunca separados). */
  training: readonly ModelMatch[]
  test: readonly ModelMatch[]
  /** k casa/fora escolhido só com temporadas anteriores (mesma política de `runFeatureBacktest`). */
  homeAwayShrinkageMatches: number
}

/**
 * Dobras anuais do walk-forward existente, com o k de cada temporada vindo do
 * próprio `runFeatureBacktest` (não há segunda política de seleção). É a base
 * para qualquer experimento P2: troque apenas a função de previsão.
 */
export function annualWalkForwardFolds(): AnnualWalkForwardFold[] {
  const feature = runFeatureBacktest()
  const shrinkageByYear = new Map(feature.seasons.map(({ year, homeAwayShrinkageMatches }) => [year, homeAwayShrinkageMatches]))
  const allHistorical = historicalModelMatches()
  return modelableHistoricalSeasons.map((season) => {
    const homeAwayShrinkageMatches = shrinkageByYear.get(season.year)
    if (homeAwayShrinkageMatches === undefined) throw new Error(`Sem k walk-forward para a temporada ${season.year}`)
    const { training: cutoff, test } = splitWalkForwardByKickoff(historicalSeasonModelMatches(season), BACKTEST_CUTOFF)
    const prior = allHistorical.filter(({ seasonYear }) => seasonYear < season.year)
    return {
      year: season.year,
      training: [...prior, ...cutoff],
      test,
      homeAwayShrinkageMatches,
    }
  })
}

/** Frequências H/E/F do treino da dobra — a referência empírica ("baseline" do backtest). */
export function outcomeFrequencies(matches: readonly Pick<ModelMatch, 'homeGoals' | 'awayGoals'>[]): OutcomeProbabilities {
  const counts: [number, number, number] = [0, 0, 0]
  for (const match of matches) counts[outcomeIndexOf(match.homeGoals, match.awayGoals)] += 1
  if (matches.length === 0) return [1 / 3, 1 / 3, 1 / 3]
  return [counts[0] / matches.length, counts[1] / matches.length, counts[2] / matches.length]
}

export interface AnnualBaselineObservation extends PredictionLike {
  year: number
  home: string
  away: string
  /** k de encolhimento aplicado na dobra. */
  shrinkageMatches: number
  /** Frequências H/E/F do treino da dobra (referência empírica pareada). */
  referenceProbabilities: OutcomeProbabilities
}

export type AnnualForecastFunction = (match: ModelMatch, fold: AnnualWalkForwardFold) => ExpectedGoals

/**
 * Projeta λ sobre as dobras anuais e converte em H/E/F via Poisson puro
 * (ρ = 0, o mesmo de produção). Experimentos P2 trocam apenas `forecast`.
 */
export function scoreAnnualWalkForward(
  forecast: AnnualForecastFunction,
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
        probabilities: poissonResultProbabilities(forecast(match, fold)),
        shrinkageMatches: fold.homeAwayShrinkageMatches,
        referenceProbabilities,
      })
    }
  }
  return observations
}

/** Previsão de produção sobre o walk-forward anual: variante casa/fora com k walk-forward, sem xG/DC. */
export function baselineAnnualForecasts(
  folds: readonly AnnualWalkForwardFold[] = annualWalkForwardFolds(),
): AnnualBaselineObservation[] {
  return scoreAnnualWalkForward(
    (match, fold) => expectedGoalsForVariant(
      match.home,
      match.away,
      fold.training,
      fold.year,
      'home-away',
      fold.homeAwayShrinkageMatches,
    ),
    folds,
  )
}

export interface AnnualBaselineSeason {
  year: number
  matches: number
  trainingMatches: number
  shrinkageMatches: number
  metrics: ForecastMetrics
  reference: ForecastMetrics
}

export interface AnnualBaselineSummary {
  protocol: 'annual-walk-forward'
  variant: 'home-away'
  cutoffMatches: number
  matches: number
  /** k walk-forward da última temporada — o mesmo `productionShrinkageMatches` do backtest. */
  productionShrinkageMatches: number
  metrics: ForecastMetrics
  reference: ForecastMetrics
  /** Modelo de produção contra a referência de frequências do treino (bootstrap pareado). */
  vsReference: ForecastComparison
  seasons: AnnualBaselineSeason[]
}

function referencePredictions(observations: readonly AnnualBaselineObservation[]): PredictionLike[] {
  return observations.map(({ actual, referenceProbabilities }) => ({ actual, probabilities: referenceProbabilities }))
}

export function summarizeAnnualBaseline(
  folds: readonly AnnualWalkForwardFold[],
  forecasts: readonly AnnualBaselineObservation[],
  options: PairedBootstrapOptions = {},
): AnnualBaselineSummary {
  const seasons: AnnualBaselineSeason[] = folds.map((fold) => {
    const inFold = forecasts.filter(({ year }) => year === fold.year)
    return {
      year: fold.year,
      matches: inFold.length,
      trainingMatches: fold.training.length,
      shrinkageMatches: fold.homeAwayShrinkageMatches,
      metrics: evaluateForecastMetrics(inFold),
      reference: evaluateForecastMetrics(referencePredictions(inFold)),
    }
  })
  const reference = referencePredictions(forecasts)
  const metrics = evaluateForecastMetrics(forecasts)
  return {
    protocol: 'annual-walk-forward',
    variant: 'home-away',
    cutoffMatches: BACKTEST_CUTOFF,
    matches: metrics.matches,
    productionShrinkageMatches: folds[folds.length - 1]?.homeAwayShrinkageMatches ?? 0,
    metrics,
    reference: evaluateForecastMetrics(reference),
    vsReference: pairedMetricComparison(reference, forecasts, options),
    seasons,
  }
}

/** Baseline anual completo: dobras do walk-forward existente + métricas + comparação com a referência. */
export function runAnnualBaseline(options: PairedBootstrapOptions = {}): AnnualBaselineSummary {
  const folds = annualWalkForwardFolds()
  return summarizeAnnualBaseline(folds, baselineAnnualForecasts(folds), options)
}

// ---------------------------------------------------------------------------
// Baseline B — walk-forward por rodada de 2026 (blend xG × gols)
// ---------------------------------------------------------------------------

export interface XgBlendObservation extends PredictionLike {
  round: number
  home: string
  away: string
  weight: number
}

/**
 * Projeta os candidatos de peso do blend xG sobre as dobras por rodada de 2026
 * (a mesma dobra de `runXgBlendAblation`). λ em gols e em xG são calculados uma
 * vez por partida; só o blend e a Poisson variam por peso — idêntico ao
 * `scoreRound` da ablação existente.
 */
export function scoreXgBlendWalkForward(
  folds: readonly XgBlendFold[] = xgBlendWalkForwardFolds().folds,
  shrinkageMatches: number = runFeatureBacktest().productionShrinkageMatches,
  weights: readonly number[] = XG_BLEND_CANDIDATES,
): Map<number, XgBlendObservation[]> {
  const byWeight = new Map<number, XgBlendObservation[]>(weights.map((weight) => [weight, []]))
  for (const fold of folds) {
    const prepared = fold.test.map((match) => ({
      match,
      goalsExpected: expectedGoalsForVariant(match.home, match.away, fold.trainingGoals, 2026, 'home-away', shrinkageMatches),
      xgExpected: fold.trainingXg.length > 0
        ? expectedGoalsFromXg(match.home, match.away, fold.trainingXg, shrinkageMatches)
        : null,
    }))
    for (const weight of weights) {
      const observations = byWeight.get(weight)!
      for (const { match, goalsExpected, xgExpected } of prepared) {
        const expected = weight > 0 && xgExpected ? blendExpectedGoals(goalsExpected, xgExpected, weight) : goalsExpected
        observations.push({
          round: fold.round,
          home: match.home,
          away: match.away,
          weight,
          actual: outcomeIndexOf(match.homeGoals, match.awayGoals),
          probabilities: poissonResultProbabilities(expected),
        })
      }
    }
  }
  return byWeight
}

export interface XgBlendBaselineRound {
  round: number
  matches: number
  metricsByWeight: ReadonlyMap<number, ForecastMetrics>
}

export interface XgBlendBaselineSummary {
  protocol: 'xg-blend-round-walk-forward'
  matches: number
  coveredMatches: number
  unmatchedMatches: number
  eligible: boolean
  /** Peso fixo de produção (`XG_BLEND_WEIGHT`). */
  productionWeight: number
  productionShrinkageMatches: number
  /** Peso com menor Brier neste walk-forward (não é automaticamente o de produção). */
  bestWeight: number
  metricsByWeight: ReadonlyMap<number, ForecastMetrics>
  /** Peso de produção contra o modelo só em gols (w = 0), com bootstrap pareado. */
  productionVsGoalsOnly: ForecastComparison
  rounds: XgBlendBaselineRound[]
}

/** Baseline por rodada de 2026: métricas por peso candidato e comparação do peso de produção com w = 0. */
export function runXgBlendBaseline(options: PairedBootstrapOptions = {}): XgBlendBaselineSummary {
  const { folds, coveredMatches, unmatchedMatches, eligible } = xgBlendWalkForwardFolds()
  const productionShrinkageMatches = runFeatureBacktest().productionShrinkageMatches
  const observationsByWeight = scoreXgBlendWalkForward(folds, productionShrinkageMatches)
  const metricsByWeight = new Map<number, ForecastMetrics>()
  for (const [weight, observations] of observationsByWeight) {
    metricsByWeight.set(weight, evaluateForecastMetrics(observations))
  }
  const matches = folds.reduce((sum, fold) => sum + fold.test.length, 0)
  const goalsOnly = observationsByWeight.get(0)
  const production = observationsByWeight.get(XG_BLEND_WEIGHT)
  if (!goalsOnly || !production) {
    throw new Error(`Candidatos do blend precisam conter w=0 e o peso de produção w=${XG_BLEND_WEIGHT}`)
  }
  const bestWeight = XG_BLEND_CANDIDATES.reduce((best, weight) => {
    const brier = metricsByWeight.get(weight)?.brier ?? Number.POSITIVE_INFINITY
    return brier < (metricsByWeight.get(best)?.brier ?? Number.POSITIVE_INFINITY) ? weight : best
  }, XG_BLEND_CANDIDATES[0]!)
  const rounds: XgBlendBaselineRound[] = folds.map((fold) => ({
    round: fold.round,
    matches: fold.test.length,
    metricsByWeight: new Map([...observationsByWeight.entries()].map(([weight, observations]) => [
      weight,
      evaluateForecastMetrics(observations.filter(({ round }) => round === fold.round)),
    ])),
  }))
  return {
    protocol: 'xg-blend-round-walk-forward',
    matches,
    coveredMatches,
    unmatchedMatches,
    eligible,
    productionWeight: XG_BLEND_WEIGHT,
    productionShrinkageMatches,
    bestWeight,
    metricsByWeight,
    productionVsGoalsOnly: pairedMetricComparison(goalsOnly, production, options),
    rounds,
  }
}
