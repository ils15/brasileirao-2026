/**
 * Contrato de `reports/experimentos-previsoes.json` (experimentos P2).
 *
 * O documento é montado a partir de um resultado sintético de experimentos;
 * aqui a carga real do walk-forward é substituída para o teste do script ser
 * rápido e verificar argumentos, arredondamento determinístico, documento
 * compacto (sem reliability/ForecastMetrics completos), gravação e `--check`.
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  DEFAULT_OUTPUT,
  EXPERIMENTS_SCHEMA_VERSION,
  REPORT_DECIMALS,
  baselineSummaryDocument,
  buildExperimentDocument,
  generatePredictionExperimentsReport,
  parseExperimentArgs,
  roundNumbers,
  serializeExperimentDocument,
} from './prediction-experiments.mjs'
import * as config from '../src/projectionConfig.ts'

const workDir = mkdtempSync(join(tmpdir(), 'experimentos-previsoes-'))
afterAll(() => rmSync(workDir, { recursive: true, force: true }))

const fullMetrics = (brier, logLoss, ece) => ({
  matches: 3,
  brier,
  brierByOutcome: { home: brier / 3, draw: brier / 3, away: brier / 3 },
  logLoss,
  calibration: {
    ece,
    byOutcome: { home: 0.01, draw: 0.02, away: 0.03 },
    reliability: {
      bins: [{ lower: 0.2, upper: 0.3, samples: 3, meanPredicted: 0.25, observedFrequency: 0.333333333333, gap: 0.083333333333, weight: 1 }],
      samples: 9,
      ece,
    },
  },
})

const bootstrap = () => ({
  matches: 3,
  resamples: 10,
  seed: config.BASELINE_BOOTSTRAP_SEED,
  delta: -0.01,
  lower95: -0.02,
  upper95: 0.001,
  probabilityBetter: 0.7,
})

const comparison = ({ accepted = false, deltaBrier = -0.01 } = {}) => ({
  reference: fullMetrics(0.5, 1.000000001, 0.02),
  candidate: fullMetrics(0.49, 0.99, 0.01),
  deltaBrier,
  deltaLogLoss: -0.01,
  brierBootstrap: bootstrap(),
  logLossBootstrap: bootstrap(),
  accepted,
})

const gate = (overrides = {}) => ({
  comparison: comparison(),
  ece: 0.0123456789,
  eceBaseline: 0.020000001,
  ecePassed: true,
  seasonsBetter: 10,
  seasonsTotal: 14,
  seasonsPassed: true,
  selection: { matches: 559, brier: 0.49, logLoss: 0.99, extra: 'ignorado' },
  validation: comparison({ accepted: true }),
  passed: false,
  ...overrides,
})

const annual = {
  protocol: 'annual-walk-forward',
  variant: 'home-away',
  cutoffMatches: config.BACKTEST_CUTOFF,
  matches: 3,
  productionShrinkageMatches: 12,
  metrics: fullMetrics(0.616040511, 1.026746372, 0.006344044),
  reference: fullMetrics(0.63276, 1.05052, 0.00599),
  vsReference: comparison({ accepted: true }),
  seasons: [{
    year: 2012,
    matches: 3,
    trainingMatches: 4,
    shrinkageMatches: 12,
    metrics: fullMetrics(0.644461234, 1.063301234, 0.040161234),
    reference: fullMetrics(0.66072, 1.08877, 0.05),
  }],
}

const select = (candidates, index = 0) => candidates.map((candidate, position) => ({ ...candidate, selected: position === index }))

const e1Candidates = select([{ axis: 'historicalHalfLifeYears', value: 2.5, options: {}, gate: gate() }])
const e2Candidates = select([{ alpha: 0.1, gate: gate({ passed: true }) }])
const e3Candidates = select([{
  multiplier: 1,
  extraPriorMatches: 10,
  promotedMatches: 383,
  promotedComparison: comparison({ accepted: true }),
  gate: gate({ passed: false }),
  passed: true,
}])
const e4ShrinkageCandidates = select([{
  kind: 'fixed',
  value: 12,
  k: 12,
  shrinkageByYear: { 2012: 12, 2013: 15 },
  gate: gate({ passed: true }),
}])
const e4XgCandidates = select([{
  weight: 0.33,
  comparison: comparison({ accepted: true }),
  accepted: true,
  selection: { matches: 370, brier: 0.61184, logLoss: 1.0198 },
}])
const e5DixonColesCandidates = select([{
  kind: 'fixed',
  rho: 0,
  rhoByYear: { 2012: 0, 2013: 0 },
  gate: gate(),
}])
const e5CalibrationCandidates = select([{
  method: 'platt',
  temperatureByYear: { 2012: 1, 2013: 0.95 },
  gate: gate({ passed: true }),
  eceStrict: false,
  passed: false,
}])

const experiments = {
  gateRules: { eceTolerance: 0.002, minSeasonsNotWorse: 9, selectionEndYear: 2018 },
  e1Decay: { family: 'E1Decay', candidates: e1Candidates, selected: e1Candidates[0], selectedValue: 2.5 },
  e2Elo: { family: 'E2Elo', candidates: e2Candidates, selected: e2Candidates[0], selectedAlpha: 0.1 },
  e3Promoted: {
    family: 'E3Promoted',
    candidates: e3Candidates,
    selected: e3Candidates[0],
    selectedMultiplier: 1,
    selectedExtraPriorMatches: 10,
  },
  e4Shrinkage: {
    family: 'E4Shrinkage',
    candidates: e4ShrinkageCandidates,
    selected: e4ShrinkageCandidates[0],
    kSampleByYear: { 2012: 8 },
    kEarlyByYear: { 2012: 12 },
  },
  e4XgWeight: {
    family: 'E4XgWeight',
    productionWeight: config.XG_BLEND_WEIGHT,
    matches: 370,
    productionSelection: { matches: 370, brier: 0.61222, logLoss: 1.01969 },
    candidates: e4XgCandidates,
    selected: e4XgCandidates[0],
    selectedWeight: 0.33,
  },
  e5DixonColes: {
    family: 'E5DixonColes',
    candidates: e5DixonColesCandidates,
    selected: e5DixonColesCandidates[0],
    selectedRho: 0,
    selectedKind: 'fixed',
  },
  e5Calibration: {
    family: 'E5Calibration',
    candidates: e5CalibrationCandidates,
    selected: e5CalibrationCandidates[0],
  },
}

const realConfig = {
  BACKTEST_CUTOFF: config.BACKTEST_CUTOFF,
  BASELINE_BOOTSTRAP_SEED: config.BASELINE_BOOTSTRAP_SEED,
  BASELINE_BOOTSTRAP_RESAMPLES: config.BASELINE_BOOTSTRAP_RESAMPLES,
  SHRINKAGE_CANDIDATES: config.SHRINKAGE_CANDIDATES,
  XG_BLEND_CANDIDATES: config.XG_BLEND_CANDIDATES,
  XG_BLEND_WEIGHT: config.XG_BLEND_WEIGHT,
}

const syntheticLoad = async () => ({
  modules: {
    experiments: { runPredictionExperiments: () => experiments },
    baseline: { runAnnualBaseline: () => annual },
    config: realConfig,
  },
  close: async () => {},
})

describe('parser de argumentos', () => {
  it('aceita --dry-run, --check, --out e --help e rejeita combinações inválidas', () => {
    expect(parseExperimentArgs([])).toEqual({ dryRun: false, check: false, outPath: DEFAULT_OUTPUT, help: false })
    expect(parseExperimentArgs(['--dry-run']).dryRun).toBe(true)
    expect(parseExperimentArgs(['--check']).check).toBe(true)
    expect(parseExperimentArgs(['--out', 'reports/x.json']).outPath).toBe('reports/x.json')
    expect(parseExperimentArgs(['--out=reports/x.json']).outPath).toBe('reports/x.json')
    expect(parseExperimentArgs(['--help']).help).toBe(true)
    expect(() => parseExperimentArgs(['--out'])).toThrow()
    expect(() => parseExperimentArgs(['--out='])).toThrow()
    expect(() => parseExperimentArgs(['--check', '--dry-run'])).toThrow()
    expect(() => parseExperimentArgs(['--nope'])).toThrow()
  })
})

describe('documento dos experimentos', () => {
  it('arredonda números recursivamente sem mexer em inteiros/strings e preserva determinismo', () => {
    expect(roundNumbers(0.123456789, 4)).toBe(0.1235)
    expect(roundNumbers({ a: [1, 0.987654321], b: 'x', c: -0.5 })).toEqual({ a: [1, 0.98765432], b: 'x', c: -0.5 })
    const document = buildExperimentDocument({ experiments, baseline: annual, config: realConfig })
    expect(document.schemaVersion).toBe(EXPERIMENTS_SCHEMA_VERSION)
    expect(document.baseline.brier).toBe(0.61604051)
    expect(document.baseline.logLoss).toBe(1.02674637)
    expect(document.baseline.ece).toBe(0.00634404)
    expect(document.baseline.seasons).toEqual([{ year: 2012, matches: 3, brier: 0.64446123, logLoss: 1.06330123 }])
    expect(document.experiments.e1Decay.candidates[0].ece).toBe(0.01234568)
    expect(serializeExperimentDocument(document)).toBe(
      serializeExperimentDocument(buildExperimentDocument({ experiments, baseline: annual, config: realConfig })),
    )
  })

  it('resume o baseline e expõe as constantes efetivas', () => {
    expect(baselineSummaryDocument(annual)).toEqual({
      matches: 3,
      brier: 0.616040511,
      logLoss: 1.026746372,
      ece: 0.006344044,
      seasons: [{ year: 2012, matches: 3, brier: 0.644461234, logLoss: 1.063301234 }],
    })
    const document = buildExperimentDocument({ experiments, baseline: annual, config: realConfig })
    expect(document.constants.cutoffMatches).toBe(config.BACKTEST_CUTOFF)
    expect(document.constants.bootstrapSeed).toBe(config.BASELINE_BOOTSTRAP_SEED)
    expect(document.constants.bootstrapResamples).toBe(config.BASELINE_BOOTSTRAP_RESAMPLES)
    expect(document.constants.shrinkageCandidates).toEqual([...config.SHRINKAGE_CANDIDATES])
    expect(document.constants.xgBlendCandidates).toEqual([...config.XG_BLEND_CANDIDATES])
    expect(document.constants.xgBlendWeight).toBe(config.XG_BLEND_WEIGHT)
    expect(document.constants.gateRules).toEqual(experiments.gateRules)
  })

  it('mantém candidatos compactos, sem reliability e com semântica de passed por família', () => {
    const document = buildExperimentDocument({ experiments, baseline: annual, config: realConfig })
    const serialized = serializeExperimentDocument(document)
    expect(serialized).not.toContain('reliability')
    expect(serialized).not.toContain('brierByOutcome')
    expect(JSON.parse(serialized)).toEqual(document)

    const e1 = document.experiments.e1Decay
    expect(e1.selected).toEqual({ axis: 'historicalHalfLifeYears', value: 2.5 })
    expect(e1.passed).toBe(false)
    expect(e1.candidates[0]).toMatchObject({
      axis: 'historicalHalfLifeYears',
      value: 2.5,
      selected: true,
      selection: { matches: 559, brier: 0.49, logLoss: 0.99 },
      ece: 0.01234568,
      eceBaseline: 0.02,
      ecePassed: true,
      seasonsBetter: 10,
      seasonsTotal: 14,
      seasonsPassed: true,
      passed: false,
    })
    expect(e1.candidates[0].selection).not.toHaveProperty('extra')
    expect(e1.candidates[0].comparison).toMatchObject({
      referenceBrier: 0.5,
      candidateBrier: 0.49,
      deltaBrier: -0.01,
      referenceLogLoss: 1,
      candidateLogLoss: 0.99,
      deltaLogLoss: -0.01,
      candidateEce: 0.01,
      referenceEce: 0.02,
      accepted: false,
    })
    expect(e1.candidates[0].validation).toMatchObject({ deltaBrier: -0.01, accepted: true })

    const e3 = document.experiments.e3Promoted
    expect(e3.passed).toBe(true)
    expect(e3.candidates[0].passed).toBe(true)
    expect(e3.candidates[0].promotedComparison.accepted).toBe(true)
    expect(e3.candidates[0]).toMatchObject({ multiplier: 1, extraPriorMatches: 10, promotedMatches: 383 })

    const e4k = document.experiments.e4Shrinkage
    expect(e4k.passed).toBe(true)
    expect(e4k.candidates[0]).toMatchObject({
      kind: 'fixed',
      k: 12,
      value: 12,
      shrinkageByYear: { 2012: 12, 2013: 15 },
      passed: true,
    })

    const e4xg = document.experiments.e4XgWeight
    expect(e4xg.passed).toBe(true)
    expect(e4xg.selected).toEqual({ weight: 0.33 })
    expect(e4xg.candidates[0]).toMatchObject({
      weight: 0.33,
      selected: true,
      accepted: true,
      selection: { matches: 370, brier: 0.61184, logLoss: 1.0198 },
    })
    expect(e4xg.candidates[0].comparison.accepted).toBe(true)

    const e5dc = document.experiments.e5DixonColes
    expect(e5dc.passed).toBe(false)
    expect(e5dc.selected).toEqual({ kind: 'fixed', rho: 0, rhoByYear: { 2012: 0, 2013: 0 } })

    const e5cal = document.experiments.e5Calibration
    expect(e5cal.passed).toBe(false)
    expect(e5cal.selected).toEqual({ method: 'platt', temperatureByYear: { 2012: 1, 2013: 0.95 } })
    expect(e5cal.candidates[0]).toMatchObject({ method: 'platt', eceStrict: false, passed: false })

    const decimals = serialized.match(/\d+\.\d+/g) ?? []
    expect(decimals.every((literal) => literal.split('.')[1].length <= REPORT_DECIMALS)).toBe(true)
  })
})

describe('gravação e --check', () => {
  it('grava bytes idênticos em duas execuções, relê o JSON e o --check confere o arquivo gravado', async () => {
    const outputPath = join(workDir, 'experimentos.json')
    const first = await generatePredictionExperimentsReport({ load: syntheticLoad, outPath: outputPath })
    const second = await generatePredictionExperimentsReport({ load: syntheticLoad, outPath: outputPath, check: true })
    expect(first.wrote).toBe(true)
    expect(second.wrote).toBe(false)
    expect(second.checkMatched).toBe(true)
    expect(second.json).toBe(first.json)
    expect(JSON.parse(readFileSync(outputPath, 'utf8'))).toEqual(first.document)

    writeFileSync(outputPath, `${first.json}\n`)
    await expect(
      generatePredictionExperimentsReport({ load: syntheticLoad, outPath: outputPath, check: true }),
    ).rejects.toThrow()
  })

  it('--dry-run calcula sem escrever', async () => {
    const outputPath = join(workDir, 'dry.json')
    const result = await generatePredictionExperimentsReport({ load: syntheticLoad, outPath: outputPath, dryRun: true })
    expect(result.wrote).toBe(false)
    expect(() => readFileSync(outputPath, 'utf8')).toThrow()
  })
})
