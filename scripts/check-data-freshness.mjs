#!/usr/bin/env node
/**
 * Alarme de defasagem do pacote de dados versionado — independente de push.
 *
 * O alarme do Pages (`check-deploy-freshness.mjs`) só roda depois de um deploy;
 * quando o updater parou de empurrar, ele nunca executou e a defasagem ficou
 * dias em silêncio. Este script olha apenas para `ANALYTICAL_CUTOFF_UTC` em
 * `src/sourceMetadata.ts` e para o relógio: sem rede, sem dependências, sem
 * `npm ci` — roda num workflow agendado e fala por anotações do Actions.
 *
 * Uso:
 *   node scripts/check-data-freshness.mjs
 *   node scripts/check-data-freshness.mjs --max-age-hours=24
 *   node scripts/check-data-freshness.mjs --now=2026-11-25T00:00:00Z
 *   node scripts/check-data-freshness.mjs --cutoff=2026-11-19T13:05:52Z
 *   node scripts/check-data-freshness.mjs --now=2026-11-29T13:05:52Z
 *   node scripts/check-data-freshness.mjs --ignore-calendar
 *   node scripts/check-data-freshness.mjs --secondary-max-age-hours=168
 *   node scripts/check-data-freshness.mjs --ignore-secondary
 *   node scripts/check-data-freshness.mjs --season-complete
 *   node scripts/check-data-freshness.mjs --snapshots-dir=/tmp/fixture
 *
 * Temporada encerrada: `src/projectionData.ts` com `remainingFixtures` vazio e
 * `src/currentSeasonResults.ts` com 380 resultados é estado terminal — a regra
 * de 168h das secundárias não se aplica e o run explicita isso com `::notice::`.
 * `--season-complete` (ou `--season-complete=false`) força a decisão em teste.
 *
 * Idade sozinha não distingue "não houve jogo" de "o resultado se perdeu". Em
 * idade acima do limite, o alarme consulta os snapshots `espn-scoreboard-*.json`
 * e só reprova se houver partida **encerrada** com kickoff entre o corte e
 * `agora - 6h` — resultado que já deveria estar publicado. Sem esse jogo, o
 * corte pode ter parado por entressafra/parada e o run termina 0 com um
 * `::notice::` (o que também fecha a issue). `--ignore-calendar` desliga a
 * consulta e restaura a decisão só por idade; sem snapshot legível o alarme
 * também volta ao modo ruidoso e avisa com `::warning::`.
 *
 * Fontes secundárias: com jogo encerrado no pacote (`src/currentSeasonResults.ts`),
 * `ADVANCED_STATS_SOURCE.fetchedAt` acima de `--secondary-max-age-hours` (padrão
 * 168h) reprova com `::error::SECONDARY_STALE`; sem jogo, a regra não se aplica.
 * `--ignore-secondary` desliga a regra na entressafra e explica com `::notice::`.
 * Nenhuma das checagens faz requisição de rede: só lê os módulos gerados.
 *
 * Saída: `::notice::` quando fresco, `::error::` quando defasado. Códigos:
 * 0 = fresco, 1 = defasado, 2 = erro de parsing (corte ausente/inválido, flag
 * inválida). Nunca confunde "não consegui ler" com "está fresco".
 */

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  completedKickoffsFromScoreboard,
  DEFAULT_GRACE_HOURS,
  DEFAULT_SECONDARY_MAX_AGE_HOURS,
  expectedResultPending,
  isSecondaryStale,
  isStale,
  stalenessHours,
} from './lib/freshness.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const METADATA_PATH = join(ROOT, 'src/sourceMetadata.ts')
const ADVANCED_STATS_PATH = join(ROOT, 'src/advancedStats2026.ts')
const RESULTS_PATH = join(ROOT, 'src/currentSeasonResults.ts')
const PROJECTION_PATH = join(ROOT, 'src/projectionData.ts')
const SNAPSHOTS_DIR = join(ROOT, 'data/source-snapshots')
const SCOREBOARD_FILE_RE = /^espn-scoreboard-\d{4}-\d{2}-\d{2}\.json$/
const DEFAULT_MAX_AGE_HOURS = 24
/** Pacote final: 380 jogos disputados e nenhum pendente no calendário CBF. */
const SEASON_COMPLETE_RESULTS = 380

const EXIT_FRESH = 0
const EXIT_STALE = 1
const EXIT_PARSE_ERROR = 2

/** Anotação do GitHub Actions, com escape obrigatório de `%`, CR e LF. */
function annotate(level, message) {
  const escaped = String(message).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
  console.log(`::${level}::${escaped}`)
}

/** Valor de uma flag só na forma `--nome=valor`; `undefined` se ausente. */
function argValue(name) {
  const prefix = `--${name}=`
  const found = process.argv.slice(2).find((arg) => arg === `--${name}` || arg.startsWith(prefix))
  if (found == null) return undefined
  if (found === `--${name}`) throw new Error(`--${name} exige valor na forma --${name}=<valor>`)
  return found.slice(prefix.length)
}

const isIsoInstant = (value) => typeof value === 'string' && value.trim() !== '' && Number.isFinite(Date.parse(value))

/** Corte vigente: `--cutoff=` explícito ou o módulo TS do repositório. */
function resolveCutoff() {
  const explicit = argValue('cutoff') ?? process.env.ANALYTICAL_CUTOFF_UTC
  if (explicit != null) {
    if (!isIsoInstant(explicit)) throw new Error(`--cutoff inválido: ${JSON.stringify(explicit)}`)
    return { cutoffUtc: explicit, source: 'argumento' }
  }
  let source
  try {
    source = readFileSync(METADATA_PATH, 'utf8')
  } catch (error) {
    throw new Error(`não foi possível ler src/sourceMetadata.ts: ${error.message}`)
  }
  const match = source.match(/ANALYTICAL_CUTOFF_UTC\s*=\s*'([^']+)'/)
  if (!match) throw new Error('ANALYTICAL_CUTOFF_UTC não encontrado em src/sourceMetadata.ts')
  const cutoffUtc = match[1]
  if (!isIsoInstant(cutoffUtc)) {
    throw new Error(`ANALYTICAL_CUTOFF_UTC inválido em src/sourceMetadata.ts: ${JSON.stringify(cutoffUtc)}`)
  }
  return { cutoffUtc, source: 'src/sourceMetadata.ts' }
}

/**
 * Captura declarada de xG/cartões, lida do módulo gerado — sem rede.
 * O payload (≈62 KB) não é importado: só o campo `fetchedAt`.
 */
function resolveSecondaryCapture() {
  let source
  try {
    source = readFileSync(ADVANCED_STATS_PATH, 'utf8')
  } catch (error) {
    throw new Error(`não foi possível ler src/advancedStats2026.ts: ${error.message}`)
  }
  const match = source.match(/fetchedAt:\s*['"]([^'"]+)['"]/)
  if (!match) throw new Error('fetchedAt não encontrado em src/advancedStats2026.ts')
  const fetchedAt = match[1]
  if (!isIsoInstant(fetchedAt)) {
    throw new Error(`fetchedAt inválido em src/advancedStats2026.ts: ${JSON.stringify(fetchedAt)}`)
  }
  return { fetchedAt }
}

/** Jogos encerrados no pacote: cada registro de resultado é uma partida disputada. */
function resolveFinishedMatches() {
  let source
  try {
    source = readFileSync(RESULTS_PATH, 'utf8')
  } catch (error) {
    throw new Error(`não foi possível ler src/currentSeasonResults.ts: ${error.message}`)
  }
  return source.match(/kickoff:\s*['"]/g)?.length ?? 0
}

/**
 * Estado terminal do pacote: `remainingFixtures` vazio em
 * `src/projectionData.ts` **e** 380 resultados em `src/currentSeasonResults.ts`.
 * `--season-complete` força a decisão para teste determinístico; a forma
 * `--season-complete=false` força o contrário (prova a regra de 168h).
 */
function resolveSeasonComplete() {
  const args = process.argv.slice(2)
  if (args.includes('--season-complete') || args.includes('--season-complete=true')) {
    return { complete: true, finished: resolveFinishedMatches(), total: SEASON_COMPLETE_RESULTS, source: '--season-complete' }
  }
  if (args.includes('--season-complete=false')) {
    return { complete: false, finished: resolveFinishedMatches(), total: SEASON_COMPLETE_RESULTS, source: '--season-complete=false' }
  }

  let projectionSource
  try {
    projectionSource = readFileSync(PROJECTION_PATH, 'utf8')
  } catch (error) {
    throw new Error(`não foi possível ler src/projectionData.ts: ${error.message}`)
  }
  const match = projectionSource.match(/export const remainingFixtures:\s*RemainingFixture\[\]\s*=\s*\[([\s\S]*?)\]/)
  if (!match) throw new Error('remainingFixtures não encontrado em src/projectionData.ts')
  const remaining = (match[1].match(/\bround:/g) ?? []).length
  const finished = resolveFinishedMatches()
  return {
    complete: remaining === 0 && finished === SEASON_COMPLETE_RESULTS,
    remaining,
    finished,
    total: SEASON_COMPLETE_RESULTS,
    source: 'pacote',
  }
}

function resolveMaxAgeHours() {
  const raw = argValue('max-age-hours')
  if (raw == null || raw === '') return DEFAULT_MAX_AGE_HOURS
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`--max-age-hours inválido: ${JSON.stringify(raw)}`)
  return parsed
}

function resolveSecondaryMaxAgeHours() {
  const raw = argValue('secondary-max-age-hours')
  if (raw == null || raw === '') return DEFAULT_SECONDARY_MAX_AGE_HOURS
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`--secondary-max-age-hours inválido: ${JSON.stringify(raw)}`)
  }
  return parsed
}

function resolveNow() {
  const raw = argValue('now')
  if (raw == null || raw === '') return { instant: new Date(), source: 'relógio do runner' }
  if (!isIsoInstant(raw)) throw new Error(`--now inválido: ${JSON.stringify(raw)}`)
  return { instant: raw, source: 'argumento' }
}

/** Flag booleana, só na forma exata `--nome` (sem valor). */
const hasFlag = (name) => process.argv.slice(2).includes(`--${name}`)

function resolveSnapshotsDir() {
  const raw = argValue('snapshots-dir')
  if (raw == null || raw === '') return SNAPSHOTS_DIR
  return isAbsolute(raw) ? raw : resolve(process.cwd(), raw)
}

/**
 * Kickoffs concluídos dos snapshots de scoreboard — a evidência de calendário.
 *
 * `kickoffs: null` significa "não deu para ler": o chamador volta ao modo
 * ruidoso em vez de tratar ausência de leitura como ausência de jogo. Um
 * arquivo corrompido entre vários legíveis é reportado, mas não invalida a
 * evidência dos demais.
 */
function resolveCalendar(snapshotsDir) {
  let entries
  try {
    entries = readdirSync(snapshotsDir)
  } catch (error) {
    return { kickoffs: null, reason: `diretório de snapshots ilegível (${snapshotsDir}): ${error.code ?? error.message}` }
  }
  const files = entries.filter((file) => SCOREBOARD_FILE_RE.test(file)).sort()
  if (files.length === 0) return { kickoffs: null, reason: `nenhum espn-scoreboard-*.json em ${snapshotsDir}` }

  const kickoffs = []
  const failures = []
  let readable = 0
  for (const file of files) {
    try {
      const payload = JSON.parse(readFileSync(join(snapshotsDir, file), 'utf8'))
      readable += 1
      kickoffs.push(...completedKickoffsFromScoreboard(payload))
    } catch (error) {
      failures.push(`${file}: ${error.message}`)
    }
  }
  if (readable === 0) {
    return { kickoffs: null, reason: `nenhum snapshot legível em ${snapshotsDir} (${failures.length} falha(s))` }
  }
  return { kickoffs, files: readable, failures }
}

const formatHours = (hours) => (hours >= 0 ? `${hours.toFixed(1)}h` : `${hours.toFixed(1)}h (corte no futuro)`)

/**
 * Checagem das fontes secundárias, independente do frescor do pacote primário.
 * Emite `::error::SECONDARY_STALE` (e devolve `stale: true`) ou um `::notice::`
 * explicando por que a regra não se aplicou. Nunca faz rede.
 */
function evaluateSecondary({ now, maxAgeHours, season }) {
  if (season.complete) {
    annotate(
      'notice',
      `TEMPORADA_ENCERRADA: pacote final ${season.finished}/${season.total}; fontes secundárias não são cobradas por idade após o fim da temporada (regra de ${maxAgeHours}h suspensa).`,
    )
    return { stale: false }
  }

  if (hasFlag('ignore-secondary')) {
    annotate(
      'notice',
      'Checagem de fontes secundárias ignorada por --ignore-secondary (entressafra): xG/cartões e artilharia não bloqueiam este alarme.',
    )
    return { stale: false }
  }

  const capture = resolveSecondaryCapture()
  const finishedMatches = resolveFinishedMatches()
  if (finishedMatches === 0) {
    annotate(
      'notice',
      `Sem jogo encerrado no pacote: frescor das fontes secundárias não se aplica (entressafra). Captura de xG/cartões: ${capture.fetchedAt}.`,
    )
    return { stale: false }
  }

  const hours = stalenessHours({ cutoffUtc: capture.fetchedAt, now })
  if (hours == null) {
    throw new Error(`captura de xG/cartões inválida em src/advancedStats2026.ts: ${JSON.stringify(capture.fetchedAt)}`)
  }

  if (isSecondaryStale({ fetchedAt: capture.fetchedAt, now, maxAgeHours, finishedMatches, seasonComplete: season.complete })) {
    annotate(
      'error',
      `SECONDARY_STALE: xG/cartões capturados em ${capture.fetchedAt} (${formatHours(hours)}, limite ${maxAgeHours}h) com ${finishedMatches} jogo(s) encerrado(s) no pacote. Rode npm run update:data com rede para renovar a fonte secundária.`,
    )
    return { stale: true }
  }

  annotate(
    'notice',
    `Fontes secundárias em dia: xG/cartões capturados em ${capture.fetchedAt} (${formatHours(hours)} <= ${maxAgeHours}h) com ${finishedMatches} jogo(s) encerrado(s) no pacote.`,
  )
  return { stale: false }
}

function main() {
  let cutoff
  let maxAgeHours
  let secondaryMaxAgeHours
  let now
  let snapshotsDir
  let season
  let secondary
  try {
    cutoff = resolveCutoff()
    maxAgeHours = resolveMaxAgeHours()
    secondaryMaxAgeHours = resolveSecondaryMaxAgeHours()
    now = resolveNow()
    snapshotsDir = resolveSnapshotsDir()
    season = resolveSeasonComplete()
    secondary = evaluateSecondary({ now: now.instant, maxAgeHours: secondaryMaxAgeHours, season })
  } catch (error) {
    annotate('error', `Alarme de frescor não pôde avaliar o pacote: ${error.message}`)
    return EXIT_PARSE_ERROR
  }

  const hours = stalenessHours({ cutoffUtc: cutoff.cutoffUtc, now: now.instant })
  if (hours == null) {
    annotate('error', `Alarme de frescor não pôde avaliar o pacote: corte ${cutoff.cutoffUtc} não forma um instante válido`)
    return EXIT_PARSE_ERROR
  }

  const nowIso = new Date(now.instant).toISOString()
  const context = `corte ${cutoff.cutoffUtc} (${cutoff.source}) · agora ${nowIso} (${now.source}) · idade ${formatHours(hours)} · limite ${maxAgeHours}h`
  const stale = isStale({ cutoffUtc: cutoff.cutoffUtc, now: now.instant, maxAgeHours })

  if (!stale) {
    if (secondary.stale) return EXIT_STALE
    annotate('notice', `Pacote de dados em dia: ${context}.`)
    return EXIT_FRESH
  }

  const staleMessage = `Pacote de dados defasado: ${context}. Rode o updater (npm run update:data) e verifique o push do workflow.`

  if (hasFlag('ignore-calendar')) {
    annotate('notice', `Calendário ignorado por --ignore-calendar: decisão por idade crua (${formatHours(hours)} >= ${maxAgeHours}h).`)
    annotate('error', staleMessage)
    return EXIT_STALE
  }

  const calendar = resolveCalendar(snapshotsDir)
  if (calendar.kickoffs == null) {
    annotate('warning', `Decisão por idade crua: ${calendar.reason}. O alarme não distingue entressafra de resultado perdido; a idade ${formatHours(hours)} vence o limite ${maxAgeHours}h.`)
    annotate('error', staleMessage)
    return EXIT_STALE
  }
  for (const failure of calendar.failures) {
    annotate('warning', `Snapshot de scoreboard ignorado: ${failure}`)
  }

  if (expectedResultPending({ cutoffUtc: cutoff.cutoffUtc, now: now.instant, kickoffs: calendar.kickoffs })) {
    annotate(
      'error',
      `Pacote de dados defasado: ${context}. Há partida encerrada com kickoff na janela (corte, agora-${DEFAULT_GRACE_HOURS}h] e sem resultado no pacote; ${calendar.kickoffs.length} kickoff(s) concluído(s) lidos de ${calendar.files} snapshot(s). Rode o updater (npm run update:data) e verifique a conciliação e o push do workflow.`,
    )
    return EXIT_STALE
  }

  const publishByIso = new Date(Date.parse(nowIso) - DEFAULT_GRACE_HOURS * 3_600_000).toISOString()
  annotate(
    'notice',
    `Pacote sem resultado novo para publicar: ${context}. Nenhuma partida encerrada com kickoff entre o corte e ${publishByIso} (carência ${DEFAULT_GRACE_HOURS}h) em ${calendar.files} snapshot(s): entressafra/parada, não resultado perdido.`,
  )
  return secondary.stale ? EXIT_STALE : EXIT_FRESH
}

process.exitCode = main()
