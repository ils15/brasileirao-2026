/**
 * Contrato de `public/projecoes-2027.json`.
 *
 * O gerador roda `runProjection2027Raw` de verdade com 120 simulações
 * injetadas — 500 mil não pertencem à suíte. Os módulos `src/` são carregados
 * nativamente pelo Vite do Vitest, então o teste exercita o mesmo caminho do
 * script sem subir servidor SSR.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  DEFAULT_OUTPUT_2027,
  generateProjections2027,
  parseGenerateArgs2027,
} from './generate-projections-2027.mjs'
import {
  POSITION_SLOTS,
  PROJECTIONS_SCHEMA_VERSION,
  SCENARIO_COUNT,
  validateProjectionsDocument,
} from './lib/projectionsJson.mjs'
import * as projection2027 from '../src/projection2027.ts'
import * as projectionDerived from '../src/projectionDerived.ts'
import * as config from '../src/projectionConfig.ts'
import * as inputHash from '../src/projection2027InputHash.ts'
import * as metadata from '../src/sourceMetadata.ts'
import { parseProjectionsSnapshotEntry } from '../src/projectionsSnapshot.ts'

const SIMULATIONS = 120
const BACKTEST_SIMULATIONS = 20

const sourceModules = {
  projection2027,
  projectionDerived,
  config,
  inputHash,
  metadata,
}
const loadModules = async () => sourceModules

const workDir = mkdtempSync(join(tmpdir(), 'projecoes-2027-'))
afterAll(() => rmSync(workDir, { recursive: true, force: true }))

const firstPath = join(workDir, 'projecoes-2027-a.json')
const secondPath = join(workDir, 'projecoes-2027-b.json')
const result = await generateProjections2027({
  loadModules,
  simulations: SIMULATIONS,
  backtestSimulations: BACKTEST_SIMULATIONS,
  outPath: firstPath,
})
const document = result.document

describe('documento gerado da pré-temporada 2027', () => {
  it('passa na validação de schema do próprio gerador', () => {
    expect(validateProjectionsDocument(document)).toEqual([])
  })

  it('é gravado no destino e relido como JSON equivalente', () => {
    expect(result.wrote).toBe(true)
    expect(existsSync(firstPath)).toBe(true)
    expect(JSON.parse(readFileSync(firstPath, 'utf8'))).toEqual(document)
  })

  it('declara as constantes efetivas e o hash do pacote 2027', () => {
    expect(document.simulations).toBe(SIMULATIONS)
    expect(document.seed).toBe(config.SIMULATION_SEED)
    expect(document.backtestSimulations).toBe(BACKTEST_SIMULATIONS)
    expect(document.analyticalCutoffUtc).toBe(metadata.ANALYTICAL_CUTOFF_UTC)
    expect(document.generatedAt).toBe(inputHash.projection2027GeneratedAt())
    expect(document.inputHash).toBe(inputHash.computeProjection2027InputHash())
    expect(document.inputHash).toMatch(/^[0-9a-f]{16}$/)
  })

  it('publica os 20 clubes 2027 com contagens inteiras que somam as simulações', () => {
    expect(document.clubs.map((club) => club.id)).toEqual(projection2027.clubs2027Projection.map((club) => club.id))
    for (const club of document.clubs) {
      expect(club.currentPoints).toBe(0)
      expect(club.currentPosition).toBe(0)
      expect(club.positionCounts).toHaveLength(POSITION_SLOTS)
      expect(club.positionCounts[0]).toBe(0)
      expect(club.positionCounts.reduce((sum, count) => sum + count, 0)).toBe(SIMULATIONS)
      expect(club.scenarioCounts).toHaveLength(SCENARIO_COUNT)
      expect(club.scenarioCounts.map(({ scenarioKey }) => scenarioKey)).toEqual(
        Array.from({ length: SCENARIO_COUNT }, (_, key) => key),
      )
    }
    const rowsTotal = document.pointsByPosition.reduce(
      (sum, row) => sum + row.positionCounts.reduce((total, count) => total + count, 0),
      0,
    )
    expect(rowsTotal).toBe(SIMULATIONS * document.clubs.length)
  })

  it('é determinístico: duas execuções geram bytes idênticos', async () => {
    const second = await generateProjections2027({
      loadModules,
      simulations: SIMULATIONS,
      backtestSimulations: BACKTEST_SIMULATIONS,
      outPath: secondPath,
    })
    expect(second.json).toBe(result.json)
    expect(readFileSync(secondPath, 'utf8')).toBe(readFileSync(firstPath, 'utf8'))
  })

  it('o cliente consegue validar o artefato com o parser de snapshot vigente', () => {
    const parsed = parseProjectionsSnapshotEntry(JSON.parse(result.json))
    expect(parsed).not.toBeNull()
    expect(parsed.inputHash).toBe(inputHash.computeProjection2027InputHash())
    expect(parsed.raw.simulations).toBe(SIMULATIONS)
    expect(parsed.raw.clubs).toHaveLength(document.clubs.length)
  })

  it('--dry-run simula e não escreve arquivo', async () => {
    const dryPath = join(workDir, 'nao-deve-existir.json')
    const dry = await generateProjections2027({
      loadModules,
      simulations: SIMULATIONS,
      backtestSimulations: BACKTEST_SIMULATIONS,
      outPath: dryPath,
      dryRun: true,
    })
    expect(dry.wrote).toBe(false)
    expect(existsSync(dryPath)).toBe(false)
    expect(dry.json).toBe(result.json)
  })
})

describe('argumentos e destino padrão', () => {
  it('default é public/projecoes-2027.json', () => {
    expect(DEFAULT_OUTPUT_2027).toBe('public/projecoes-2027.json')
    expect(parseGenerateArgs2027([])).toEqual({
      dryRun: false,
      outPath: DEFAULT_OUTPUT_2027,
      help: false,
    })
  })

  it('aceita --dry-run, --out e --out= e rejeita argumento desconhecido', () => {
    expect(parseGenerateArgs2027(['--dry-run', '--out', '/tmp/a.json'])).toMatchObject({
      dryRun: true,
      outPath: '/tmp/a.json',
    })
    expect(parseGenerateArgs2027(['--out=/tmp/b.json'])).toMatchObject({ outPath: '/tmp/b.json' })
    expect(parseGenerateArgs2027(['--help'])).toMatchObject({ help: true })
    expect(() => parseGenerateArgs2027(['--desconhecido'])).toThrow(/desconhecido/i)
    expect(() => parseGenerateArgs2027(['--out'])).toThrow(/--out/)
    expect(PROJECTIONS_SCHEMA_VERSION).toBe(2)
  })
})
