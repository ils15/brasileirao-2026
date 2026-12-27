import { describe, expect, it } from 'vitest'
import { runFeatureBacktest, runXgBlendAblation, xgBlendWalkForwardFolds } from './modelBacktest'
import { expectedGoalsForVariant } from './matchModel'
import {
  annualWalkForwardFolds,
  baselineAnnualForecasts,
  brierComponents,
  brierScore,
  evaluateForecastMetrics,
  logLossScore,
  LOG_LOSS_EPSILON,
  outcomeIndexOf,
  pairedBootstrapDelta,
  pairedMetricComparison,
  reliabilityTable,
  runAnnualBaseline,
  runXgBlendBaseline,
  scoreAnnualWalkForward,
  scoreXgBlendWalkForward,
  outcomeFrequencies,
  type PredictionLike,
} from './predictionBaseline'
import {
  BACKTEST_CUTOFF,
  BASELINE_BOOTSTRAP_RESAMPLES,
  BASELINE_BOOTSTRAP_SEED,
  SHRINKAGE_CANDIDATES,
  XG_BLEND_CANDIDATES,
  XG_BLEND_WEIGHT,
} from './projectionConfig'

const perfect: PredictionLike = { actual: 0, probabilities: [1, 0, 0] }
const fixture: PredictionLike[] = [
  { actual: 0, probabilities: [0.5, 0.3, 0.2] },
  { actual: 1, probabilities: [0.3, 0.4, 0.3] },
  { actual: 2, probabilities: [0.2, 0.3, 0.5] },
]

describe('métricas de previsão (Brier H/E/F, log-loss, reliability)', () => {
  it('Brier e componentes: previsão perfeita zera; troca de classes custa 2; componentes somam o Brier', () => {
    expect(outcomeIndexOf(2, 1)).toBe(0)
    expect(outcomeIndexOf(1, 1)).toBe(1)
    expect(outcomeIndexOf(0, 2)).toBe(2)
    expect(brierScore(perfect.probabilities, 0)).toBe(0)
    expect(brierScore([0, 1, 0], 0)).toBe(2)
    for (const prediction of fixture) {
      const parts = brierComponents(prediction.probabilities, prediction.actual)
      expect(parts.reduce((sum, part) => sum + part, 0)).toBeCloseTo(brierScore(prediction.probabilities, prediction.actual), 12)
      expect(parts.every((part) => part >= 0)).toBe(true)
    }
  })

  it('log-loss: perfeito zera e probabilidade zero é limitada pelo piso ε (sem Infinity/NaN)', () => {
    expect(logLossScore(perfect.probabilities, 0)).toBe(0)
    expect(logLossScore([0, 1, 0], 0)).toBeCloseTo(-Math.log(LOG_LOSS_EPSILON), 12)
    expect(Number.isFinite(logLossScore([0, 1, 0], 0))).toBe(true)
    expect(LOG_LOSS_EPSILON).toBeGreaterThan(0)
    expect(LOG_LOSS_EPSILON).toBeLessThan(1e-12)
  })

  it('reliability empilha pares jogo × desfecho em bins de largura igual e calcula o ECE', () => {
    // Fixture (9 pares): 0,5 → 2× com acerto (gap 0,5); 0,4 → 1× com acerto
    // (gap 0,6); 0,3 → 4× sem acerto (gap 0,3); 0,2 → 2× sem acerto (gap 0,2).
    // ECE = (1 + 0,6 + 1,2 + 0,4) / 9 = 3,2 / 9.
    const table = reliabilityTable(fixture)
    expect(table.samples).toBe(fixture.length * 3)
    expect(table.bins.every((bin) => bin.samples > 0 && bin.upper > bin.lower)).toBe(true)
    expect(table.bins.reduce((sum, bin) => sum + bin.samples, 0)).toBe(table.samples)
    expect(table.bins.reduce((sum, bin) => sum + bin.weight, 0)).toBeCloseTo(1, 12)
    for (const bin of table.bins) {
      expect(bin.gap).toBeCloseTo(bin.observedFrequency - bin.meanPredicted, 12)
    }
    expect(table.ece).toBeCloseTo((1 + 0.6 + 1.2 + 0.4) / 9, 12)
    expect(() => reliabilityTable(fixture, 0)).toThrow()
  })

  it('agrega Brier por desfecho, log-loss e calibração por desfecho; fold vazio devolve zeros', () => {
    const metrics = evaluateForecastMetrics(fixture)
    expect(metrics.matches).toBe(fixture.length)
    const expectedBrier = fixture.reduce((sum, { probabilities, actual }) => sum + brierScore(probabilities, actual), 0) / fixture.length
    const expectedLogLoss = fixture.reduce((sum, { probabilities, actual }) => sum + logLossScore(probabilities, actual), 0) / fixture.length
    expect(metrics.brier).toBeCloseTo(expectedBrier, 12)
    expect(metrics.logLoss).toBeCloseTo(expectedLogLoss, 12)
    expect(metrics.brierByOutcome.home + metrics.brierByOutcome.draw + metrics.brierByOutcome.away).toBeCloseTo(metrics.brier, 12)
    expect(metrics.calibration.ece).toBeCloseTo(reliabilityTable(fixture).ece, 12)
    expect(metrics.calibration.reliability.samples).toBe(metrics.matches * 3)
    for (const ece of Object.values(metrics.calibration.byOutcome)) {
      expect(ece).toBeGreaterThanOrEqual(0)
      expect(ece).toBeLessThanOrEqual(1)
    }

    const empty = evaluateForecastMetrics([])
    expect(empty.matches).toBe(0)
    expect(empty.brier).toBe(0)
    expect(empty.logLoss).toBe(0)
    expect(empty.calibration.ece).toBe(0)
    expect(empty.calibration.reliability.bins).toEqual([])
    expect(Number.isFinite(empty.brier)).toBe(true)
  })
})

describe('comparador pareado (bootstrap com semente fixa)', () => {
  it('é determinístico pela semente e zera quando candidato e referência são idênticos', () => {
    const reference = fixture.map(({ probabilities, actual }) => brierScore(probabilities, actual))
    const candidate = fixture.map(({ actual }) => brierScore([0.6, 0.2, 0.2], actual))
    const first = pairedBootstrapDelta(reference, candidate, { resamples: 200 })
    const second = pairedBootstrapDelta(reference, candidate, { resamples: 200 })
    expect(second).toEqual(first)
    expect(first.seed).toBe(BASELINE_BOOTSTRAP_SEED)
    expect(first.matches).toBe(fixture.length)
    expect(first.delta).toBeCloseTo(candidate.reduce((sum, value, index) => sum + value - reference[index]!, 0) / fixture.length, 12)
    expect(first.lower95).toBeLessThanOrEqual(first.upper95)
    expect(first.probabilityBetter).toBeGreaterThanOrEqual(0)
    expect(first.probabilityBetter).toBeLessThanOrEqual(1)

    const otherSeed = pairedBootstrapDelta(reference, candidate, { resamples: 200, seed: 7 })
    expect(otherSeed.seed).toBe(7)
    expect(otherSeed.delta).toBeCloseTo(first.delta, 12)
    expect(otherSeed.lower95).not.toBe(first.lower95)

    const identical = pairedBootstrapDelta(reference, reference, { resamples: 100 })
    expect(identical.delta).toBe(0)
    expect(identical.lower95).toBe(0)
    expect(identical.upper95).toBe(0)
    expect(identical.probabilityBetter).toBe(0)
  })

  it('candidato estritamente melhor em todos os jogos tem IC95% inteiramente abaixo de zero', () => {
    const reference = fixture.map(() => 0.5)
    const candidate = fixture.map(() => 0.4)
    const result = pairedBootstrapDelta(reference, candidate, { resamples: 100 })
    expect(result.delta).toBeCloseTo(-0.1, 12)
    expect(result.upper95).toBeCloseTo(-0.1, 12)
    expect(result.lower95).toBeCloseTo(-0.1, 12)
    expect(result.probabilityBetter).toBe(1)
  })

  it('rejeita séries pareadas com tamanho ou desfecho divergentes e reamostragem inválida', () => {
    expect(() => pairedBootstrapDelta([1], [])).toThrow()
    expect(() => pairedBootstrapDelta([1, 2], [1, 2], { resamples: 0 })).toThrow()
    const reference = fixture
    const shifted: PredictionLike[] = [
      { actual: 1, probabilities: [0.5, 0.3, 0.2] },
      ...fixture.slice(1),
    ]
    expect(() => pairedMetricComparison(reference, shifted, { resamples: 10 })).toThrow()
    expect(() => pairedMetricComparison(reference, fixture.slice(0, 2), { resamples: 10 })).toThrow()
    expect(() => pairedMetricComparison(reference, fixture, { resamples: 50 })).not.toThrow()
  })

  it('critério de aceite: só aceita quando Brier E log-loss melhoram com IC95% < 0', () => {
    const reference = fixture.map(({ probabilities, actual }) => ({ actual, probabilities }))
    const better: PredictionLike[] = reference.map(({ actual }) => ({
      actual,
      probabilities: actual === 0 ? [0.8, 0.1, 0.1] : actual === 1 ? [0.1, 0.8, 0.1] : [0.1, 0.1, 0.8],
    }))
    const accepted = pairedMetricComparison(reference, better, { resamples: 100 })
    expect(accepted.accepted).toBe(true)
    expect(accepted.deltaBrier).toBeLessThan(0)
    expect(accepted.deltaLogLoss).toBeLessThan(0)
    expect(accepted.brierBootstrap.upper95).toBeLessThan(0)

    const uniform: PredictionLike[] = reference.map(({ actual }) => ({ actual, probabilities: [1 / 3, 1 / 3, 1 / 3] }))
    const rejected = pairedMetricComparison(reference, uniform, { resamples: 100 })
    expect(rejected.accepted).toBe(false)
    expect(rejected.deltaBrier).toBeGreaterThan(0)
    expect(rejected.deltaLogLoss).toBeGreaterThan(0)

    const same = pairedMetricComparison(reference, reference, { resamples: 100 })
    expect(same.accepted).toBe(false)
    expect(same.deltaBrier).toBe(0)
    expect(same.deltaLogLoss).toBe(0)
  })
})

let cache: {
  feature: ReturnType<typeof runFeatureBacktest>
  baseline: ReturnType<typeof runAnnualBaseline>
  xg: ReturnType<typeof runXgBlendBaseline>
  ablation: ReturnType<typeof runXgBlendAblation>
  folds: ReturnType<typeof annualWalkForwardFolds>
} | null = null

function results() {
  if (!cache) {
    const folds = annualWalkForwardFolds()
    cache = {
      feature: runFeatureBacktest(),
      folds,
      baseline: runAnnualBaseline({ resamples: 200 }),
      xg: runXgBlendBaseline({ resamples: 200 }),
      ablation: runXgBlendAblation(),
    }
  }
  return cache
}

describe('baseline anual (walk-forward 2012–2025, variante casa/fora)', () => {
  it('reproduz exatamente as dobras, o k e o Brier do runFeatureBacktest (sem mudar o modelo)', () => {
    const { feature, baseline } = results()
    expect(baseline.protocol).toBe('annual-walk-forward')
    expect(baseline.variant).toBe('home-away')
    expect(baseline.cutoffMatches).toBe(BACKTEST_CUTOFF)
    expect(baseline.seasons.map(({ year }) => year)).toEqual(feature.seasons.map(({ year }) => year))
    expect(baseline.seasons.map(({ shrinkageMatches }) => shrinkageMatches)).toEqual(feature.seasons.map(({ homeAwayShrinkageMatches }) => homeAwayShrinkageMatches))
    expect(baseline.seasons.map(({ matches }) => matches)).toEqual(feature.seasons.map(({ testMatches }) => testMatches))
    expect(baseline.seasons.map(({ trainingMatches }) => trainingMatches)).toEqual(feature.seasons.map(({ trainingMatches }) => trainingMatches))
    expect(baseline.productionShrinkageMatches).toBe(feature.productionShrinkageMatches)
    expect(SHRINKAGE_CANDIDATES).toContain(baseline.productionShrinkageMatches)

    for (const [index, season] of baseline.seasons.entries()) {
      expect(season.metrics.brier).toBeCloseTo(feature.seasons[index]!.homeAway.brier, 12)
    }
    const totalMatches = feature.seasons.reduce((sum, season) => sum + season.testMatches, 0)
    const weightedBrier = feature.seasons.reduce((sum, season) => sum + season.homeAway.brier * season.testMatches, 0) / totalMatches
    expect(baseline.matches).toBe(totalMatches)
    expect(baseline.metrics.matches).toBe(totalMatches)
    expect(baseline.metrics.brier).toBeCloseTo(weightedBrier, 12)
  })

  it('expõe Brier H/E/F, log-loss e reliability finitos e coerentes por temporada e no agregado', () => {
    const { baseline } = results()
    for (const metrics of [baseline.metrics, baseline.reference, ...baseline.seasons.flatMap((season) => [season.metrics, season.reference])]) {
      expect(metrics.matches).toBeGreaterThan(0)
      expect(Number.isFinite(metrics.brier)).toBe(true)
      expect(metrics.brier).toBeGreaterThan(0)
      expect(metrics.brier).toBeLessThan(2)
      expect(Number.isFinite(metrics.logLoss)).toBe(true)
      expect(metrics.logLoss).toBeGreaterThan(0)
      expect(metrics.brierByOutcome.home + metrics.brierByOutcome.draw + metrics.brierByOutcome.away).toBeCloseTo(metrics.brier, 12)
      expect(metrics.calibration.ece).toBeGreaterThanOrEqual(0)
      expect(metrics.calibration.ece).toBeLessThan(0.1)
      expect(metrics.calibration.reliability.samples).toBe(metrics.matches * 3)
      expect(metrics.calibration.reliability.bins.reduce((sum, bin) => sum + bin.weight, 0)).toBeCloseTo(1, 10)
    }
    expect(baseline.reference.brier).toBeGreaterThan(0)
    expect(baseline.seasons.reduce((sum, season) => sum + season.matches, 0)).toBe(baseline.matches)
  })

  it('referência empírica são as frequências H/E/F do treino (soma 1, não vaza teste)', () => {
    const { folds } = results()
    const expected = outcomeFrequencies(folds[0]!.training)
    expect(expected.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 12)
    const forecasts = baselineAnnualForecasts(folds)
    expect(forecasts[0]!.referenceProbabilities).toEqual(expected)
    // O treino da dobra nunca contém partidas da própria temporada depois do corte.
    const lastFold = folds[folds.length - 1]!
    const cutoffKickoffs = new Set(lastFold.training.map(({ kickoff }) => kickoff))
    const shared = lastFold.test.filter(({ kickoff }) => cutoffKickoffs.has(kickoff))
    expect(shared).toEqual([])
  })

  it('é determinístico: dobras e previsões repetidas são idênticas, e o hook de experimento reproduz o baseline', () => {
    const { folds } = results()
    const repeated = annualWalkForwardFolds()
    expect(repeated.map(({ year, homeAwayShrinkageMatches, test }) => [year, homeAwayShrinkageMatches, test.length]))
      .toEqual(folds.map(({ year, homeAwayShrinkageMatches, test }) => [year, homeAwayShrinkageMatches, test.length]))
    const first = baselineAnnualForecasts(folds)
    const second = baselineAnnualForecasts(folds)
    expect(second).toEqual(first)
    const viaHook = scoreAnnualWalkForward(
      (match, fold) => expectedGoalsForVariant(match.home, match.away, fold.training, fold.year, 'home-away', fold.homeAwayShrinkageMatches),
      folds,
    )
    expect(viaHook).toEqual(first)

    const firstSummary = runAnnualBaseline({ resamples: 100 })
    const secondSummary = runAnnualBaseline({ resamples: 100 })
    expect(secondSummary).toEqual(firstSummary)
  })

  it('compara com a referência via bootstrap pareado usando a semente fixa configurada', () => {
    const { baseline } = results()
    const comparison = baseline.vsReference
    expect(comparison.reference.matches).toBe(baseline.matches)
    expect(comparison.candidate.matches).toBe(baseline.matches)
    expect(comparison.brierBootstrap.matches).toBe(baseline.matches)
    expect(comparison.brierBootstrap.seed).toBe(BASELINE_BOOTSTRAP_SEED)
    expect(comparison.logLossBootstrap.seed).toBe(BASELINE_BOOTSTRAP_SEED)
    expect(comparison.brierBootstrap.resamples).toBe(200)
    expect(comparison.brierBootstrap.lower95).toBeLessThanOrEqual(comparison.brierBootstrap.upper95)
    expect(comparison.deltaBrier).toBeCloseTo(baseline.metrics.brier - baseline.reference.brier, 12)
    expect(comparison.deltaLogLoss).toBeCloseTo(baseline.metrics.logLoss - baseline.reference.logLoss, 12)
    // O baseline de produção não perde da referência de frequências no agregado.
    expect(baseline.metrics.brier).toBeLessThan(baseline.reference.brier)
    expect(baseline.metrics.logLoss).toBeLessThan(baseline.reference.logLoss)
  })
})

describe('baseline por rodada de 2026 (blend xG × gols)', () => {
  it('reproduz o Brier por peso e por rodada da ablação existente (mesmas dobras, mesmo λ)', () => {
    const { xg, ablation } = results()
    expect(xg.protocol).toBe('xg-blend-round-walk-forward')
    expect(xg.eligible).toBe(ablation.eligible)
    expect(xg.coveredMatches).toBe(ablation.coveredMatches)
    expect(xg.unmatchedMatches).toBe(ablation.unmatchedMatches)
    expect(xg.rounds.map(({ round }) => round)).toEqual(ablation.rounds.map(({ round }) => round))
    expect(xg.rounds.map(({ matches }) => matches)).toEqual(ablation.rounds.map(({ matches }) => matches))
    expect(xg.matches).toBe(ablation.rounds.reduce((sum, round) => sum + round.matches, 0))
    expect(xg.productionShrinkageMatches).toBe(results().baseline.productionShrinkageMatches)
    for (const weight of XG_BLEND_CANDIDATES) {
      expect(xg.metricsByWeight.get(weight)?.matches).toBe(xg.matches)
      expect(xg.metricsByWeight.get(weight)!.brier).toBeCloseTo(ablation.brierByWeight.get(weight)!, 12)
    }
    for (const [index, round] of xg.rounds.entries()) {
      for (const weight of XG_BLEND_CANDIDATES) {
        expect(round.metricsByWeight.get(weight)!.brier).toBeCloseTo(ablation.rounds[index]!.brierByWeight.get(weight)!, 12)
        expect(round.metricsByWeight.get(weight)!.matches).toBe(round.matches)
      }
    }
  })

  it('mede log-loss e reliability por peso; bestWeight minimiza o Brier entre os candidatos', () => {
    const { xg } = results()
    expect(XG_BLEND_CANDIDATES).toContain(xg.bestWeight)
    expect(XG_BLEND_CANDIDATES).toContain(xg.productionWeight)
    expect(xg.productionWeight).toBe(XG_BLEND_WEIGHT)
    for (const weight of XG_BLEND_CANDIDATES) {
      const metrics = xg.metricsByWeight.get(weight)!
      expect(Number.isFinite(metrics.logLoss)).toBe(true)
      expect(metrics.calibration.ece).toBeGreaterThanOrEqual(0)
      expect(metrics.calibration.reliability.samples).toBe(xg.matches * 3)
      expect(metrics.brier).toBeGreaterThanOrEqual(xg.metricsByWeight.get(xg.bestWeight)!.brier)
    }
    expect(xg.rounds.every((round) => round.matches > 0 && round.matches <= 11)).toBe(true)
  })

  it('compara o peso de produção com w=0 (só gols) de forma pareada e determinística', () => {
    const { xg } = results()
    const comparison = xg.productionVsGoalsOnly
    expect(comparison.reference.matches).toBe(xg.matches)
    expect(comparison.candidate.matches).toBe(xg.matches)
    expect(comparison.deltaBrier).toBeCloseTo(xg.metricsByWeight.get(xg.productionWeight)!.brier - xg.metricsByWeight.get(0)!.brier, 12)
    expect(comparison.brierBootstrap.seed).toBe(BASELINE_BOOTSTRAP_SEED)
    expect(comparison.brierBootstrap.lower95).toBeLessThanOrEqual(comparison.brierBootstrap.upper95)

    const { folds } = xgBlendWalkForwardFolds()
    const again = scoreXgBlendWalkForward(folds, xg.productionShrinkageMatches)
    const production = again.get(xg.productionWeight)!
    expect(production).toEqual(scoreXgBlendWalkForward(folds, xg.productionShrinkageMatches).get(xg.productionWeight))
    expect(evaluateForecastMetrics(production).brier).toBeCloseTo(xg.metricsByWeight.get(xg.productionWeight)!.brier, 12)
    expect(BASELINE_BOOTSTRAP_RESAMPLES).toBeGreaterThan(0)
  })
})
