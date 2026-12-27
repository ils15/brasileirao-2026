#!/usr/bin/env node
/**
 * Relatório dos experimentos P2 (E1–E5) sobre o baseline walk-forward —
 * grava o documento determinístico `reports/experimentos-previsoes.json`.
 *
 * Os cálculos vivem em `src/predictionExperiments.ts`; o baseline comparado
 * vem de `runAnnualBaseline()` (`src/predictionBaseline.ts`). O documento é
 * compacto: nunca inclui reliability/ForecastMetrics completos.
 *
 * Uso:
 *   node scripts/prediction-experiments.mjs            # grava o relatório
 *   node scripts/prediction-experiments.mjs --dry-run  # calcula e imprime, sem escrever
 *   node scripts/prediction-experiments.mjs --check    # falha (exit 1) se o arquivo divergir
 *   node scripts/prediction-experiments.mjs --out <caminho>
 *
 * Runner: como `generate-projections.mjs`, carrega `src/` via `vite` SSR
 * (`createServer().ssrLoadModule`) porque não há `tsx`/`vite-node` na árvore.
 * O JSON não tem timestamp: o mesmo pacote de dados gera os mesmos bytes.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export const DEFAULT_OUTPUT = 'reports/experimentos-previsoes.json'
export const EXPERIMENTS_SCHEMA_VERSION = 1
/** Casas decimais gravadas no documento (floats determinísticos, mas sensíveis a ulp entre engines). */
export const REPORT_DECIMALS = 8

const SOURCE_MODULES = {
  experiments: '/src/predictionExperiments.ts',
  baseline: '/src/predictionBaseline.ts',
  config: '/src/projectionConfig.ts',
}

/**
 * Carrega os módulos TS por Vite SSR. Devolve `close()` — o servidor de
 * transformação precisa ser fechado ou o processo não termina.
 */
export async function loadExperimentModules() {
  const { createServer } = await import('vite')
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'error',
  })
  try {
    const [experiments, baseline, config] = await Promise.all(
      Object.values(SOURCE_MODULES).map((path) => server.ssrLoadModule(path)),
    )
    return { experiments, baseline, config, close: () => server.close() }
  } catch (error) {
    await server.close()
    throw error
  }
}

/**
 * Parser puro dos argumentos. `--out` aceita `<caminho>` e `=<caminho>`.
 *
 * @param {string[]} argv argumentos após o nome do script
 * @returns {{dryRun: boolean, check: boolean, outPath: string, help: boolean}}
 */
export function parseExperimentArgs(argv = []) {
  const options = { dryRun: false, check: false, outPath: DEFAULT_OUTPUT, help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (typeof arg !== 'string' || arg === '') throw new Error(`Argumento inválido: ${JSON.stringify(arg)}`)
    if (arg === '--dry-run') {
      options.dryRun = true
      continue
    }
    if (arg === '--check') {
      options.check = true
      continue
    }
    if (arg === '--help' || arg === '-h') {
      options.help = true
      continue
    }
    if (arg === '--out') {
      const value = argv[index + 1]
      if (typeof value !== 'string' || value === '') throw new Error('--out exige um caminho: --out <caminho>')
      options.outPath = value
      index += 1
      continue
    }
    if (arg.startsWith('--out=')) {
      const value = arg.slice('--out='.length)
      if (value === '') throw new Error('--out exige um caminho: --out=<caminho>')
      options.outPath = value
      continue
    }
    throw new Error(`Argumento desconhecido: ${arg}`)
  }
  if (options.check && options.dryRun) throw new Error('--check e --dry-run são exclusivos')
  return options
}

/** Arredonda recursivamente números finitos; chaves seguem a ordem de inserção. */
export function roundNumbers(value, decimals = REPORT_DECIMALS) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const factor = 10 ** decimals
    return Math.round(value * factor) / factor
  }
  if (Array.isArray(value)) return value.map((entry) => roundNumbers(entry, decimals))
  if (value && typeof value === 'object') {
    const rounded = {}
    for (const [key, entry] of Object.entries(value)) rounded[key] = roundNumbers(entry, decimals)
    return rounded
  }
  return value
}

/** Resumo compacto do baseline anual — só o necessário para comparar os experimentos. */
export function baselineSummaryDocument(annual) {
  return {
    matches: annual.matches,
    brier: annual.metrics.brier,
    logLoss: annual.metrics.logLoss,
    ece: annual.metrics.calibration.ece,
    seasons: annual.seasons.map((season) => ({
      year: season.year,
      matches: season.matches,
      brier: season.metrics.brier,
      logLoss: season.metrics.logLoss,
    })),
  }
}

function selectionDocument(selection) {
  return {
    matches: selection.matches,
    brier: selection.brier,
    logLoss: selection.logLoss,
  }
}

function bootstrapDocument(bootstrap) {
  return {
    matches: bootstrap.matches,
    resamples: bootstrap.resamples,
    seed: bootstrap.seed,
    delta: bootstrap.delta,
    lower95: bootstrap.lower95,
    upper95: bootstrap.upper95,
    probabilityBetter: bootstrap.probabilityBetter,
  }
}

function comparisonDocument(comparison) {
  return {
    referenceBrier: comparison.reference.brier,
    candidateBrier: comparison.candidate.brier,
    deltaBrier: comparison.deltaBrier,
    referenceLogLoss: comparison.reference.logLoss,
    candidateLogLoss: comparison.candidate.logLoss,
    deltaLogLoss: comparison.deltaLogLoss,
    candidateEce: comparison.candidate.calibration.ece,
    referenceEce: comparison.reference.calibration.ece,
    brierBootstrap: bootstrapDocument(comparison.brierBootstrap),
    logLossBootstrap: bootstrapDocument(comparison.logLossBootstrap),
    accepted: comparison.accepted,
  }
}

function validationDocument(comparison) {
  return {
    deltaBrier: comparison.deltaBrier,
    brierBootstrap: bootstrapDocument(comparison.brierBootstrap),
    deltaLogLoss: comparison.deltaLogLoss,
    logLossBootstrap: bootstrapDocument(comparison.logLossBootstrap),
    accepted: comparison.accepted,
  }
}

function copyRecord(record) {
  return record === null || record === undefined ? null : { ...record }
}

function e1Parameter(candidate) {
  return { axis: candidate.axis, value: candidate.value }
}

function e2Parameter(candidate) {
  return { alpha: candidate.alpha }
}

function e3Parameter(candidate) {
  return {
    multiplier: candidate.multiplier,
    extraPriorMatches: candidate.extraPriorMatches,
    promotedMatches: candidate.promotedMatches,
  }
}

function e4ShrinkageParameter(candidate) {
  return {
    kind: candidate.kind,
    k: candidate.k,
    value: candidate.value,
    shrinkageByYear: copyRecord(candidate.shrinkageByYear),
  }
}

function e4XgWeightParameter(candidate) {
  return { weight: candidate.weight }
}

function e5DixonColesParameter(candidate) {
  return {
    kind: candidate.kind,
    rho: candidate.rho,
    rhoByYear: copyRecord(candidate.rhoByYear),
  }
}

function e5CalibrationParameter(candidate) {
  return {
    method: candidate.method,
    temperatureByYear: copyRecord(candidate.temperatureByYear),
  }
}

function gatedCandidateDocument(candidate, parameter, options = {}) {
  const gate = candidate.gate
  const { passed = gate.passed, ...extras } = options
  return {
    ...parameter,
    selected: Boolean(candidate.selected),
    selection: selectionDocument(gate.selection),
    comparison: comparisonDocument(gate.comparison),
    ece: gate.ece,
    eceBaseline: gate.eceBaseline,
    ecePassed: gate.ecePassed,
    seasonsBetter: gate.seasonsBetter,
    seasonsTotal: gate.seasonsTotal,
    seasonsPassed: gate.seasonsPassed,
    validation: validationDocument(gate.validation),
    passed,
    ...extras,
  }
}

function gatedFamily(result, parameterOf, candidateOptions = () => ({})) {
  const candidates = result.candidates.map((candidate) => (
    gatedCandidateDocument(candidate, parameterOf(candidate), candidateOptions(candidate))
  ))
  return {
    candidates,
    selected: result.selected ? parameterOf(result.selected) : null,
  }
}

function e4XgFamily(result) {
  const candidates = result.candidates.map((candidate) => ({
    weight: candidate.weight,
    selected: Boolean(candidate.selected),
    selection: selectionDocument(candidate.selection),
    comparison: comparisonDocument(candidate.comparison),
    accepted: candidate.accepted,
  }))
  return {
    candidates,
    selected: result.selected ? e4XgWeightParameter(result.selected) : null,
  }
}

/**
 * Monta o documento JSON a partir dos resultados já calculados. Função pura:
 * o teste exercita a serialização sem rodar o walk-forward inteiro.
 */
export function buildExperimentDocument({ experiments, baseline, config }) {
  const e1Decay = gatedFamily(experiments.e1Decay, e1Parameter)
  const e2Elo = gatedFamily(experiments.e2Elo, e2Parameter)
  const e3Promoted = gatedFamily(experiments.e3Promoted, e3Parameter, (candidate) => ({
    promotedComparison: comparisonDocument(candidate.promotedComparison),
    passed: candidate.passed,
  }))
  const e4Shrinkage = gatedFamily(experiments.e4Shrinkage, e4ShrinkageParameter)
  const e4XgWeight = e4XgFamily(experiments.e4XgWeight)
  const e5DixonColes = gatedFamily(experiments.e5DixonColes, e5DixonColesParameter)
  const e5Calibration = gatedFamily(experiments.e5Calibration, e5CalibrationParameter, (candidate) => ({
    eceStrict: candidate.eceStrict,
    passed: candidate.passed,
  }))

  return roundNumbers({
    schemaVersion: EXPERIMENTS_SCHEMA_VERSION,
    constants: {
      cutoffMatches: config.BACKTEST_CUTOFF,
      bootstrapSeed: config.BASELINE_BOOTSTRAP_SEED,
      bootstrapResamples: config.BASELINE_BOOTSTRAP_RESAMPLES,
      shrinkageCandidates: [...config.SHRINKAGE_CANDIDATES],
      xgBlendCandidates: [...config.XG_BLEND_CANDIDATES],
      xgBlendWeight: config.XG_BLEND_WEIGHT,
      gateRules: { ...experiments.gateRules },
    },
    baseline: baselineSummaryDocument(baseline),
    experiments: {
      e1Decay: {
        ...e1Decay,
        passed: Boolean(experiments.e1Decay.selected?.gate.passed),
      },
      e2Elo: {
        ...e2Elo,
        passed: Boolean(experiments.e2Elo.selected?.gate.passed),
      },
      e3Promoted: {
        ...e3Promoted,
        passed: experiments.e3Promoted.candidates.some((candidate) => candidate.passed === true),
      },
      e4Shrinkage: {
        ...e4Shrinkage,
        passed: Boolean(experiments.e4Shrinkage.selected?.gate.passed),
      },
      e4XgWeight: {
        ...e4XgWeight,
        passed: experiments.e4XgWeight.candidates.some((candidate) => candidate.accepted === true),
      },
      e5DixonColes: {
        ...e5DixonColes,
        passed: Boolean(experiments.e5DixonColes.selected?.gate.passed),
      },
      e5Calibration: {
        ...e5Calibration,
        passed: experiments.e5Calibration.candidates.some((candidate) => candidate.passed === true),
      },
    },
  })
}

export function serializeExperimentDocument(document) {
  return `${JSON.stringify(document, null, 2)}\n`
}

const DEFAULT_LOAD = async () => {
  const modules = await loadExperimentModules()
  return { modules, close: modules.close }
}

/**
 * Calcula os experimentos, monta e (opcionalmente) grava o documento.
 * `load` é injetável para o teste não precisar subir o Vite SSR.
 */
export async function generatePredictionExperimentsReport(options = {}) {
  const {
    load = DEFAULT_LOAD,
    outPath = DEFAULT_OUTPUT,
    dryRun = false,
    check = false,
  } = options
  const startedAt = Date.now()
  const { modules, close } = await load()
  try {
    const { experiments, baseline, config } = modules
    const experimentResult = experiments.runPredictionExperiments()
    const annual = baseline.runAnnualBaseline()
    const document = buildExperimentDocument({
      experiments: experimentResult,
      baseline: annual,
      config,
    })
    const json = serializeExperimentDocument(document)
    const absoluteOutPath = resolve(root, outPath)
    let checkMatched = null
    if (check) {
      if (!existsSync(absoluteOutPath)) throw new Error(`--check sem arquivo para comparar: ${outPath}`)
      checkMatched = readFileSync(absoluteOutPath, 'utf8') === json
      if (!checkMatched) {
        throw new Error(`experimentos divergiram de ${outPath} — rode \`npm run experiments:predictions\` e revise o diff`)
      }
    }
    if (!dryRun && !check) {
      mkdirSync(dirname(absoluteOutPath), { recursive: true })
      writeFileSync(absoluteOutPath, json)
    }
    return {
      document,
      json,
      bytes: Buffer.byteLength(json, 'utf8'),
      outPath: absoluteOutPath,
      wrote: !dryRun && !check,
      checkMatched,
      durationMs: Date.now() - startedAt,
    }
  } finally {
    await close?.()
  }
}

const HELP = `Gera reports/experimentos-previsoes.json (experimentos P2 E1–E5).

  node scripts/prediction-experiments.mjs [--dry-run] [--check] [--out <caminho>]

  --dry-run        calcula e imprime sem escrever arquivo
  --check          recalcula e falha (exit 1) se divergir do arquivo gravado
  --out <caminho>  destino (default: ${DEFAULT_OUTPUT}), relativo à raiz do repo
  --help, -h       esta mensagem

Os experimentos não alteram o modelo de produção; cada família é julgada pelo
gate comum contra o baseline anual (bootstrap pareado com semente fixa).`

function formatInterval(bootstrap) {
  return `IC95% ${bootstrap.lower95.toFixed(5)} a ${bootstrap.upper95.toFixed(5)}`
}

function selectedCandidate(family) {
  return family.candidates.find((candidate) => candidate.selected) ?? null
}

const FAMILY_LABELS = {
  e1Decay: 'E1Decay',
  e2Elo: 'E2Elo',
  e3Promoted: 'E3Promoted',
  e4Shrinkage: 'E4Shrinkage',
  e4XgWeight: 'E4XgWeight',
  e5DixonColes: 'E5DixonColes',
  e5Calibration: 'E5Calibration',
}

function describeParameter(key, parameter) {
  if (!parameter) return 'nenhum'
  switch (key) {
    case 'e1Decay':
      return `${parameter.axis}=${parameter.value}`
    case 'e2Elo':
      return `alpha=${parameter.alpha}`
    case 'e3Promoted':
      return `multiplier=${parameter.multiplier}, extraPriorMatches=${parameter.extraPriorMatches}`
    case 'e4Shrinkage':
      return `${parameter.kind} k=${parameter.k === null ? 'política' : parameter.k} (média ${parameter.value.toFixed(2)})`
    case 'e4XgWeight':
      return `w=${parameter.weight}`
    case 'e5DixonColes':
      return `${parameter.kind} rho=${parameter.rho === null ? 'estimado' : parameter.rho}`
    case 'e5Calibration':
      return parameter.method
    default:
      return JSON.stringify(parameter)
  }
}

function gatedSummaryLine(key, family) {
  const candidate = selectedCandidate(family)
  const label = `${FAMILY_LABELS[key]} (${describeParameter(key, family.selected)})`
  if (!candidate) return `${label}: sem candidato selecionado → rejeitado`
  const comparison = candidate.comparison
  const validation = candidate.validation
  const verdict = family.passed ? 'PASS' : 'rejeitado'
  return [
    `${label}: ΔBrier ${comparison.deltaBrier.toFixed(5)} (${formatInterval(comparison.brierBootstrap)})`,
    `Δlog-loss ${comparison.deltaLogLoss.toFixed(5)} (${formatInterval(comparison.logLossBootstrap)})`,
    `ECE ${candidate.ece.toFixed(5)} vs ${candidate.eceBaseline.toFixed(5)}`,
    `temporadas ${candidate.seasonsBetter}/${candidate.seasonsTotal}`,
    `validação ΔBrier ${validation.deltaBrier.toFixed(5)} (${formatInterval(validation.brierBootstrap)})`,
    `→ ${verdict}`,
  ].join(' · ')
}

function xgWeightSummaryLine(family) {
  const candidate = selectedCandidate(family)
  const label = `E4XgWeight (${describeParameter('e4XgWeight', family.selected)})`
  if (!candidate) return `${label}: sem candidato selecionado → rejeitado`
  const comparison = candidate.comparison
  const verdict = family.passed ? 'PASS' : 'rejeitado'
  return [
    `${label}: ΔBrier ${comparison.deltaBrier.toFixed(5)} (${formatInterval(comparison.brierBootstrap)})`,
    `Δlog-loss ${comparison.deltaLogLoss.toFixed(5)} (${formatInterval(comparison.logLossBootstrap)})`,
    `ECE ${comparison.candidateEce.toFixed(5)} vs ${comparison.referenceEce.toFixed(5)}`,
    `→ ${verdict}`,
  ].join(' · ')
}

async function main() {
  const options = parseExperimentArgs(process.argv.slice(2))
  if (options.help) {
    console.log(HELP)
    return
  }
  const result = await generatePredictionExperimentsReport(options)
  const document = result.document
  const baseline = document.baseline
  console.log(
    `baseline: ${baseline.matches} jogos · ${baseline.seasons.length} temporadas · Brier ${baseline.brier.toFixed(5)} · log-loss ${baseline.logLoss.toFixed(5)} · ECE ${baseline.ece.toFixed(5)}`,
  )
  for (const key of Object.keys(FAMILY_LABELS)) {
    const family = document.experiments[key]
    console.log(key === 'e4XgWeight' ? xgWeightSummaryLine(family) : gatedSummaryLine(key, family))
  }
  const passedFamilies = Object.values(document.experiments).filter((family) => family.passed).length
  console.log(`experimentos aceitos: ${passedFamilies} de ${Object.keys(FAMILY_LABELS).length} famílias`)
  const kilobytes = (result.bytes / 1024).toFixed(1)
  if (options.check) {
    console.log(`CHECK OK: ${result.outPath.replace(`${root}/`, '')} confere (${kilobytes} KB) em ${result.durationMs} ms`)
  } else if (result.wrote) {
    console.log(`escrito: ${result.outPath.replace(`${root}/`, '')} (${kilobytes} KB) em ${result.durationMs} ms`)
  } else {
    console.log(`DRY RUN: nada escrito (${kilobytes} KB) em ${result.durationMs} ms`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`Falha no relatório de experimentos: ${error.message}`)
    process.exit(1)
  })
}
