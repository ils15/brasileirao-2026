#!/usr/bin/env node
/**
 * Baseline de previsões (P1) — imprime e grava o documento determinístico que
 * os experimentos P2 comparam contra (`reports/baseline-previsoes.json`).
 *
 * O baseline é o backtest walk-forward existente, sem mudar λ:
 *   1. anual 2012–2025 (variante de produção casa/fora, k walk-forward) —
 *      Brier H/E/F, log-loss e reliability por temporada e agregado;
 *   2. por rodada de 2026 (blend xG × gols) — mesmas métricas por peso candidato.
 * A comparação entre candidato e referência é bootstrap pareado por partida com
 * semente fixa (`BASELINE_BOOTSTRAP_SEED`).
 *
 * Uso:
 *   node scripts/prediction-baseline.mjs            # grava reports/baseline-previsoes.json
 *   node scripts/prediction-baseline.mjs --dry-run  # calcula e imprime, sem escrever
 *   node scripts/prediction-baseline.mjs --check    # falha (exit 1) se o arquivo divergir
 *   node scripts/prediction-baseline.mjs --out <caminho>
 *
 * Runner: como `generate-projections.mjs`, carrega `src/` via `vite` SSR
 * (`createServer().ssrLoadModule`) porque não há `tsx`/`vite-node` na árvore.
 * O JSON não tem timestamp: o mesmo pacote de dados gera os mesmos bytes.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export const DEFAULT_OUTPUT = 'reports/baseline-previsoes.json'
export const BASELINE_SCHEMA_VERSION = 1
/** Casas decimais gravadas no documento (floats determinísticos, mas sensíveis a ulp entre engines). */
export const REPORT_DECIMALS = 8

const SOURCE_MODULES = {
  baseline: '/src/predictionBaseline.ts',
  config: '/src/projectionConfig.ts',
}

/**
 * Carrega os módulos TS por Vite SSR. Devolve `close()` — o servidor de
 * transformação precisa ser fechado ou o processo não termina.
 */
export async function loadBaselineModules() {
  const { createServer } = await import('vite')
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'error',
  })
  try {
    const [baseline, config] = await Promise.all(
      Object.values(SOURCE_MODULES).map((path) => server.ssrLoadModule(path)),
    )
    return { baseline, config, close: () => server.close() }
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
export function parseBaselineArgs(argv = []) {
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

function calibrationDocument(metrics) {
  return {
    matches: metrics.matches,
    brier: metrics.brier,
    brierByOutcome: metrics.brierByOutcome,
    logLoss: metrics.logLoss,
    calibration: metrics.calibration,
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
    brierBootstrap: comparison.brierBootstrap,
    logLossBootstrap: comparison.logLossBootstrap,
    accepted: comparison.accepted,
  }
}

/**
 * Monta o documento JSON a partir dos resultados já calculados. Função pura:
 * o teste exercita a serialização sem rodar o walk-forward inteiro.
 */
export function buildBaselineDocument({ annual, xgBlend, config }) {
  return roundNumbers({
    schemaVersion: BASELINE_SCHEMA_VERSION,
    constants: {
      cutoffMatches: config.BACKTEST_CUTOFF,
      bootstrapSeed: config.BASELINE_BOOTSTRAP_SEED,
      bootstrapResamples: config.BASELINE_BOOTSTRAP_RESAMPLES,
      shrinkageCandidates: [...config.SHRINKAGE_CANDIDATES],
      xgBlendCandidates: [...config.XG_BLEND_CANDIDATES],
      xgBlendWeight: config.XG_BLEND_WEIGHT,
      xgMinCoveredMatches: config.XG_MIN_COVERED_MATCHES,
    },
    annual: {
      protocol: annual.protocol,
      variant: annual.variant,
      cutoffMatches: annual.cutoffMatches,
      matches: annual.matches,
      productionShrinkageMatches: annual.productionShrinkageMatches,
      metrics: calibrationDocument(annual.metrics),
      reference: calibrationDocument(annual.reference),
      vsReference: comparisonDocument(annual.vsReference),
      seasons: annual.seasons.map((season) => ({
        year: season.year,
        matches: season.matches,
        trainingMatches: season.trainingMatches,
        shrinkageMatches: season.shrinkageMatches,
        metrics: calibrationDocument(season.metrics),
        reference: calibrationDocument(season.reference),
      })),
    },
    xgBlend: {
      protocol: xgBlend.protocol,
      matches: xgBlend.matches,
      coveredMatches: xgBlend.coveredMatches,
      unmatchedMatches: xgBlend.unmatchedMatches,
      eligible: xgBlend.eligible,
      productionWeight: xgBlend.productionWeight,
      productionShrinkageMatches: xgBlend.productionShrinkageMatches,
      bestWeight: xgBlend.bestWeight,
      byWeight: [...xgBlend.metricsByWeight.entries()].map(([weight, metrics]) => ({
        weight,
        metrics: calibrationDocument(metrics),
      })),
      productionVsGoalsOnly: comparisonDocument(xgBlend.productionVsGoalsOnly),
      rounds: xgBlend.rounds.map((round) => ({
        round: round.round,
        matches: round.matches,
        byWeight: [...round.metricsByWeight.entries()].map(([weight, metrics]) => ({
          weight,
          brier: metrics.brier,
          logLoss: metrics.logLoss,
        })),
      })),
    },
  })
}

export function serializeBaselineDocument(document) {
  return `${JSON.stringify(document, null, 2)}\n`
}

const DEFAULT_LOAD = async () => {
  const modules = await loadBaselineModules()
  return { modules, close: modules.close }
}

/**
 * Calcula o baseline, monta e (opcionalmente) grava o documento.
 * `load` é injetável para o teste não precisar subir o Vite SSR.
 */
export async function generateBaselineReport(options = {}) {
  const {
    load = DEFAULT_LOAD,
    outPath = DEFAULT_OUTPUT,
    dryRun = false,
    check = false,
  } = options
  const startedAt = Date.now()
  const { modules, close } = await load()
  try {
    const { baseline, config } = modules
    const annual = baseline.runAnnualBaseline()
    const xgBlend = baseline.runXgBlendBaseline()
    const document = buildBaselineDocument({ annual, xgBlend, config })
    const json = serializeBaselineDocument(document)
    const absoluteOutPath = resolve(root, outPath)
    let checkMatched = null
    if (check) {
      if (!existsSync(absoluteOutPath)) throw new Error(`--check sem arquivo para comparar: ${outPath}`)
      checkMatched = readFileSync(absoluteOutPath, 'utf8') === json
      if (!checkMatched) {
        throw new Error(`baseline divergiu de ${outPath} — rode \`npm run baseline:predictions\` e revise o diff`)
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

const HELP = `Gera reports/baseline-previsoes.json (baseline P1 do walk-forward).

  node scripts/prediction-baseline.mjs [--dry-run] [--check] [--out <caminho>]

  --dry-run        calcula e imprime sem escrever arquivo
  --check          recalcula e falha (exit 1) se divergir do arquivo gravado
  --out <caminho>  destino (default: ${DEFAULT_OUTPUT}), relativo à raiz do repo
  --help, -h       esta mensagem

O baseline não altera o modelo: usa as mesmas dobras de src/modelBacktest.ts.
As constantes vêm de src/projectionConfig.ts (semente fixa do bootstrap).`

async function main() {
  const options = parseBaselineArgs(process.argv.slice(2))
  if (options.help) {
    console.log(HELP)
    return
  }
  const result = await generateBaselineReport(options)
  const document = result.document
  const metrics = document.annual.metrics
  const comparison = document.annual.vsReference
  console.log(
    `baseline anual: ${document.annual.matches} jogos · ${document.annual.seasons.length} temporadas · k=${document.annual.productionShrinkageMatches}`,
  )
  console.log(
    `modelo casa/fora: Brier ${metrics.brier.toFixed(5)} (H ${metrics.brierByOutcome.home.toFixed(5)} · E ${metrics.brierByOutcome.draw.toFixed(5)} · F ${metrics.brierByOutcome.away.toFixed(5)}) · log-loss ${metrics.logLoss.toFixed(5)} · ECE ${metrics.calibration.ece.toFixed(5)}`,
  )
  console.log(
    `referência H/E/F: Brier ${comparison.referenceBrier.toFixed(5)} · log-loss ${comparison.referenceLogLoss.toFixed(5)} · ΔBrier ${comparison.deltaBrier.toFixed(5)} (IC95% ${comparison.brierBootstrap.lower95.toFixed(5)} a ${comparison.brierBootstrap.upper95.toFixed(5)})`,
  )
  console.log(
    `blend xG: ${document.xgBlend.matches} jogos · ${document.xgBlend.rounds.length} rodadas · w=${document.xgBlend.productionWeight} → Brier ${document.xgBlend.productionVsGoalsOnly.candidateBrier.toFixed(5)} vs w=0 ${document.xgBlend.productionVsGoalsOnly.referenceBrier.toFixed(5)} (Δ ${document.xgBlend.productionVsGoalsOnly.deltaBrier.toFixed(5)})`,
  )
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
    console.error(`Falha no baseline de previsões: ${error.message}`)
    process.exit(1)
  })
}
