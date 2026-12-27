/**
 * Fluxo do updater para a temporada 2027.
 *
 * Reusa os parsers/validações puros de `scripts/lib/dataPipeline.mjs` com o
 * calendário de `data/serie-a-2027.json` (380 fixtures validadas) e grava o
 * módulo `src/season2027Results.ts` — sem tocar em nenhum artefato de 2026.
 *
 * Pré-temporada (hoje antes da primeira data da tabela básica): no-op seguro,
 * sem fetch, sem escrita e sem commit. Em temporada: coleta Football-Data +
 * ESPN, concilia com o calendário, valida integridade, grava módulo/snapshots
 * e log (`docs/atualizacoes-2027.md`) e, se autorizado, commita.
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  computeRemaining,
  formatBrazilLocalIso,
  mergeResults,
  parseEspnScoreboard,
  parseFootballDataCsv,
  parsePackagedResults,
  summarizeEspnFootballDataCoverage,
  validateIntegrity,
} from './lib/dataPipeline.mjs'
import {
  SEASON_2027_ESPN_URL,
  SEASON_2027_FOOTBALL_DATA_SNAPSHOT,
  SEASON_2027_FOOTBALL_DATA_URL,
  SEASON_2027_LOG_PATH,
  SEASON_2027_RESULTS_PATH,
  SEASON_2027_SNAPSHOT_PATH,
  SEASON_2027_TABLE_PATH,
  first2027FixtureDate,
  parseSeason2027Cutoff,
  renderSeason2027Log,
  renderSeason2027Results,
  scheduleFrom2027Table,
} from './lib/season2027Pipeline.mjs'
import { fixtureDateRange } from './lib/seasonCalendar.mjs'

const DATA_PATHS_2027 = [
  SEASON_2027_RESULTS_PATH,
  'data/source-snapshots',
  SEASON_2027_LOG_PATH,
]

function sha256Text(text) {
  return createHash('sha256').update(text).digest('hex')
}

function addDays(isoDate, days) {
  const date = new Date(`${isoDate}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

async function fetchText(url) {
  const response = await fetch(url, { headers: { 'user-agent': 'brasileirao-2026-updater/1.0' } })
  if (!response.ok) throw new Error(`Falha ao baixar ${url}: HTTP ${response.status}`)
  return response.text()
}

function runGate(command, root) {
  const run = spawnSync('sh', ['-c', command], { cwd: root, stdio: 'inherit' })
  if (run.error) throw run.error
  if (run.status !== 0) throw new Error(`Gate falhou (${command}): saída ${run.status}`)
}

export function loadSeason2027Context(root) {
  const tablePath = join(root, SEASON_2027_TABLE_PATH)
  if (!existsSync(tablePath)) return null
  const table = JSON.parse(readFileSync(tablePath, 'utf8'))
  if (table.year !== 2027 || !Array.isArray(table.fixtures) || table.fixtures.length !== 380) return null
  return { table, range: fixtureDateRange(table.fixtures) }
}

export async function runSeason2027Update({ root, options, today, phase, log = (line) => console.log(line) }) {
  // Import tardio: fixtures do fluxo 2026 (sem tabela 2027) não precisam deste módulo TS.
  const { validateScheduleRows } = await import('../src/scheduleValidation.ts')
  const tablePath = join(root, SEASON_2027_TABLE_PATH)
  if (!existsSync(tablePath)) throw new Error(`${SEASON_2027_TABLE_PATH} ausente; temporada 2027 não configurada`)
  const table = JSON.parse(readFileSync(tablePath, 'utf8'))
  validateScheduleRows(table.fixtures, table.clubs)
  const schedule = scheduleFrom2027Table(table)
  const range = fixtureDateRange(table.fixtures)

  if (phase === 'pre-season') {
    log(`::notice::PRÉ-TEMPORADA 2027 sem jogos até ${range.start}; nada a coletar.`)
    return { exitCode: 0, outcome: 'pre-season' }
  }

  const resultsPath = join(root, SEASON_2027_RESULTS_PATH)
  const previousModule = existsSync(resultsPath) ? readFileSync(resultsPath, 'utf8') : null
  const existingResults = previousModule ? parsePackagedResults(previousModule) : []

  if (!options.force && existingResults.length === schedule.length && computeRemaining(existingResults, schedule).length === 0) {
    log(`::notice::TEMPORADA_ENCERRADA 2027 pacote final ${existingResults.length}/${schedule.length} já publicado; nada a coletar.`)
    return { exitCode: 0, outcome: 'complete' }
  }

  const firstDate = first2027FixtureDate(table)
  const cutoffUtc = options.cutoff ?? (previousModule ? parseSeason2027Cutoff(previousModule) : null) ?? `${firstDate}T00:00:00Z`
  if (!cutoffUtc) throw new Error('Corte da temporada 2027 ausente no módulo e sem --cutoff')
  const lastCutoffDate = cutoffUtc.slice(0, 10)
  if (today < lastCutoffDate) {
    log('Corte empacotado 2027 é posterior ao dia atual; nada a atualizar.')
    return { exitCode: 0, outcome: 'future-cutoff' }
  }

  const snapshotsDir = join(root, 'data/source-snapshots')
  const localCsv = join(root, SEASON_2027_FOOTBALL_DATA_SNAPSHOT)
  const useLocalCsv = existsSync(localCsv) && (options.dryRun || !process.env.FETCH)
  let csvText
  if (useLocalCsv) {
    csvText = readFileSync(localCsv, 'utf8')
  } else if (options.offline) {
    if (!existsSync(localCsv)) throw new Error(`--offline exige snapshot local ausente: ${SEASON_2027_FOOTBALL_DATA_SNAPSHOT}`)
    csvText = readFileSync(localCsv, 'utf8')
  } else {
    csvText = await fetchText(SEASON_2027_FOOTBALL_DATA_URL)
  }

  const espnMatches = []
  const espnSnapshots = new Map()
  for (let date = lastCutoffDate; date <= today; date = addDays(date, 1)) {
    const localJson = join(snapshotsDir, `espn-scoreboard-${date}.json`)
    let jsonText
    const useLocalJson = existsSync(localJson) && (options.dryRun || !process.env.FETCH)
    if (useLocalJson) {
      jsonText = readFileSync(localJson, 'utf8')
    } else if (options.offline) {
      if (!existsSync(localJson)) throw new Error(`--offline exige snapshot local ausente: espn-scoreboard-${date}.json`)
      jsonText = readFileSync(localJson, 'utf8')
    } else {
      jsonText = await fetchText(`${SEASON_2027_ESPN_URL}${date.replaceAll('-', '')}`)
      espnSnapshots.set(date, jsonText)
    }
    espnMatches.push(...parseEspnScoreboard(jsonText, { cutoffUtc: `${today}T23:59:59Z` }))
  }

  const fdMatches = parseFootballDataCsv(csvText, { seasonYear: 2027, cutoffDate: today })
  const incoming = [...fdMatches, ...espnMatches]
  const { merged, added, rejected } = mergeResults({ schedule, existing: existingResults, incoming, seasonLabel: '2027' })
  if (rejected.length > 0) {
    const pairs = rejected.map(({ match, reason }) => `- ${match.home} × ${match.away}: ${reason}`).join('\n')
    throw new Error(`Coleta rejeitada: ${rejected.length} par(es) fora do calendário CBF 2027; nada foi publicado.\n${pairs}`)
  }
  log(`Novos efetivos 2027: ${added.length} (FD ${fdMatches.length}, ESPN ${espnMatches.length}) · rejeitados: ${rejected.length}`)

  if (incoming.length === 0 || added.length === 0) {
    log('Sem resultado novo de 2027; nada a publicar.')
    return { exitCode: 0, outcome: 'no-new-results' }
  }

  const remaining = computeRemaining(merged, schedule)
  validateIntegrity({ schedule, results: merged, remaining })
  log(`Integridade 2027 ok: ${merged.length} disputados + ${remaining.length} pendentes = ${schedule.length}`)

  if (options.dryRun) {
    log('DRY RUN 2027: nenhum arquivo foi escrito.')
    for (const match of added) {
      log(`  + ${match.home} ${match.homeGoals}–${match.awayGoals} ${match.away} (${match.source} ${match.sourceRef})`)
    }
    return { exitCode: 0, outcome: 'dry-run', added: added.length }
  }

  const now = new Date().toISOString()
  const cutoffNewUtc = `${now.slice(0, 19)}Z`
  const coverage = summarizeEspnFootballDataCoverage(merged, fdMatches)
  const espnContents = new Map(
    readdirSync(snapshotsDir)
      .filter((file) => /^espn-scoreboard-2027-\d{2}-\d{2}\.json$/.test(file))
      .map((file) => [file, readFileSync(join(snapshotsDir, file), 'utf8')]),
  )
  for (const [date, jsonText] of espnSnapshots) {
    espnContents.set(`espn-scoreboard-${date}.json`, jsonText)
  }
  const espnFiles = [...espnContents.keys()].sort()
  const metadata = {
    generatedAt: now,
    cutoffUtc: cutoffNewUtc,
    footballDataSha256: sha256Text(csvText),
    rows2027: (csvText.match(/,2027,/g) ?? []).length,
    espnSha256: sha256Text(espnFiles.map((file) => espnContents.get(file)).join('|')),
    espnCount: coverage.espnCount,
    espnMissingFromFootballDataCount: coverage.espnMissingFromFootballDataCount,
    espnFiles: espnFiles.map((file) => `data/source-snapshots/${file}`).join(' | '),
    cbfBasicUrl: table.url,
    cbfBasicSha256: table.sha256,
    cbfBasicIssued: table.issued,
    cbfBasicCollected: table.collected,
  }
  const rendered = renderSeason2027Results({ results: merged, metadata })
  if (rendered === previousModule) {
    log('Conteúdo regenerado idêntico ao empacotado; nada a publicar.')
    return { exitCode: 0, outcome: 'identical' }
  }

  mkdirSync(snapshotsDir, { recursive: true })
  writeFileSync(resultsPath, rendered)
  writeFileSync(localCsv, csvText)
  for (const [date, jsonText] of espnSnapshots) {
    writeFileSync(join(snapshotsDir, `espn-scoreboard-${date}.json`), jsonText)
  }

  const logPath = join(root, SEASON_2027_LOG_PATH)
  mkdirSync(join(root, 'docs'), { recursive: true })
  const previousLog = existsSync(logPath) ? readFileSync(logPath, 'utf8') : null
  const resultsAfter = merged.length
  const pendingAfter = remaining.length
  writeFileSync(logPath, renderSeason2027Log({
    previous: previousLog,
    entry: {
      date: today,
      added,
      generatedAt: now,
      totals: {
        resultsBefore: resultsAfter - added.length,
        resultsAfter,
        pendingBefore: pendingAfter + added.length,
        pendingAfter,
      },
    },
  }))

  log(`Módulo 2027 atualizado: ${SEASON_2027_RESULTS_PATH} (+${added.length} resultados, corte ${cutoffNewUtc}).`)
  runGate(options.testCommand, root)

  if (options.noCommit) {
    log(`--no-commit: gate aprovado, git add/commit não executados (${options.testCommand}).`)
    return { exitCode: 0, outcome: 'written-no-commit', added: added.length }
  }

  execFileSync('git', ['add', ...DATA_PATHS_2027], { cwd: root, stdio: 'inherit' })
  execFileSync('git', ['commit', '-m', `data: atualização 2027 ${today} (+${added.length} resultados)`], { cwd: root, stdio: 'inherit' })
  log('Commit 2027 criado. O workflow faz push, build e deploy.')
  return { exitCode: 0, outcome: 'published', added: added.length }
}
