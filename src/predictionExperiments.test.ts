import { describe, expect, it } from 'vitest'
import {
  applyIsotonicCalibration,
  applyNestedIsotonicCalibration,
  applyNestedTemperatureCalibration,
  applyTemperatureCalibration,
  evaluateExperimentGate,
  EXPERIMENT_GATE_RULES,
  expectedGoalsHomeAwayWithOptions,
  fitIsotonic,
  fitTemperature,
  poissonResultProbabilities,
  runE1Decay,
  runE2Elo,
  runE3Promoted,
  runE4Shrinkage,
  runE4XgWeight,
  runE5Calibration,
  runE5DixonColes,
  runPredictionExperiments,
  scoreAnnualWalkForwardProbabilities,
  type HomeAwayDecayOptions,
  type PredictionExperimentsResult,
} from './predictionExperiments'
import {
  annualWalkForwardFolds,
  baselineAnnualForecasts,
  evaluateForecastMetrics,
  logLossScore,
  outcomeFrequencies,
  scoreAnnualWalkForward,
  type AnnualBaselineObservation,
  type OutcomeProbabilities,
  type PredictionLike,
} from './predictionBaseline'
import {
  expectedGoalsForVariant,
  expectedGoalsHomeAway,
  type ModelMatch,
} from './matchModel'
import {
  SHRINKAGE_CANDIDATES,
  XG_BLEND_CANDIDATES,
  XG_BLEND_WEIGHT,
} from './projectionConfig'

function modelMatch(
  home: string,
  away: string,
  homeGoals: number,
  awayGoals: number,
  kickoff: string,
  seasonYear: number,
  sourceOrdinal: number,
): ModelMatch {
  return { home, away, homeGoals, awayGoals, kickoff, seasonYear, sourceOrdinal }
}

function observation(
  year: number,
  actual: 0 | 1 | 2,
  probabilities: OutcomeProbabilities,
): AnnualBaselineObservation {
  return {
    year,
    home: 'mandante',
    away: 'visitante',
    actual,
    probabilities,
    shrinkageMatches: 12,
    referenceProbabilities: [1 / 3, 1 / 3, 1 / 3],
  }
}

function meanLogLossAt(predictions: readonly PredictionLike[], temperature: number): number {
  return predictions.reduce((sum, prediction) => (
    sum + logLossScore(applyTemperatureCalibration(prediction.probabilities, temperature), prediction.actual)
  ), 0) / predictions.length
}

describe('regras e opções de modelagem dos experimentos', () => {
  it('fixa as regras do gate relativo ao baseline', () => {
    expect(EXPERIMENT_GATE_RULES).toEqual({
      eceTolerance: 0.002,
      minSeasonsNotWorse: 9,
      selectionEndYear: 2018,
    })
  })

  it('default de expectedGoalsHomeAwayWithOptions é exatamente o modelo casa/fora de produção', () => {
    const folds = annualWalkForwardFolds()
    for (const fold of folds.slice(0, 4)) {
      for (const match of fold.test.slice(0, 3)) {
        const withOptions = expectedGoalsHomeAwayWithOptions(
          match.home,
          match.away,
          fold.training,
          fold.year,
          fold.homeAwayShrinkageMatches,
        )
        const production = expectedGoalsHomeAway(
          match.home,
          match.away,
          fold.training,
          fold.year,
          fold.homeAwayShrinkageMatches,
        )
        expect(withOptions).toEqual(production)
        const explicit = expectedGoalsHomeAwayWithOptions(
          match.home,
          match.away,
          fold.training,
          fold.year,
          fold.homeAwayShrinkageMatches,
          { historicalHalfLifeYears: 2.5 },
        )
        expect(explicit).toEqual(production)
      }
    }
  })

  it('rejeita seasonHalfLifeGames e seasonHalfLifeDays juntos e half-life inválido', () => {
    const training = [
      modelMatch('a', 'b', 1, 0, '2020-01-01T00:00', 2020, 1),
    ]
    const invalid: HomeAwayDecayOptions = { seasonHalfLifeGames: 5, seasonHalfLifeDays: 60 }
    expect(() => expectedGoalsHomeAwayWithOptions('a', 'b', training, 2020, 5, invalid)).toThrow()
    expect(() => expectedGoalsHomeAwayWithOptions('a', 'b', training, 2020, 5, {
      historicalHalfLifeYears: 0,
    })).toThrow()
    expect(() => expectedGoalsHomeAwayWithOptions('a', 'b', training, 2020, 5, {
      seasonHalfLifeGames: -1,
    })).toThrow()
  })

  it('aplica meia-vida histórica, decaimento por jogos/dias e prior de promovidos', () => {
    const training = [
      modelMatch('a', 'c', 0, 1, '2020-01-01T00:00', 2020, 1),
      modelMatch('a', 'b', 3, 1, '2020-02-01T00:00', 2020, 2),
    ]
    const base = expectedGoalsHomeAwayWithOptions('a', 'b', training, 2020, 5)
    const byGames = expectedGoalsHomeAwayWithOptions('a', 'b', training, 2020, 5, {
      seasonHalfLifeGames: 1,
    })
    const byDays = expectedGoalsHomeAwayWithOptions('a', 'b', training, 2020, 5, {
      seasonHalfLifeDays: 30,
      referenceKickoff: '2020-02-01T00:00',
    })
    const byDaysDefaultRef = expectedGoalsHomeAwayWithOptions('a', 'b', training, 2020, 5, {
      seasonHalfLifeDays: 30,
    })
    expect(byGames.home).toBeGreaterThan(base.home)
    expect(byDays.home).toBeGreaterThan(base.home)
    expect(byDaysDefaultRef).toEqual(byDays)

    // Histórico: 2018 foi goleada de 'a'; 2019 foi derrota. Half-life curto
    // concentra no ano recente (ataque menor) e half-life longo ainda vê 2018.
    const historicalTraining = [
      modelMatch('a', 'b', 5, 0, '2018-05-01T00:00', 2018, 1),
      modelMatch('a', 'b', 0, 3, '2019-05-01T00:00', 2019, 2),
    ]
    const shortHalfLife = expectedGoalsHomeAwayWithOptions('a', 'b', historicalTraining, 2020, 2, {
      historicalHalfLifeYears: 0.5,
    })
    const longHalfLife = expectedGoalsHomeAwayWithOptions('a', 'b', historicalTraining, 2020, 2, {
      historicalHalfLifeYears: 6,
    })
    expect(shortHalfLife.home).toBeLessThan(longHalfLife.home)

    // Promovido: ausente em Y−1, com histórico anterior; multiplicador e prior
    // extra só agem em quem não jogou no ano anterior.
    const promotedTraining = [
      modelMatch('prom', 'est', 3, 1, '2018-01-01T00:00', 2018, 1),
      modelMatch('est', 'prom', 0, 2, '2018-02-01T00:00', 2018, 2),
      modelMatch('est', 'other', 1, 1, '2019-01-01T00:00', 2019, 3),
      modelMatch('other', 'est', 0, 2, '2019-02-01T00:00', 2019, 4),
      modelMatch('prom', 'est', 1, 0, '2020-01-01T00:00', 2020, 5),
      modelMatch('est', 'prom', 2, 1, '2020-02-01T00:00', 2020, 6),
    ]
    const defaultProm = expectedGoalsHomeAwayWithOptions('prom', 'est', promotedTraining, 2020, 8)
    const multiplied = expectedGoalsHomeAwayWithOptions('prom', 'est', promotedTraining, 2020, 8, {
      promotedPriorMultiplier: 1.2,
    })
    const extraPrior = expectedGoalsHomeAwayWithOptions('prom', 'est', promotedTraining, 2020, 8, {
      promotedExtraPriorMatches: 100,
    })
    expect(multiplied.home).not.toBeCloseTo(defaultProm.home, 12)
    expect(extraPrior.home).not.toBeCloseTo(defaultProm.home, 12)

    const defaultEst = expectedGoalsHomeAwayWithOptions('est', 'other', promotedTraining, 2020, 8)
    const optionsEst = expectedGoalsHomeAwayWithOptions('est', 'other', promotedTraining, 2020, 8, {
      promotedPriorMultiplier: 1.2,
      promotedExtraPriorMatches: 100,
    })
    expect(optionsEst).toEqual(defaultEst)

    // Sem o ano anterior no treino (como 2012), a regra de promovido não atua.
    const noPreviousYear = [
      modelMatch('a', 'b', 2, 1, '2012-01-01T00:00', 2012, 1),
      modelMatch('b', 'a', 1, 1, '2012-02-01T00:00', 2012, 2),
    ]
    const default2012 = expectedGoalsHomeAwayWithOptions('a', 'b', noPreviousYear, 2012, 5)
    const options2012 = expectedGoalsHomeAwayWithOptions('a', 'b', noPreviousYear, 2012, 5, {
      promotedPriorMultiplier: 1.2,
      promotedExtraPriorMatches: 100,
    })
    expect(options2012).toEqual(default2012)
  })
})

describe('probabilidades walk-forward e calibração pura', () => {
  it('scoreAnnualWalkForwardProbabilities reproduz o baseline de produção campo a campo', () => {
    const folds = annualWalkForwardFolds()
    const baseline = baselineAnnualForecasts(folds)
    const viaProbabilities = scoreAnnualWalkForwardProbabilities(
      (match, fold) => poissonResultProbabilities(
        expectedGoalsForVariant(
          match.home,
          match.away,
          fold.training,
          fold.year,
          'home-away',
          fold.homeAwayShrinkageMatches,
        ),
      ),
      folds,
    )
    expect(viaProbabilities).toEqual(baseline)
    const viaOptions = scoreAnnualWalkForwardProbabilities(
      (match, fold) => poissonResultProbabilities(
        expectedGoalsHomeAwayWithOptions(
          match.home,
          match.away,
          fold.training,
          fold.year,
          fold.homeAwayShrinkageMatches,
        ),
      ),
      folds,
    )
    expect(viaOptions).toEqual(baseline)
    expect(viaProbabilities[0]?.referenceProbabilities).toEqual(outcomeFrequencies(folds[0]!.training))
    const viaGeneric = scoreAnnualWalkForward(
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
    expect(viaProbabilities).toEqual(viaGeneric)
  })

  it('fitTemperature acha T ótimo em grade, respeita T>0 e aplica softmax(ln p/T)', () => {
    const overconfident: PredictionLike[] = Array.from({ length: 12 }, () => ({
      actual: 2,
      probabilities: [0.9, 0.05, 0.05],
    }))
    const temperature = fitTemperature(overconfident)
    expect(temperature).toBeGreaterThan(1)
    expect(temperature).toBeGreaterThan(0)
    expect(meanLogLossAt(overconfident, temperature)).toBeLessThan(meanLogLossAt(overconfident, 1))

    const calibrated: PredictionLike[] = [
      ...Array.from({ length: 5 }, () => ({ actual: 0 as const, probabilities: [0.5, 0.3, 0.2] as const })),
      ...Array.from({ length: 3 }, () => ({ actual: 1 as const, probabilities: [0.5, 0.3, 0.2] as const })),
      ...Array.from({ length: 2 }, () => ({ actual: 2 as const, probabilities: [0.5, 0.3, 0.2] as const })),
    ]
    expect(fitTemperature(calibrated)).toBeCloseTo(1, 2)
    expect(fitTemperature([])).toBe(1)

    const applied = applyTemperatureCalibration([0.6, 0.3, 0.1], 2)
    expect(applied.reduce((sum, probability) => sum + probability, 0)).toBeCloseTo(1, 12)
    expect(applied[0]).toBeLessThan(0.6)
    expect(applied[0]).toBeGreaterThan(applied[2])
    expect(applyTemperatureCalibration([0.6, 0.3, 0.1], 1)).toEqual([0.6, 0.3, 0.1])
    expect(() => applyTemperatureCalibration([0.6, 0.3, 0.1], 0)).toThrow()
    expect(() => applyTemperatureCalibration([0.6, 0.3, 0.1], -1)).toThrow()
  })

  it('fitIsotonic faz PAV por desfecho; apply renormaliza cada linha', () => {
    const fixture: PredictionLike[] = [
      { actual: 1, probabilities: [0.1, 0.8, 0.1] },
      { actual: 0, probabilities: [0.2, 0.6, 0.2] },
      { actual: 2, probabilities: [0.3, 0.5, 0.2] },
      { actual: 0, probabilities: [0.4, 0.4, 0.2] },
    ]
    const calibration = fitIsotonic(fixture)
    expect(calibration.outcomes).toHaveLength(3)
    const blocks = calibration.outcomes[0]
    expect(blocks.map((block) => block.value)).toEqual([
      expect.closeTo(0, 12),
      expect.closeTo(0.5, 12),
      expect.closeTo(1, 12),
    ])
    expect(blocks.map((block) => block.samples)).toEqual([1, 2, 1])
    for (const outcome of calibration.outcomes) {
      for (let index = 1; index < outcome.length; index += 1) {
        expect(outcome[index]!.value).toBeGreaterThanOrEqual(outcome[index - 1]!.value)
      }
    }
    const applied = applyIsotonicCalibration(fixture, calibration)
    expect(applied).toHaveLength(fixture.length)
    for (const row of applied) {
      expect(row.probabilities.reduce((sum, probability) => sum + probability, 0)).toBeCloseTo(1, 12)
      expect(row.probabilities.every((probability) => probability >= 0 && probability <= 1)).toBe(true)
    }
    expect(applyIsotonicCalibration(calibration, fixture)).toEqual(applied)
    const empty = fitIsotonic([])
    expect(applyIsotonicCalibration(fixture, empty).map((row) => row.probabilities)).toEqual(
      fixture.map((row) => row.probabilities),
    )
  })

  it('calibração nested usa só anos anteriores: primeiro ano é identidade e anos futuros não contaminam o ajuste', () => {
    const firstYearRows = Array.from({ length: 20 }, () => observation(
      2012,
      2,
      [0.9, 0.05, 0.05],
    ))
    const laterRows = [
      observation(2013, 0, [0.6, 0.2, 0.2]),
      observation(2013, 1, [0.1, 0.1, 0.8]),
    ]
    const base = [...firstYearRows, ...laterRows]
    const platt = applyNestedTemperatureCalibration(base)
    const isotonic = applyNestedIsotonicCalibration(base)
    for (const result of [platt, isotonic]) {
      expect(result.filter(({ year }) => year === 2012).map(({ probabilities }) => probabilities))
        .toEqual(firstYearRows.map(({ probabilities }) => probabilities))
      for (const row of result.filter(({ year }) => year === 2013)) {
        expect(row.probabilities.reduce((sum, probability) => sum + probability, 0)).toBeCloseTo(1, 12)
      }
    }
    expect(platt[firstYearRows.length]!.probabilities).not.toEqual(laterRows[0]!.probabilities)
    expect(isotonic[firstYearRows.length]!.probabilities).not.toEqual(laterRows[0]!.probabilities)

    const changedLater = [
      observation(2013, 1, [0.6, 0.2, 0.2]),
      observation(2013, 1, [0.1, 0.1, 0.8]),
    ]
    const changed = [...firstYearRows, ...changedLater]
    expect(applyNestedTemperatureCalibration(changed).slice(firstYearRows.length).map(({ probabilities }) => probabilities))
      .toEqual(platt.slice(firstYearRows.length).map(({ probabilities }) => probabilities))
    expect(applyNestedIsotonicCalibration(changed).slice(firstYearRows.length).map(({ probabilities }) => probabilities))
      .toEqual(isotonic.slice(firstYearRows.length).map(({ probabilities }) => probabilities))
  })
})

describe('gate comum dos experimentos', () => {
  const years = Array.from({ length: 14 }, (_, index) => 2012 + index)

  function gateFixture(): { baseline: AnnualBaselineObservation[]; perfect: AnnualBaselineObservation[] } {
    const baseline: AnnualBaselineObservation[] = []
    const perfect: AnnualBaselineObservation[] = []
    for (const year of years) {
      for (const actual of [0, 1, 2] as const) {
        baseline.push(observation(year, actual, [0.5, 0.3, 0.2]))
        const probabilities: OutcomeProbabilities = actual === 0
          ? [1, 0, 0]
          : actual === 1
            ? [0, 1, 0]
            : [0, 0, 1]
        perfect.push(observation(year, actual, probabilities))
      }
    }
    return { baseline, perfect }
  }

  it('aceita candidato que melhora Brier/log-loss, ECE e validação em todas as temporadas', () => {
    const { baseline, perfect } = gateFixture()
    const gate = evaluateExperimentGate(baseline, perfect, { resamples: 200 })
    expect(gate.comparison.accepted).toBe(true)
    expect(gate.ecePassed).toBe(true)
    expect(gate.ece).toBeLessThanOrEqual(gate.eceBaseline + EXPERIMENT_GATE_RULES.eceTolerance)
    expect(gate.seasonsBetter).toBe(gate.seasonsTotal)
    expect(gate.seasonsTotal).toBe(years.length)
    expect(gate.seasonsPassed).toBe(true)
    expect(gate.validation.deltaBrier).toBeLessThan(0)
    expect(gate.validation.brierBootstrap.upper95).toBeLessThan(0)
    expect(gate.passed).toBe(true)

    const selectedRows = perfect.filter(({ year }) => year <= EXPERIMENT_GATE_RULES.selectionEndYear)
    const expectedSelection = evaluateForecastMetrics(selectedRows)
    expect(gate.selection).toEqual({
      matches: expectedSelection.matches,
      brier: expectedSelection.brier,
      logLoss: expectedSelection.logLoss,
    })
    const validationRows = baseline.filter(({ year }) => year > EXPERIMENT_GATE_RULES.selectionEndYear)
    expect(gate.validation.reference.matches).toBe(validationRows.length)
  })

  it('reprova quando o candidato só melhora na seleção e empata na validação', () => {
    const { baseline, perfect } = gateFixture()
    const mixed = perfect.map((row, index) => (
      row.year <= EXPERIMENT_GATE_RULES.selectionEndYear ? row : baseline[index]!
    ))
    const gate = evaluateExperimentGate(baseline, mixed, { resamples: 200 })
    expect(gate.validation.deltaBrier).toBeCloseTo(0, 12)
    expect(gate.validation.brierBootstrap.upper95).toBeGreaterThanOrEqual(0)
    expect(gate.passed).toBe(false)
  })

  it('erro se baseline e candidato não estiverem pareados (tamanho, desfecho ou ano)', () => {
    const { baseline, perfect } = gateFixture()
    expect(() => evaluateExperimentGate(baseline, perfect.slice(1), { resamples: 10 })).toThrow()
    const changedActual = perfect.map((row, index) => (index === 0
      ? { ...row, actual: ((row.actual + 1) % 3) as 0 | 1 | 2 }
      : row))
    expect(() => evaluateExperimentGate(baseline, changedActual, { resamples: 10 })).toThrow()
    const changedYear = perfect.map((row, index) => (index === 0 ? { ...row, year: row.year + 1 } : row))
    expect(() => evaluateExperimentGate(baseline, changedYear, { resamples: 10 })).toThrow()
  })
})

let cachedExperiments: PredictionExperimentsResult | null = null

function experiments(): PredictionExperimentsResult {
  if (!cachedExperiments) cachedExperiments = runPredictionExperiments({ resamples: 200 })
  return cachedExperiments
}

function expectSelectedBySelection<T extends { selected: boolean }>(
  candidates: readonly T[],
  selectionOf: (candidate: T) => { brier: number; logLoss: number },
): T {
  const selected = candidates.filter((candidate) => candidate.selected)
  expect(selected).toHaveLength(1)
  const best = selected[0]!
  const minBrier = Math.min(...candidates.map((candidate) => selectionOf(candidate).brier))
  expect(selectionOf(best).brier).toBe(minBrier)
  const brierTied = candidates.filter((candidate) => selectionOf(candidate).brier === minBrier)
  const minLogLoss = Math.min(...brierTied.map((candidate) => selectionOf(candidate).logLoss))
  expect(selectionOf(best).logLoss).toBe(minLogLoss)
  return best
}

describe('runners E1–E5 (resamples=200)', () => {
  it('E1 reporta a grade isolada e escolhe pelo Brier do bloco de seleção', () => {
    const result = experiments().e1Decay
    expect(result.family).toBe('E1Decay')
    expect(result.candidates).toHaveLength(4 + 4 + 3)
    expect(result.candidates.filter(({ axis }) => axis === 'historicalHalfLifeYears').map(({ value }) => value))
      .toEqual([1.5, 2.5, 4, 6])
    expect(result.candidates.filter(({ axis }) => axis === 'seasonHalfLifeGames').map(({ value }) => value))
      .toEqual([5, 10, 15, 20])
    expect(result.candidates.filter(({ axis }) => axis === 'seasonHalfLifeDays').map(({ value }) => value))
      .toEqual([60, 120, 180])
    const selected = expectSelectedBySelection(result.candidates, (candidate) => candidate.gate.selection)
    expect(result.selected).toBe(selected)
    expect(result.selectedValue).toBe(selected.value)
    for (const candidate of result.candidates) {
      if (candidate.axis === 'historicalHalfLifeYears') {
        expect(Object.keys(candidate.options)).toEqual(['historicalHalfLifeYears'])
      }
    }
    const reference = result.candidates.find(({ axis, value }) => (
      axis === 'historicalHalfLifeYears' && value === 2.5
    ))!
    expect(reference.gate.comparison.deltaBrier).toBeCloseTo(0, 12)
    expect(reference.gate.comparison.deltaLogLoss).toBeCloseTo(0, 12)
    expect(reference.gate.passed).toBe(false)
  })

  it('E2 mistura Poisson e Elo por dobra para cada alpha e escolhe pelo bloco de seleção', () => {
    const result = experiments().e2Elo
    expect(result.family).toBe('E2Elo')
    expect(result.candidates.map(({ alpha }) => alpha)).toEqual([0.05, 0.1, 0.2, 0.3, 0.5])
    const selected = expectSelectedBySelection(result.candidates, (candidate) => candidate.gate.selection)
    expect(result.selected).toBe(selected)
    expect(result.selectedAlpha).toBe(selected.alpha)
    for (const candidate of result.candidates) {
      expect(candidate.gate.comparison.reference.matches).toBe(candidate.gate.comparison.candidate.matches)
      expect(Number.isFinite(candidate.gate.ece)).toBe(true)
    }
  })

  it('E3 inclui multiplicadores e priors extras e compara o subconjunto de promovidos', () => {
    const result = experiments().e3Promoted
    expect(result.family).toBe('E3Promoted')
    expect(result.candidates).toHaveLength(5 + 2)
    expect(result.candidates.map(({ multiplier, extraPriorMatches }) => [multiplier, extraPriorMatches])).toEqual([
      [0.9, 0],
      [0.95, 0],
      [1, 0],
      [1.05, 0],
      [1.1, 0],
      [1, 10],
      [1, 20],
    ])
    const selected = expectSelectedBySelection(result.candidates, (candidate) => candidate.gate.selection)
    expect(result.selected).toBe(selected)
    expect(result.selectedMultiplier).toBe(selected.multiplier)
    expect(result.selectedExtraPriorMatches).toBe(selected.extraPriorMatches)
    for (const candidate of result.candidates) {
      expect(candidate.promotedMatches).toBeGreaterThan(0)
      expect(candidate.promotedMatches).toBeLessThan(candidate.gate.comparison.reference.matches)
      expect(candidate.promotedComparison.reference.matches).toBe(candidate.promotedMatches)
      expect(candidate.promotedComparison.candidate.matches).toBe(candidate.promotedMatches)
      expect(candidate.passed).toBe(candidate.gate.passed && candidate.promotedComparison.accepted)
    }
    const reference = result.candidates.find(({ multiplier, extraPriorMatches }) => (
      multiplier === 1 && extraPriorMatches === 0
    ))!
    expect(reference.gate.comparison.deltaBrier).toBeCloseTo(0, 12)
    expect(reference.gate.passed).toBe(false)
  })

  it('E4Shrinkage varre k fixos e políticas kSample/kEarly, escolhendo pelo bloco de seleção', () => {
    const result = experiments().e4Shrinkage
    expect(result.family).toBe('E4Shrinkage')
    expect(result.candidates).toHaveLength(SHRINKAGE_CANDIDATES.length + 2)
    expect(result.candidates.filter(({ kind }) => kind === 'fixed').map(({ k }) => k))
      .toEqual([...SHRINKAGE_CANDIDATES])
    const sample = result.candidates.find(({ kind }) => kind === 'kSample')!
    const early = result.candidates.find(({ kind }) => kind === 'kEarly')!
    expect(sample.k).toBeNull()
    expect(early.k).toBeNull()
    expect(Object.keys(sample.shrinkageByYear).length).toBeGreaterThan(0)
    for (const value of Object.values(result.kSampleByYear)) {
      expect(value).toBeGreaterThanOrEqual(2)
      expect(value).toBeLessThanOrEqual(30)
    }
    for (const value of Object.values(result.kEarlyByYear)) {
      expect(value).toBeGreaterThanOrEqual(2)
    }
    expect(sample.shrinkageByYear).toEqual(result.kSampleByYear)
    expect(early.shrinkageByYear).toEqual(result.kEarlyByYear)
    const selected = expectSelectedBySelection(result.candidates, (candidate) => candidate.gate.selection)
    expect(result.selected).toBe(selected)
  })

  it('E4XgWeight compara cada w ≠ produção contra o peso de produção do baseline B', () => {
    const result = experiments().e4XgWeight
    expect(result.family).toBe('E4XgWeight')
    expect(result.productionWeight).toBe(XG_BLEND_WEIGHT)
    const expectedWeights = XG_BLEND_CANDIDATES.filter((weight) => weight !== XG_BLEND_WEIGHT)
    expect(result.candidates.map(({ weight }) => weight)).toEqual([...expectedWeights])
    expect(result.selectedWeight).not.toBe(XG_BLEND_WEIGHT)
    const selected = expectSelectedBySelection(result.candidates, (candidate) => candidate.selection)
    expect(result.selected).toBe(selected)
    expect(result.selectedWeight).toBe(selected.weight)
    for (const candidate of result.candidates) {
      expect(candidate.accepted).toBe(candidate.comparison.accepted)
      expect(candidate.comparison.reference.matches).toBe(result.matches)
      expect(candidate.comparison.candidate.matches).toBe(result.matches)
      expect(candidate.selection.matches).toBe(result.matches)
    }
  })

  it('E5DixonColes testa a grade de rho e a estimativa por dobra', () => {
    const result = experiments().e5DixonColes
    expect(result.family).toBe('E5DixonColes')
    expect(result.candidates).toHaveLength(5)
    const fixed = result.candidates.filter(({ kind }) => kind === 'fixed')
    expect(fixed.map(({ rho }) => rho)).toEqual([-0.1, -0.05, 0, 0.05])
    const estimated = result.candidates.find(({ kind }) => kind === 'estimated')!
    expect(estimated.rho).toBeNull()
    expect(Object.keys(estimated.rhoByYear).length).toBeGreaterThan(0)
    for (const value of Object.values(estimated.rhoByYear)) {
      expect(Number.isFinite(value)).toBe(true)
      expect(value).toBeGreaterThanOrEqual(-0.15)
      expect(value).toBeLessThanOrEqual(0.1)
    }
    const selected = expectSelectedBySelection(result.candidates, (candidate) => candidate.gate.selection)
    expect(result.selected).toBe(selected)
    const zero = fixed.find(({ rho }) => rho === 0)!
    expect(zero.gate.comparison.deltaBrier).toBeCloseTo(0, 12)
    expect(zero.gate.passed).toBe(false)
  })

  it('E5Calibration aplica Platt e isotônica nested e marca eceStrict', () => {
    const result = experiments().e5Calibration
    expect(result.family).toBe('E5Calibration')
    expect(result.candidates.map(({ method }) => method)).toEqual(['platt', 'isotonic'])
    const platt = result.candidates.find(({ method }) => method === 'platt')!
    const isotonic = result.candidates.find(({ method }) => method === 'isotonic')!
    expect(platt.temperatureByYear).not.toBeNull()
    expect(isotonic.temperatureByYear).toBeNull()
    const plattYears = Object.keys(platt.temperatureByYear!).map(Number).sort((left, right) => left - right)
    expect(platt.temperatureByYear![String(plattYears[0])]).toBe(1)
    for (const candidate of result.candidates) {
      expect(candidate.eceStrict).toBe(candidate.gate.ece < candidate.gate.eceBaseline)
      expect(candidate.passed).toBe(candidate.gate.passed && candidate.eceStrict)
    }
    const selected = expectSelectedBySelection(result.candidates, (candidate) => candidate.gate.selection)
    expect(result.selected).toBe(selected)
  })

  it('agrega tudo em resultado serializável e determinístico nos runners públicos', () => {
    const result = experiments()
    expect(result.gateRules).toEqual(EXPERIMENT_GATE_RULES)
    const serialized = JSON.stringify(result)
    const parsed = JSON.parse(serialized) as PredictionExperimentsResult
    expect(parsed.e1Decay.family).toBe('E1Decay')
    expect(parsed.e1Decay.candidates).toHaveLength(result.e1Decay.candidates.length)
    expect(parsed.e2Elo.selectedAlpha).toBe(result.e2Elo.selectedAlpha)
    expect(parsed.e3Promoted.selectedMultiplier).toBe(result.e3Promoted.selectedMultiplier)
    expect(parsed.e4Shrinkage.selected).not.toBeNull()
    expect(parsed.e4XgWeight.selectedWeight).toBe(result.e4XgWeight.selectedWeight)
    expect(parsed.e5DixonColes.selectedKind).toBe(result.e5DixonColes.selectedKind)
    expect(parsed.e5Calibration.selected).not.toBeNull()

    const e2 = runE2Elo({ resamples: 200 })
    expect(e2).toEqual(result.e2Elo)
    expect(runE1Decay({ resamples: 200 })).toEqual(result.e1Decay)
    expect(runE3Promoted({ resamples: 200 })).toEqual(result.e3Promoted)
    expect(runE4Shrinkage({ resamples: 200 })).toEqual(result.e4Shrinkage)
    expect(runE4XgWeight({ resamples: 200 })).toEqual(result.e4XgWeight)
    expect(runE5DixonColes({ resamples: 200 })).toEqual(result.e5DixonColes)
    expect(runE5Calibration({ resamples: 200 })).toEqual(result.e5Calibration)
  })
})
