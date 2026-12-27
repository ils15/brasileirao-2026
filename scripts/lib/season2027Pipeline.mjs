/**
 * Contrato de dados da temporada 2027 da Série A no pipeline.
 *
 * Funções puras: o calendário vem da tabela básica CBF já versionada em
 * `data/serie-a-2027.json` (380 fixtures, validada por `validateScheduleRows`)
 * e os resultados coletados viram o módulo gerado `src/season2027Results.ts`
 * no mesmo formato de `src/currentSeasonResults.ts` — assim
 * `parsePackagedResults`, `mergeResults` e `validateIntegrity` são reusados
 * sem uma segunda implementação.
 */

import { formatBrazilLocalIso } from './dataPipeline.mjs'

export const SEASON_2027_YEAR = 2027
export const SEASON_2027_SCHEDULE_LENGTH = 380
export const SEASON_2027_TABLE_PATH = 'data/serie-a-2027.json'
export const SEASON_2027_SNAPSHOT_PATH = 'data/source-snapshots/cbf-basic-fixtures-2027.pdf'
export const SEASON_2027_RESULTS_PATH = 'src/season2027Results.ts'
export const SEASON_2027_LOG_PATH = 'docs/atualizacoes-2027.md'
export const SEASON_2027_FOOTBALL_DATA_SNAPSHOT = 'data/source-snapshots/football-data-BR.csv'
export const SEASON_2027_ESPN_URL = 'https://site.api.espn.com/apis/site/v2/sports/soccer/bra.1/scoreboard?dates='
export const SEASON_2027_FOOTBALL_DATA_URL = 'https://www.football-data.co.uk/new/BR.csv'

/** Calendário unificado dos 380 jogos da tabela básica 2027. */
export function scheduleFrom2027Table(table) {
  if (!table || table.year !== SEASON_2027_YEAR) {
    throw new Error(`Tabela 2027 inválida: year=${JSON.stringify(table?.year)}`)
  }
  if (!Array.isArray(table.fixtures) || table.fixtures.length !== 380) {
    throw new Error(`Tabela 2027 inválida: ${table.fixtures?.length ?? 0} fixtures (esperado 380)`)
  }
  return table.fixtures.map(({ ref, round, home, away }) => ({ ref, round, home, away }))
}

/** Menor data de kickoff da tabela básica (início da temporada). */
export function first2027FixtureDate(table) {
  const fixtures = table?.fixtures
  if (!Array.isArray(fixtures) || fixtures.length === 0) {
    throw new Error('Tabela 2027 sem fixtures para derivar a data de início')
  }
  const dates = fixtures.flatMap((fixture) => fixture.dates ?? [])
  if (dates.length === 0) throw new Error('Tabela 2027 sem datas nas fixtures')
  return [...dates].sort()[0]
}

/** Corte UTC empacotado no módulo 2027 (ou `null` se o módulo ainda não existe). */
export function parseSeason2027Cutoff(source) {
  const match = source.match(/SEASON_2027_CUTOFF_UTC = '([^']+)'/)
  return match ? match[1] : null
}

/** Linha de resultado no formato canônico lido por `parsePackagedResults`. */
export function resultLine(match) {
  return `  { home: "${match.home}", away: "${match.away}", homeGoals: ${match.homeGoals}, awayGoals: ${match.awayGoals}, kickoff: "${match.kickoff}", source: "${match.source}", sourceRef: "${match.sourceRef}" },`
}

/**
 * Módulo TS gerado da temporada 2027. O cabeçalho preserva a procedência
 * (hashes das fontes e da tabela básica CBF) e o corte analítico fica no
 * próprio módulo, sem tocar em `src/sourceMetadata.ts` (que é de 2026).
 */
export function renderSeason2027Results({ results, metadata }) {
  if (!Array.isArray(results)) throw new TypeError('results deve ser uma lista')
  const required = [
    'generatedAt',
    'cutoffUtc',
    'footballDataSha256',
    'rows2027',
    'espnSha256',
    'espnCount',
    'espnMissingFromFootballDataCount',
    'espnFiles',
    'cbfBasicUrl',
    'cbfBasicSha256',
    'cbfBasicIssued',
    'cbfBasicCollected',
  ]
  for (const field of required) {
    if (metadata?.[field] === undefined || metadata?.[field] === null || metadata?.[field] === '') {
      throw new Error(`renderSeason2027Results: metadata.${field} ausente`)
    }
  }
  const cutoffLocal = formatBrazilLocalIso(metadata.cutoffUtc)
  const lines = results.map(resultLine)
  return `// Empacotado automaticamente por scripts/update-data.mjs (temporada 2027) em ${metadata.generatedAt}.
// Fontes e hashes em SEASON_2027_SOURCE; cópias brutas em data/source-snapshots/.
// Football-Data: ${metadata.rows2027} linhas 2027 no CSV da coleta (sha256 ${metadata.footballDataSha256}).
// ESPN: ${metadata.espnCount} resultados atribuídos à fonte no conjunto empacotado.
// Tabela básica CBF 2027: ${metadata.cbfBasicUrl} (sha256 ${metadata.cbfBasicSha256}).
export type Season2027Match = {
  home: string
  away: string
  homeGoals: number
  awayGoals: number
  kickoff: string
  source: 'football-data' | 'espn'
  sourceRef: string
}

export const SEASON_2027_PACK_GENERATED_AT = '${metadata.generatedAt}'

export const SEASON_2027_CUTOFF_UTC = '${metadata.cutoffUtc}'

export const SEASON_2027_CUTOFF_LOCAL = '${cutoffLocal}'

export const SEASON_2027_SOURCE = {
  footballData: {
    url: '${SEASON_2027_FOOTBALL_DATA_URL}',
    collectedAt: '${metadata.collectedAt ?? 'não registrada no snapshot'}',
    timezone: 'not specified by the source; original date/time preserved',
    sha256: '${metadata.footballDataSha256}',
    file: '${SEASON_2027_FOOTBALL_DATA_SNAPSHOT}',
    rows2027: ${metadata.rows2027},
  },
  espn: {
    url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/bra.1/scoreboard',
    collectedAt: '${metadata.collectedAt ?? 'não registrada no snapshot'}',
    timezone: 'UTC (kickoff timestamps include Z)',
    sha256: '${metadata.espnSha256}',
    file: '${metadata.espnFiles}',
    completedMatches: ${metadata.espnCount},
    withoutFootballDataScore: ${metadata.espnMissingFromFootballDataCount},
  },
  cbfBasicTable: {
    url: '${metadata.cbfBasicUrl}',
    file: '${SEASON_2027_SNAPSHOT_PATH}',
    sha256: '${metadata.cbfBasicSha256}',
    issued: '${metadata.cbfBasicIssued}',
    collected: '${metadata.cbfBasicCollected}',
  },
} as const

export const season2027Results: Season2027Match[] = [
${lines.join('\n')}
]
`
}

export const SEASON_2027_LOG_TITLE = '# Log de atualizações automáticas — Série A 2027'

const SEASON_2027_LOG_INTRO = 'Cada entrada é uma execução do updater (`scripts/update-data.mjs`) na temporada 2027: resultados só entram se conciliarem com a tabela básica CBF de 380 jogos (par ordenado único, disputados + pendentes = 380) e o gate de dados passar. Execuções sem resultado novo (inclusive a pré-temporada) são no-op e não aparecem aqui.'

/** Entrada do log público 2027: resultados novos + fechamento do pacote. */
export function renderSeason2027Log({ previous = null, entry }) {
  if (!Array.isArray(entry?.added) || entry.added.length === 0) {
    throw new Error('Entrada do log 2027 exige ao menos um resultado novo')
  }
  if (typeof entry.generatedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(entry.generatedAt)) {
    throw new Error(`generatedAt inválido para o log 2027: ${JSON.stringify(entry.generatedAt)}`)
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date ?? '')) {
    throw new Error(`date inválido para o log 2027: ${JSON.stringify(entry.date)}`)
  }
  const { totals } = entry
  if (!totals || totals.resultsAfter + totals.pendingAfter !== SEASON_2027_SCHEDULE_LENGTH) {
    throw new Error(`Contagem do log 2027 não fecha com o calendário de ${SEASON_2027_SCHEDULE_LENGTH} jogos`)
  }
  const cutoffLocal = formatBrazilLocalIso(`${entry.generatedAt.slice(0, 19)}Z`)
  const matchLines = entry.added.map((match) =>
    `- ${match.home} ${match.homeGoals}–${match.awayGoals} ${match.away} (${match.source}, ${match.sourceRef})`)
  const block = [
    `## ${entry.date} — ${entry.added.length} novo(s) resultado(s)`,
    '',
    ...matchLines,
    '',
    `Corte do pacote 2027: \`${entry.generatedAt.slice(0, 19)}Z\` (\`${cutoffLocal}\`); gerado em \`${entry.generatedAt}\`.`,
    `Resultados de 2027: ${totals.resultsBefore} → ${totals.resultsAfter}; pendentes: ${totals.pendingBefore} → ${totals.pendingAfter} (${totals.resultsAfter} disputados + ${totals.pendingAfter} pendentes = 380 da tabela básica CBF).`,
  ].join('\n')

  const header = `${SEASON_2027_LOG_TITLE}\n\n${SEASON_2027_LOG_INTRO}`
  const previousBody = typeof previous === 'string' ? previous.replace(/\r\n/g, '\n').trim() : ''
  const start = previousBody.indexOf('\n## ')
  const entries = start === -1 ? [] : previousBody.slice(start + 1).split('\n## ').map((part, index) => (index === 0 ? part : `## ${part}`).trimEnd())
  entries.push(block)
  return `${header}\n\n${entries.join('\n\n')}\n`
}
