/**
 * Contrato de `reports/baseline-previsoes.json` (baseline P1).
 *
 * O documento é montado a partir de resumos já calculados; aqui a carga real do
 * walk-forward é substituída por um resumo sintético (o cálculo de verdade é
 * coberto por `src/predictionBaseline.test.ts` e conferido contra
 * `runFeatureBacktest`/`runXgBlendAblation`). Assim o teste do script é rápido e
 * verifica argumentos, arredondamento determinístico, gravação e `--check`.
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  BASELINE_SCHEMA_VERSION,
  DEFAULT_OUTPUT,
  REPORT_DECIMALS,
  buildBaselineDocument,
  generateBaselineReport,
  parseBaselineArgs,
  roundNumbers,
  serializeBaselineDocument,
} from './prediction-baseline.mjs'
import * as config from '../src/projectionConfig.ts'

const workDir = mkdtempSync(join(tmpdir(), 'baseline-previsoes-'))
afterAll(() => rmSync(workDir, { recursive: true, force: true }))

const metrics = (brier) => ({
  matches: 3,
  brier,
  brierByOutcome: { home: brier / 3, draw: brier / 3, away: brier / 3 },
  logLoss: 1.000000001,
  calibration: {
    ece: 0.0123456789,
    byOutcome: { home: 0.01, draw: 0.02, away: 0.03 },
    reliability: {
      bins: [{ lower: 0.2, upper: 0.3, samples: 3, meanPredicted: 0.25, observedFrequency: 0.333333333333, gap: 0.083333333333, weight: 1 }],
      samples: 9,
      ece: 0.0123456789,
    },
  },
})

const bootstrap = { matches: 3, resamples: 10, seed: config.BASELINE_BOOTSTRAP_SEED, delta: -0.01, lower95: -0.02, upper95: 0.001, probabilityBetter: 0.7 }
const bootstrapResult = () => ({ ...bootstrap })
const comparison = {
  reference: metrics(0.5),
  candidate: metrics(0.49),
  deltaBrier: -0.01,
  deltaLogLoss: -0.01,
  brierBootstrap: bootstrapResult(),
  logLossBootstrap: bootstrapResult(),
  accepted: false,
}

const annual = {
  protocol: 'annual-walk-forward',
  variant: 'home-away',
  cutoffMatches: config.BACKTEST_CUTOFF,
  matches: 3,
  productionShrinkageMatches: 12,
  metrics: metrics(0.49),
  reference: metrics(0.5),
  vsReference: comparison,
  seasons: [{
    year: 2012,
    matches: 3,
    trainingMatches: 4,
    shrinkageMatches: 12,
    metrics: metrics(0.49),
    reference: metrics(0.5),
  }],
}

const xgBlend = {
  protocol: 'xg-blend-round-walk-forward',
  matches: 3,
  coveredMatches: 4,
  unmatchedMatches: 0,
  eligible: true,
  productionWeight: config.XG_BLEND_WEIGHT,
  productionShrinkageMatches: 12,
  bestWeight: config.XG_BLEND_WEIGHT,
  metricsByWeight: new Map([[0, metrics(0.51)], [config.XG_BLEND_WEIGHT, metrics(0.49)]]),
  productionVsGoalsOnly: comparison,
  rounds: [{ round: 2, matches: 3, metricsByWeight: new Map([[0, metrics(0.51)], [config.XG_BLEND_WEIGHT, metrics(0.49)]]) }],
}

const realConfig = {
  BACKTEST_CUTOFF: config.BACKTEST_CUTOFF,
  BASELINE_BOOTSTRAP_SEED: config.BASELINE_BOOTSTRAP_SEED,
  BASELINE_BOOTSTRAP_RESAMPLES: config.BASELINE_BOOTSTRAP_RESAMPLES,
  SHRINKAGE_CANDIDATES: config.SHRINKAGE_CANDIDATES,
  XG_BLEND_CANDIDATES: config.XG_BLEND_CANDIDATES,
  XG_BLEND_WEIGHT: config.XG_BLEND_WEIGHT,
  XG_MIN_COVERED_MATCHES: config.XG_MIN_COVERED_MATCHES,
}

const syntheticLoad = async () => ({
  modules: { baseline: { runAnnualBaseline: () => annual, runXgBlendBaseline: () => xgBlend }, config: realConfig },
  close: async () => {},
})

describe('parser de argumentos', () => {
  it('aceita --dry-run, --check, --out e --help e rejeita combinações inválidas', () => {
    expect(parseBaselineArgs([])).toEqual({ dryRun: false, check: false, outPath: DEFAULT_OUTPUT, help: false })
    expect(parseBaselineArgs(['--dry-run']).dryRun).toBe(true)
    expect(parseBaselineArgs(['--check']).check).toBe(true)
    expect(parseBaselineArgs(['--out', 'reports/x.json']).outPath).toBe('reports/x.json')
    expect(parseBaselineArgs(['--out=reports/x.json']).outPath).toBe('reports/x.json')
    expect(parseBaselineArgs(['--help']).help).toBe(true)
    expect(() => parseBaselineArgs(['--out'])).toThrow()
    expect(() => parseBaselineArgs(['--out='])).toThrow()
    expect(() => parseBaselineArgs(['--check', '--dry-run'])).toThrow()
    expect(() => parseBaselineArgs(['--nope'])).toThrow()
  })
})

describe('documento do baseline', () => {
  it('arredonda números recursivamente sem mexer em inteiros/strings e preserva determinismo', () => {
    expect(roundNumbers(0.123456789, 4)).toBe(0.1235)
    expect(roundNumbers({ a: [1, 0.987654321], b: 'x', c: -0.5 })).toEqual({ a: [1, 0.98765432], b: 'x', c: -0.5 })
    const document = buildBaselineDocument({ annual, xgBlend, config: realConfig })
    expect(document.schemaVersion).toBe(BASELINE_SCHEMA_VERSION)
    expect(document.annual.metrics.brier).toBe(0.49)
    expect(document.annual.metrics.logLoss).toBe(1.0)
    expect(document.annual.metrics.calibration.ece).toBe(0.01234568)
    expect(document.annual.metrics.calibration.reliability.bins[0].observedFrequency).toBe(0.33333333)
    expect(document.annual.vsReference.brierBootstrap.seed).toBe(config.BASELINE_BOOTSTRAP_SEED)
    expect(serializeBaselineDocument(document)).toBe(serializeBaselineDocument(buildBaselineDocument({ annual, xgBlend, config: realConfig })))
  })

  it('expõe as constantes efetivas e converte Maps em listas ordenadas', () => {
    const document = buildBaselineDocument({ annual, xgBlend, config: realConfig })
    expect(document.constants.cutoffMatches).toBe(config.BACKTEST_CUTOFF)
    expect(document.constants.bootstrapSeed).toBe(config.BASELINE_BOOTSTRAP_SEED)
    expect(document.constants.bootstrapResamples).toBe(config.BASELINE_BOOTSTRAP_RESAMPLES)
    expect(document.constants.xgBlendWeight).toBe(config.XG_BLEND_WEIGHT)
    expect(document.constants.shrinkageCandidates).toEqual([...config.SHRINKAGE_CANDIDATES])
    expect(document.annual.seasons.map(({ year }) => year)).toEqual([2012])
    expect(document.xgBlend.byWeight.map(({ weight }) => weight)).toEqual([0, config.XG_BLEND_WEIGHT])
    expect(document.xgBlend.rounds.map(({ round }) => round)).toEqual([2])
    expect(document.xgBlend.rounds[0].byWeight[0]).toEqual({ weight: 0, brier: 0.51, logLoss: 1 })
    const decimals = JSON.stringify(document).match(/\d+\.\d+/g) ?? []
    expect(decimals.every((literal) => literal.split('.')[1].length <= REPORT_DECIMALS)).toBe(true)
  })
})

describe('gravação e --check', () => {
  it('grava bytes idênticos em duas execuções, relê o JSON e o --check confere o arquivo gravado', async () => {
    const outputPath = join(workDir, 'baseline.json')
    const first = await generateBaselineReport({ load: syntheticLoad, outPath: outputPath })
    const second = await generateBaselineReport({ load: syntheticLoad, outPath: outputPath, check: true })
    expect(first.wrote).toBe(true)
    expect(second.wrote).toBe(false)
    expect(second.checkMatched).toBe(true)
    expect(second.json).toBe(first.json)
    expect(JSON.parse(readFileSync(outputPath, 'utf8'))).toEqual(first.document)

    writeFileSync(outputPath, `${first.json}\n`)
    await expect(generateBaselineReport({ load: syntheticLoad, outPath: outputPath, check: true })).rejects.toThrow()
  })

  it('--dry-run calcula sem escrever', async () => {
    const outputPath = join(workDir, 'dry.json')
    const result = await generateBaselineReport({ load: syntheticLoad, outPath: outputPath, dryRun: true })
    expect(result.wrote).toBe(false)
    expect(() => readFileSync(outputPath, 'utf8')).toThrow()
  })
})
