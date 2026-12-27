#!/usr/bin/env node
/**
 * Coletor da Tabela Básica 2027 da CBF + sonda da Tabela Detalhada.
 *
 * Fonte: CMS público da CBF (`championship-documents`, slug
 * `campeonato-brasileiro/serie-a/2027`). Para cada execução:
 *   1. valida o calendário versionado (`data/serie-a-2027.json`) com
 *      `validateScheduleRows`;
 *   2. seleciona o documento "Tabela Básica"/"Complemento de Tabela" mais
 *      recente e baixa o PDF;
 *   3. compara o SHA-256 com o snapshot versionado. Conteúdo idêntico é
 *      reedição válida: atualiza `url`/`collected` no JSON preservando `sha256`
 *      e as 380 fixtures. Conteúdo diferente **falha alto** — sem parser de
 *      PDF no projeto, publicar fixtures novas exigiria revisão manual;
 *   4. informa se a Tabela Detalhada já foi publicada (`published`), sem
 *      inventar dados quando só existe a tabela básica.
 *
 * Uso:
 *   node scripts/collect-2027-table.mjs                 # coleta e grava se mudou
 *   node scripts/collect-2027-table.mjs --check         # valida, sem escrever
 *   node scripts/collect-2027-table.mjs --dry-run       # coleta, mostra diff
 *   node scripts/collect-2027-table.mjs --offline --check   # só snapshots locais
 *   node scripts/collect-2027-table.mjs --today=2026-12-27
 *   node scripts/collect-2027-table.mjs --documents-file=<payload.json>  # fixture/teste
 */

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { validateScheduleRows } from '../src/scheduleValidation.ts'
import {
  CBF_CMS_DOCUMENTS_URL,
  detailTableStatus,
  documentsFromCmsPayload,
  pickBasicTableDocument,
} from './lib/season2027Table.mjs'
import {
  SEASON_2027_SNAPSHOT_PATH,
  SEASON_2027_TABLE_PATH,
} from './lib/season2027Pipeline.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export function parseCollect2027Args(argv = []) {
  const options = { check: false, dryRun: false, offline: false, today: null, documentsFile: null, pdfFile: null, url: CBF_CMS_DOCUMENTS_URL }
  for (const arg of argv) {
    if (typeof arg !== 'string' || arg === '') throw new Error(`Argumento inválido: ${JSON.stringify(arg)}`)
    if (arg === '--check') { options.check = true; continue }
    if (arg === '--dry-run') { options.dryRun = true; continue }
    if (arg === '--offline') { options.offline = true; continue }
    if (arg.startsWith('--today=')) {
      const value = arg.slice('--today='.length)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`--today inválido: ${JSON.stringify(value)}`)
      options.today = value
      continue
    }
    if (arg.startsWith('--documents-file=')) {
      options.documentsFile = arg.slice('--documents-file='.length)
      if (options.documentsFile === '') throw new Error('--documents-file exige um caminho')
      continue
    }
    if (arg.startsWith('--pdf-file=')) {
      options.pdfFile = arg.slice('--pdf-file='.length)
      if (options.pdfFile === '') throw new Error('--pdf-file exige um caminho')
      continue
    }
    if (arg.startsWith('--documents-url=')) {
      options.url = arg.slice('--documents-url='.length)
      if (options.url === '') throw new Error('--documents-url exige uma URL')
      continue
    }
    throw new Error(`Argumento desconhecido: ${arg}`)
  }
  if (options.check && options.dryRun) throw new Error('--check e --dry-run são incompatíveis')
  if (options.offline && options.documentsFile) throw new Error('--offline e --documents-file são incompatíveis')
  return options
}

async function fetchBuffer(url) {
  const response = await fetch(url, { headers: { 'user-agent': 'brasileirao-2026-collector/1.0' } })
  if (!response.ok) throw new Error(`Falha ao baixar ${url}: HTTP ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

export async function collect2027Table(options, { rootDir = root, fetchImpl = fetchBuffer } = {}) {
  const tablePath = join(rootDir, SEASON_2027_TABLE_PATH)
  const snapshotPath = join(rootDir, SEASON_2027_SNAPSHOT_PATH)
  if (!existsSync(tablePath)) throw new Error(`${SEASON_2027_TABLE_PATH} ausente`)
  if (!existsSync(snapshotPath)) throw new Error(`${SEASON_2027_SNAPSHOT_PATH} ausente`)

  const tableText = readFileSync(tablePath, 'utf8')
  const table = JSON.parse(tableText)
  validateScheduleRows(table.fixtures, table.clubs)
  if (table.year !== 2027) throw new Error(`Tabela 2027 com ano inválido: ${table.year}`)

  const snapshotBytes = readFileSync(snapshotPath)
  const snapshotSha = createHash('sha256').update(snapshotBytes).digest('hex')
  if (table.sha256 !== snapshotSha) {
    throw new Error(`sha256 do JSON (${table.sha256}) diverge do snapshot (${snapshotSha}) — corrija antes de coletar`)
  }

  let documents = null
  if (options.documentsFile) {
    documents = documentsFromCmsPayload(JSON.parse(readFileSync(options.documentsFile, 'utf8')))
  } else if (!options.offline) {
    const payload = JSON.parse((await fetchImpl(options.url)).toString('utf8'))
    documents = documentsFromCmsPayload(payload)
  }

  let basic = null
  let pdfBytes = snapshotBytes
  let detail = null
  if (documents) {
    basic = pickBasicTableDocument(documents)
    if (!basic.url) throw new Error(`Documento da Tabela Básica sem URL: id ${basic.id}`)
    detail = detailTableStatus(documents)
    if (options.pdfFile) {
      pdfBytes = readFileSync(options.pdfFile)
    } else if (!options.offline && !options.documentsFile) {
      pdfBytes = await fetchImpl(basic.url)
    }
  } else {
    detail = {
      published: false,
      document: null,
      source: 'offline: CMS não consultado',
      note: '--offline valida apenas o pacote local; a sonda da Tabela Detalhada exige rede.',
    }
  }

  const downloadedSha = createHash('sha256').update(pdfBytes).digest('hex')
  if (basic && downloadedSha !== snapshotSha) {
    throw new Error(
      `Nova Tabela Básica 2027 tem conteúdo diferente (sha256 ${downloadedSha} ≠ ${snapshotSha}); `
      + 'revisão manual das 380 fixtures é necessária antes de atualizar data/serie-a-2027.json — nada foi publicado.',
    )
  }

  const today = options.today ?? new Date().toISOString().slice(0, 10)
  const nextTable = basic
    ? { ...table, url: basic.url, collected: today }
    : table
  const nextText = `${JSON.stringify(nextTable, null, 2)}\n`
  const changed = nextText !== tableText

  if (options.check || options.dryRun) {
    return {
      changed,
      wrote: false,
      url: nextTable.url,
      sha256: table.sha256,
      fixtures: table.fixtures.length,
      clubs: Object.keys(table.clubs).length,
      downloadedSha256: downloadedSha,
      basic: basic ? { id: basic.id, title: basic.title, createdAt: basic.createdAt, fileName: basic.fileName } : null,
      detailed: detail,
    }
  }

  if (changed) writeFileSync(tablePath, nextText)
  return {
    changed,
    wrote: changed,
    url: nextTable.url,
    sha256: table.sha256,
    fixtures: table.fixtures.length,
    clubs: Object.keys(table.clubs).length,
    downloadedSha256: downloadedSha,
    basic: basic ? { id: basic.id, title: basic.title, createdAt: basic.createdAt, fileName: basic.fileName } : null,
    detailed: detail,
  }
}

async function main() {
  const options = parseCollect2027Args(process.argv.slice(2))
  const result = await collect2027Table(options)
  console.log(JSON.stringify(result))
  console.log(
    options.check || options.dryRun
      ? `Tabela Básica 2027 ${result.changed ? 'mudaria' : 'idêntica'}: ${result.fixtures} jogos, sha256 ${result.sha256.slice(0, 12)}…; Tabela Detalhada publicada: ${result.detailed.published ? 'sim' : 'não'}.`
      : `Tabela Básica 2027 ${result.wrote ? 'atualizada' : 'sem mudança'}; Tabela Detalhada publicada: ${result.detailed.published ? 'sim' : 'não'}.`,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`Coletor 2027 abortado: ${error.message}`)
    process.exit(1)
  })
}
