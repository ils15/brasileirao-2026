#!/usr/bin/env node
/**
 * Gera `public/projecoes-2027.json` — projeção pré-temporada da Série A 2027
 * pelo MESMO motor da projeção 2026 (`runProjection2027Raw` →
 * `runMonteCarloProjection`, 500.000 simulações, semente fixa
 * `SIMULATION_SEED`, cenário G-5…G-9 derivado das 16 combinações).
 *
 * O documento usa o mesmo contrato de `public/projecoes.json` (`schemaVersion`
 * 2, contagens inteiras), com `inputHash` próprio do pacote 2027
 * (`computeProjection2027InputHash`) e `generatedAt` determinístico da captura
 * do pacote (`data/serie-a-2027.json` collected), nunca o relógio da execução:
 * duas execuções sobre o mesmo pacote produzem bytes idênticos.
 *
 * Uso:
 *   node scripts/generate-projections-2027.mjs            # escreve public/projecoes-2027.json
 *   node scripts/generate-projections-2027.mjs --dry-run  # simula e não escreve
 *   node scripts/generate-projections-2027.mjs --out=/tmp/p2027.json
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  buildProjectionsDocument,
  serializeProjectionsDocument,
  validateProjectionsDocument,
} from './lib/projectionsJson.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export const DEFAULT_OUTPUT_2027 = 'public/projecoes-2027.json'

const SOURCE_MODULES = {
  projection2027: '/src/projection2027.ts',
  projectionDerived: '/src/projectionDerived.ts',
  config: '/src/projectionConfig.ts',
  inputHash: '/src/projection2027InputHash.ts',
  metadata: '/src/sourceMetadata.ts',
}

export async function loadProjection2027Modules() {
  const { createServer } = await import('vite')
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'error',
  })
  try {
    const [projection2027, projectionDerived, config, inputHash, metadata] = await Promise.all(
      Object.values(SOURCE_MODULES).map((path) => server.ssrLoadModule(path)),
    )
    return { projection2027, projectionDerived, config, inputHash, metadata, close: () => server.close() }
  } catch (error) {
    await server.close()
    throw error
  }
}

export function parseGenerateArgs2027(argv = []) {
  const options = { dryRun: false, outPath: DEFAULT_OUTPUT_2027, help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (typeof arg !== 'string' || arg === '') throw new Error(`Argumento inválido: ${JSON.stringify(arg)}`)
    if (arg === '--dry-run') {
      options.dryRun = true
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
  return options
}

/**
 * Roda a simulação 2027 de produção e monta (opcionalmente grava) o documento.
 * `loadModules` é injetável para os testes rodarem poucas simulações sem Vite.
 */
export async function generateProjections2027(options = {}) {
  const {
    loadModules = loadProjection2027Modules,
    simulations,
    seed,
    backtestSimulations,
    outPath = DEFAULT_OUTPUT_2027,
    dryRun = false,
    generatedAt,
  } = options
  const startedAt = Date.now()
  const modules = await loadModules()
  try {
    const effectiveSimulations = simulations ?? modules.config.SIMULATION_COUNT
    const effectiveSeed = seed ?? modules.config.SIMULATION_SEED
    const effectiveBacktest = backtestSimulations ?? modules.config.BACKTEST_SIMULATIONS

    const raw = modules.projection2027.runProjection2027Raw({
      simulations: effectiveSimulations,
      seed: effectiveSeed,
      backtestSimulations: effectiveBacktest,
    })
    const document = buildProjectionsDocument({
      raw,
      scenarioCounts: modules.projectionDerived.scenarioCountsFrom,
      cutoffUtc: modules.metadata.ANALYTICAL_CUTOFF_UTC,
      generatedAt: generatedAt ?? modules.inputHash.projection2027GeneratedAt(),
      inputHash: modules.inputHash.computeProjection2027InputHash(),
      backtestSimulations: effectiveBacktest,
    })
    const problems = validateProjectionsDocument(document)
    if (problems.length > 0) {
      throw new Error(`Documento de projeções 2027 inválido:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
    }
    const json = serializeProjectionsDocument(document)
    const absoluteOutPath = resolve(root, outPath)
    if (!dryRun) {
      mkdirSync(dirname(absoluteOutPath), { recursive: true })
      writeFileSync(absoluteOutPath, json)
    }
    return {
      document,
      json,
      bytes: Buffer.byteLength(json, 'utf8'),
      outPath: absoluteOutPath,
      wrote: !dryRun,
      durationMs: Date.now() - startedAt,
    }
  } finally {
    await modules.close?.()
  }
}

const HELP = `Gera public/projecoes-2027.json (projeção Monte Carlo pré-temporada 2027).

  node scripts/generate-projections-2027.mjs [--dry-run] [--out <caminho>]

  --dry-run        simula e valida sem escrever arquivo
  --out <caminho>  destino (default: ${DEFAULT_OUTPUT_2027}), relativo à raiz do repo
  --help, -h       esta mensagem

As constantes (simulações, semente, backtest) vêm de src/projectionConfig.ts e
valem as mesmas da projeção 2026; o pacote de entrada são as 380 fixtures de
data/serie-a-2027.json e o treino 2012–2025 + 2026 final.`

async function main() {
  const options = parseGenerateArgs2027(process.argv.slice(2))
  if (options.help) {
    console.log(HELP)
    return
  }
  const result = await generateProjections2027({ outPath: options.outPath, dryRun: options.dryRun })
  const document = result.document
  const kilobytes = (result.bytes / 1024).toFixed(1)
  console.log(
    `projeções 2027: ${document.simulations} simulações · semente ${document.seed} · backtest ${document.backtestSimulations}/temporada`,
  )
  console.log(`hash de entrada 2027: ${document.inputHash} · corte de treino ${document.analyticalCutoffUtc}`)
  console.log(`clubes: ${document.clubs.length} · pontos distintos: ${document.pointsByPosition.length}`)
  if (result.wrote) {
    console.log(`escrito: ${result.outPath.replace(`${root}/`, '')} (${kilobytes} KB) em ${result.durationMs} ms`)
  } else {
    console.log(`DRY RUN: nada escrito (${kilobytes} KB) em ${result.durationMs} ms`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`Falha ao gerar projeções 2027: ${error.message}`)
    process.exit(1)
  })
}
