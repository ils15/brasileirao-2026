/**
 * Pipeline de atualização pós-rodada (funções puras, sem rede).
 *
 * Fontes: Football-Data (CSV, Date DD/MM/YYYY + Time HH:MM SEM fuso) e ESPN
 * (scoreboard diário, kickoffs UTC com Z). O par ordenado (mandante,
 * visitante) é único no calendário CBF de 380 jogos e serve de join.
 *
 * Política de corte (conservadora, herdada do empacotamento manual):
 * - Football-Data: inclui apenas partidas com data estritamente anterior ao
 *   dia corrente da coleta (o dia-limite inteiro fica fora — fuso desconhecido).
 * - ESPN: inclui partidas com kickoff ≤ instante da coleta (fuso explícito).
 */

import { readFileSync } from 'node:fs'

/** Formata um instante como ISO local de Brasília, incluindo o offset vigente. */
export function formatBrazilLocalIso(utcIso) {
  const instant = new Date(utcIso)
  if (Number.isNaN(instant.getTime())) throw new Error(`Instante UTC inválido: ${utcIso}`)

  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant).map(({ type, value }) => [type, value]))
  const localWallTime = Date.UTC(parts.year, Number(parts.month) - 1, parts.day, parts.hour, parts.minute, parts.second)
  const utcSecond = Math.floor(instant.getTime() / 1000) * 1000
  const offsetMinutes = (localWallTime - utcSecond) / 60_000
  const sign = offsetMinutes < 0 ? '-' : '+'
  const absoluteOffset = Math.abs(offsetMinutes)
  const offset = `${sign}${String(Math.floor(absoluteOffset / 60)).padStart(2, '0')}:${String(absoluteOffset % 60).padStart(2, '0')}`

  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${offset}`
}

const TEAM_SLUGS = {
  'Athletico-PR': 'athletico-pr',
  'Atletico-MG': 'atletico-mg',
  'Bahia': 'bahia',
  'Botafogo RJ': 'botafogo',
  'Bragantino': 'bragantino',
  'Chapecoense-SC': 'chapecoense',
  'Corinthians': 'corinthians',
  'Coritiba': 'coritiba',
  'Cruzeiro': 'cruzeiro',
  'Flamengo RJ': 'flamengo',
  'Fluminense': 'fluminense',
  'Fortaleza': 'fortaleza',
  'Gremio': 'gremio',
  'Internacional': 'internacional',
  'Juventude': 'juventude',
  'Mirassol': 'mirassol',
  'Novorizontino': 'novorizontino',
  'Palmeiras': 'palmeiras',
  'Remo': 'remo',
  'Santos': 'santos',
  'Sao Paulo': 'sao-paulo',
  'Vasco': 'vasco',
  'Vila Nova': 'vila-nova',
  'Vitoria': 'vitoria',
}

/** Extrai as 380 tuplas do calendário direto do fonte TS (fonte única). */
export function parseCbfSchedule(source) {
  const tuplePattern = /\['(\d{3})', (\d+), '([a-z-]+)', '([a-z-]+)'\]/g
  const schedule = []
  for (const [, ref, round, home, away] of source.matchAll(tuplePattern)) {
    schedule.push({ ref, round: Number(round), home, away })
  }
  if (schedule.length !== 380) throw new Error(`Calendário inesperado: ${schedule.length} tuplas (esperado 380).`)
  return schedule
}

// Display names da ESPN (API scoreboard/standings) — distintos dos nomes do CSV Football-Data.
// Exportado para que a fixture sintética (`scripts/lib/gateFixture.mjs`) use exatamente
// os mesmos nomes que o parser reconhece: um displayName fora daqui derruba a coleta.
export const ESPN_NAME_SLUGS = {
  'Flamengo': 'flamengo',
  'Palmeiras': 'palmeiras',
  'Cruzeiro': 'cruzeiro',
  'Fluminense': 'fluminense',
  'Athletico Paranaense': 'athletico-pr',
  'Bahia': 'bahia',
  'Atlético-MG': 'atletico-mg',
  'Red Bull Bragantino': 'bragantino',
  'Santos': 'santos',
  'São Paulo': 'sao-paulo',
  'Botafogo': 'botafogo',
  'Coritiba': 'coritiba',
  'Vasco da Gama': 'vasco',
  'Mirassol': 'mirassol',
  'Vitória': 'vitoria',
  'Internacional': 'internacional',
  'Corinthians': 'corinthians',
  'Grêmio': 'gremio',
  'Remo': 'remo',
  'Chapecoense': 'chapecoense',
  'Fortaleza': 'fortaleza',
  'Juventude': 'juventude',
  'Novorizontino': 'novorizontino',
  'Vila Nova': 'vila-nova',
}

function csvSlug(name) {
  const slug = TEAM_SLUGS[name]
  if (!slug) throw new Error(`Nome de clube sem slug conhecido: "${name}". Atualize TEAM_SLUGS.`)
  return slug
}

function espnSlug(name) {
  const slug = ESPN_NAME_SLUGS[name] ?? TEAM_SLUGS[name]
  if (!slug) throw new Error(`Nome ESPN sem slug conhecido: "${name}". Atualize ESPN_NAME_SLUGS.`)
  return slug
}

function isoDateFromBrFormat(date) {
  const [day, month, year] = date.split('/')
  return `${year}-${month}-${day}`
}

/**
 * Linhas da temporada alvo do CSV Football-Data com placar completo.
 * `csvLine` é 1-based contando o cabeçalho — mesma convenção do empacotamento
 * manual (sourceRef `csv-line-N`).
 */
export function parseFootballDataCsv(csvText, { seasonYear, cutoffDate }) {
  const lines = csvText.replace(/^\uFEFF/, '').split(/\r?\n/)
  const matches = []
  for (let index = 1; index < lines.length; index += 1) {
    const columns = lines[index].split(',')
    if (columns.length < 10 || columns[0] !== 'Brazil' || columns[1] !== 'Serie A') continue
    if (columns[2] !== String(seasonYear)) continue
    const homeGoals = columns[7]
    const awayGoals = columns[8]
    if (homeGoals === '' || awayGoals === '') continue
    const date = isoDateFromBrFormat(columns[3])
    // Corte conservador: o dia-limite inteiro fica de fora (fuso não informado).
    if (date >= cutoffDate) continue
    const time = columns[4] || '00:00'
    matches.push({
      home: csvSlug(columns[5]),
      away: csvSlug(columns[6]),
      homeGoals: Number(homeGoals),
      awayGoals: Number(awayGoals),
      kickoff: `${date}T${time}`,
      source: 'football-data',
      sourceRef: `csv-line-${index + 1}`,
    })
  }
  return matches
}

/** Conta resultados ESPN empacotados sem correspondência de mandante, visitante e placar no Football-Data. */
export function summarizeEspnFootballDataCoverage(packedResults, footballDataResults) {
  const espnResults = packedResults.filter((match) => match.source === 'espn')
  const footballDataScores = new Set(footballDataResults.map(({ home, away, homeGoals, awayGoals }) =>
    JSON.stringify([home, away, homeGoals, awayGoals]),
  ))
  const missingFromFootballData = espnResults.filter(({ home, away, homeGoals, awayGoals }) =>
    !footballDataScores.has(JSON.stringify([home, away, homeGoals, awayGoals])),
  ).length

  return {
    espnCount: espnResults.length,
    espnMissingFromFootballDataCount: missingFromFootballData,
  }
}

/** Resultados concluídos do(s) scoreboard(s) ESPN com kickoff ≤ corte UTC. */
export function parseEspnScoreboard(jsonText, { cutoffUtc }) {
  const payload = JSON.parse(jsonText)
  const events = payload.events ?? []
  const matches = []
  for (const event of events) {
    const status = event.status?.type?.state
    if (status !== 'post') continue
    const competitions = event.competitions ?? []
    const competition = competitions[0]
    if (!competition) continue
    const home = competition.competitors?.find((entry) => entry.homeAway === 'home')
    const away = competition.competitors?.find((entry) => entry.homeAway === 'away')
    if (!home || !away) continue
    const kickoff = event.date
    if (kickoff > cutoffUtc) continue
    const slugOf = (team) => espnSlug(team.displayName ?? team.name)
    matches.push({
      home: slugOf(home.team),
      away: slugOf(away.team),
      homeGoals: Number(home.score),
      awayGoals: Number(away.score),
      kickoff,
      source: 'espn',
      sourceRef: String(event.id),
    })
  }
  return matches
}

/**
 * Fusão dos resultados novos com os existentes:
 * - cada par deve existir no calendário (par ordenado único);
 * - par já presente é ignorado (precedência do empacotamento anterior);
 * - devolve também os novos efetivamente incorporados.
 */
export function mergeResults({ schedule, existing, incoming, seasonLabel = '2026' }) {
  const byPair = new Map(schedule.map(({ home, away }) => [`${home}:${away}`, { home, away }]))
  const existingPairs = new Set(existing.map((match) => `${match.home}:${match.away}`))
  const merged = [...existing]
  const added = []
  const rejected = []
  for (const match of incoming) {
    if (!byPair.has(`${match.home}:${match.away}`)) {
      rejected.push({ match, reason: `par fora do calendário CBF ${seasonLabel}` })
      continue
    }
    if (existingPairs.has(`${match.home}:${match.away}`)) continue
    existingPairs.add(`${match.home}:${match.away}`)
    merged.push(match)
    added.push(match)
  }
  return { merged, added, rejected }
}

/**
 * Classifica o resultado de `mergeResults` para o updater decidir entre
 * publicar, avisar ou abortar.
 *
 * Precedência: **qualquer** par rejeitado vira `rejected` (mesmo que outros
 * tenham entrado) — par fora do calendário é sinal de fonte/calendário
 * divergentes, não de "nada a publicar". Sem candidato algum é `no-input`;
 * entrada toda já empacotada é `duplicates-only`; caso contrário `published`.
 *
 * @param {{ incoming: unknown[], added: unknown[], rejected: unknown[] }} outcome
 * @returns {'rejected' | 'duplicates-only' | 'published' | 'no-input'}
 */
export function classifyMergeOutcome({ incoming, added, rejected }) {
  if (!Array.isArray(incoming) || !Array.isArray(added) || !Array.isArray(rejected)) {
    throw new TypeError('classifyMergeOutcome exige incoming, added e rejected como arrays')
  }
  if (rejected.length > 0) return 'rejected'
  if (incoming.length === 0) return 'no-input'
  if (added.length > 0) return 'published'
  return 'duplicates-only'
}

/** Agregado por clube na ordem de classificação (pontos → vitórias → saldo → gols pró). */
export function computeStandings(results, schedule) {
  const slugs = new Set(schedule.flatMap(({ home, away }) => [home, away]))
  const rows = new Map([...slugs].map((slug) => [slug, { id: slug, played: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, points: 0 }]))
  for (const match of results) {
    const home = rows.get(match.home)
    const away = rows.get(match.away)
    if (!home || !away) throw new Error(`Resultado com clube fora do calendário: ${match.home}–${match.away}`)
    home.played += 1
    away.played += 1
    home.goalsFor += match.homeGoals
    home.goalsAgainst += match.awayGoals
    away.goalsFor += match.awayGoals
    away.goalsAgainst += match.homeGoals
    if (match.homeGoals > match.awayGoals) { home.wins += 1; home.points += 3; away.losses += 1 }
    else if (match.homeGoals < match.awayGoals) { away.wins += 1; away.points += 3; home.losses += 1 }
    else { home.draws += 1; away.draws += 1; home.points += 1; away.points += 1 }
  }
  return [...rows.values()]
    .map((row) => ({ ...row, goalDifference: row.goalsFor - row.goalsAgainst }))
    .sort((left, right) => right.points - left.points || right.wins - left.wins || right.goalDifference - left.goalDifference || right.goalsFor - left.goalsFor || left.id.localeCompare(right.id))
    .map((row, index) => ({ ...row, position: index + 1 }))
}

/** Pendentes do calendário com rótulo de rodada (sufixo `adiado` em furos antigos). */
export function computeRemaining(results, schedule) {
  const playedPairs = new Set(results.map((match) => `${match.home}:${match.away}`))
  const byRound = new Map()
  for (const fixture of schedule) {
    const list = byRound.get(fixture.round) ?? []
    list.push(fixture)
    byRound.set(fixture.round, list)
  }
  // Rodada completa = todos os 10 (9/11) jogos com resultado
  const completeRounds = [...byRound.entries()]
    .filter(([, fixtures]) => fixtures.every((fixture) => playedPairs.has(`${fixture.home}:${fixture.away}`)))
    .map(([round]) => round)
  const maxComplete = completeRounds.length > 0 ? Math.max(...completeRounds) : 0

  return schedule
    .filter((fixture) => !playedPairs.has(`${fixture.home}:${fixture.away}`))
    .map((fixture) => ({
      round: fixture.round <= maxComplete ? `${fixture.round} adiado` : String(fixture.round),
      home: fixture.home,
      away: fixture.away,
      cbfRef: fixture.ref,
    }))
}

/**
 * Pendentes de rodada **anterior** à última rodada que já tem resultado.
 * "Vencido" = a rodada seguinte já começou e o furo persistiu; furo na própria
 * rodada corrente pode ser jogo ainda por acontecer. Usado pelo aviso de
 * `no-input` do updater.
 */
export function overduePending({ schedule, results, remaining }) {
  const roundByPair = new Map(schedule.map(({ home, away, round }) => [`${home}:${away}`, round]))
  const latestPlayedRound = results.reduce(
    (latest, { home, away }) => Math.max(latest, roundByPair.get(`${home}:${away}`) ?? 0),
    0,
  )
  return remaining.filter(({ home, away }) => (roundByPair.get(`${home}:${away}`) ?? 0) < latestPlayedRound)
}

/** Validações de integridade: nada é publicado se alguma falhar. */
export function validateIntegrity({ schedule, results, remaining }) {
  const errors = []
  const schedulePairs = new Map(schedule.map(({ home, away }) => [`${home}:${away}`, true]))
  const resultPairs = results.map((match) => `${match.home}:${match.away}`)
  if (new Set(resultPairs).size !== resultPairs.length) errors.push('resultado duplicado por par ordenado')
  for (const pair of resultPairs) {
    if (!schedulePairs.has(pair)) errors.push(`resultado fora do calendário: ${pair}`)
  }
  if (results.length + remaining.length !== schedule.length) {
    errors.push(`disputa + pendentes = ${results.length + remaining.length} ≠ ${schedule.length}`)
  }
  const remainingPairs = remaining.map(({ home, away }) => `${home}:${away}`)
  if (new Set(remainingPairs).size !== remainingPairs.length) errors.push('pendente duplicado por par ordenado')
  if (errors.length > 0) throw new Error(`Integridade falhou:\n- ${errors.join('\n- ')}`)
  return true
}

/** Display names da ESPN → slug. */
const ESPN_DISPLAY_SLUGS = {
  'Flamengo': 'flamengo', 'Palmeiras': 'palmeiras', 'Cruzeiro': 'cruzeiro',
  'Fluminense': 'fluminense', 'Athletico Paranaense': 'athletico-pr', 'Bahia': 'bahia',
  'Atlético-MG': 'atletico-mg', 'Red Bull Bragantino': 'bragantino', 'Santos': 'santos',
  'São Paulo': 'sao-paulo', 'Botafogo': 'botafogo', 'Coritiba': 'coritiba',
  'Vasco da Gama': 'vasco', 'Mirassol': 'mirassol', 'Vitória': 'vitoria',
  'Internacional': 'internacional', 'Corinthians': 'corinthians', 'Grêmio': 'gremio',
  'Remo': 'remo', 'Chapecoense': 'chapecoense',
}

/** Códigos valorfinal → slug. */
const VF_CODE_SLUGS = {
  flamengo: 'flamengo', palmeiras: 'palmeiras', cruzeiro: 'cruzeiro', fluminense: 'fluminense',
  athletico: 'athletico-pr', bahia: 'bahia', atletico: 'atletico-mg', bragantino: 'bragantino',
  santos: 'santos', saopaulo: 'sao-paulo', botafogo: 'botafogo', coritiba: 'coritiba',
  vasco: 'vasco', mirassol: 'mirassol', vitoria: 'vitoria', internacional: 'internacional',
  corinthians: 'corinthians', gremio: 'gremio', remo: 'remo', chapecoense: 'chapecoense',
}

/** Classificação ESPN por clube (stats agregadas da temporada). */
export function parseEspnStandings(jsonText) {
  const data = JSON.parse(jsonText)
  const out = []
  for (const child of data.children ?? []) {
    for (const entry of child.standings?.entries ?? []) {
      const stats = Object.fromEntries((entry.stats ?? []).map((stat) => [stat.name, stat.value]))
      const slug = ESPN_DISPLAY_SLUGS[entry.team?.displayName]
      if (slug) out.push({ slug, points: stats.points, played: stats.gamesPlayed })
    }
  }
  return out
}

/** Classificação valorfinal por clube (dados abertos CC BY). */
export function parseValorfinalClubes(jsonText) {
  const data = JSON.parse(jsonText)
  return (data.clubes ?? []).map((club) => ({
    slug: VF_CODE_SLUGS[club.code] ?? club.code,
    points: club.pontos,
    played: club.jogos,
  }))
}

/**
 * Conciliação independente: a classificação empacotada precisa bater com
 * ESPN e valorfinal.
 */
export function reconcileStandings({ standings, espn, valorfinal }) {
  const ourPoints = new Map(standings.map((row) => [row.id, { points: row.points, played: row.played }]))
  const report = []
  let espnDiverge = 0
  let vfDiverge = 0
  for (const row of espn) {
    const ours = ourPoints.get(row.slug)
    if (!ours) continue
    if (ours.points !== row.points || ours.played !== row.played) {
      espnDiverge += 1
      report.push(`ESPN: ${row.slug} tem ${row.points} pts/${row.played} jogos, empacotado ${ours.points}/${ours.played}`)
    }
  }
  for (const row of valorfinal) {
    const ours = ourPoints.get(row.slug)
    if (!ours) continue
    if (ours.points !== row.points || ours.played !== row.played) {
      vfDiverge += 1
      report.push(`valorfinal: ${row.slug} tem ${row.points} pts/${row.played} jogos, empacotado ${ours.points}/${ours.played}`)
    }
  }
  return { espnDiverge, vfDiverge, report }
}

/** Lê o corte atual empacotado (para o updater saber de onde coletar). */
export function readCurrentCutoff(source) {
  const utc = source.match(/ANALYTICAL_CUTOFF_UTC = '([^']+)'/)?.[1]
  if (!utc) throw new Error('ANALYTICAL_CUTOFF_UTC não encontrado em sourceMetadata.ts.')
  return utc
}

/**
 * Decide o que uma execução deve fazer a partir do dia UTC do corte empacotado.
 *
 * - `today < lastCutoffDate`: o corte é posterior ao dia corrente; nada a coletar.
 * - `today === lastCutoffDate`: re-coleta no mesmo dia. Um jogo que termina
 *   depois do corte não pode esperar ~24h, então as fontes primárias
 *   (ESPN/Football-Data) rodam de novo. `refreshSecondary` aqui é só o
 *   orçamento por dia; a decisão final das secundárias é
 *   `shouldRefreshSecondary`, depois do merge, quando `addedCount` existe.
 * - `today > lastCutoffDate`: coleta completa.
 *
 * Função pura: é o contrato que os testes exercitam sem rede.
 */
export function planCollectionRun({ today, lastCutoffDate }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || !/^\d{4}-\d{2}-\d{2}$/.test(lastCutoffDate)) {
    throw new Error(`Dia inválido para o plano de coleta: today=${today}, lastCutoffDate=${lastCutoffDate}`)
  }
  if (today < lastCutoffDate) return { collect: false, refreshSecondary: false }
  return { collect: true, refreshSecondary: today > lastCutoffDate }
}

/**
 * Gatilho efetivo das fontes secundárias (365scores para xG/cartões; eventos
 * ESPN para a artilharia), decidido DEPOIS do merge: um resultado novo no
 * mesmo dia UTC já justifica refresh — o guard de dia sozinho congelava a
 * captura por ~24h. Dia novo mantém o comportamento anterior.
 */
export function shouldRefreshSecondary({ today, lastCutoffDate, addedCount }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || !/^\d{4}-\d{2}-\d{2}$/.test(lastCutoffDate)) {
    throw new Error(`Dia inválido para o plano de coleta: today=${today}, lastCutoffDate=${lastCutoffDate}`)
  }
  if (!Number.isInteger(addedCount) || addedCount < 0) {
    throw new Error(`addedCount inválido para o gatilho das secundárias: ${addedCount}`)
  }
  return addedCount > 0 || today > lastCutoffDate
}

/**
 * Plano das duas fontes secundárias, depois do merge.
 *
 * - xG/cartões (365scores): `shouldRefreshSecondary` — resultado novo no mesmo
 *   dia já dispara; sem resultado novo o orçamento do dia é preservado, **exceto**
 *   quando `refreshAdvancedDue` (captura vencida com jogo posterior) força a
 *   coleta: é a remediação que o alarme de frescor sugere.
 * - artilharia (eventos ESPN): roda em toda execução com rede, fora do guard
 *   de dia; a cobertura monotônica do módulo impede regressão.
 *
 * Cada fonte pulada emite marcador estável (`::notice::SECONDARY_SKIPPED`);
 * skip silencioso foi a causa do congelamento sem diagnóstico.
 */
export function planSecondarySources({ today, lastCutoffDate, addedCount, networkAvailable, refreshAdvancedDue = false }) {
  if (typeof networkAvailable !== 'boolean') {
    throw new Error(`networkAvailable inválido para o plano das secundárias: ${networkAvailable}`)
  }
  if (typeof refreshAdvancedDue !== 'boolean') {
    throw new Error(`refreshAdvancedDue inválido para o plano das secundárias: ${refreshAdvancedDue}`)
  }
  const refreshAdvanced = networkAvailable
    && (shouldRefreshSecondary({ today, lastCutoffDate, addedCount }) || refreshAdvancedDue)
  const refreshScorers = networkAvailable
  const notices = []
  if (!networkAvailable) {
    notices.push('::notice::SECONDARY_SKIPPED reason=network source=advanced')
    notices.push('::notice::SECONDARY_SKIPPED reason=network source=scorers')
  } else if (!refreshAdvanced) {
    notices.push('::notice::SECONDARY_SKIPPED reason=budget source=advanced')
  }
  return { refreshAdvanced, refreshScorers, notices }
}

/**
 * Resultados disputados empacotados (src/currentSeasonResults.ts) → objetos do
 * pipeline. Fonte de `CURRENT_SEASON_SOURCE`/merge e do denominador de
 * cobertura das fontes secundárias: o pacote é a verdade, não a fonte de xG.
 */
export function parsePackagedResults(source) {
  return source
    .split('\n')
    .filter((line) => line.trim().startsWith('{ home:'))
    .map((line) => {
      const match = line.match(/home: "([^"]+)", away: "([^"]+)", homeGoals: (\d+), awayGoals: (\d+), kickoff: "([^"]+)", source: "([^"]+)", sourceRef: "([^"]+)"/)
      if (!match) throw new Error(`Linha de resultado não parseável no empacotamento atual: ${line.trim()}`)
      return { home: match[1], away: match[2], homeGoals: Number(match[3]), awayGoals: Number(match[4]), kickoff: match[5], source: match[6], sourceRef: match[7] }
    })
}

/** Serializa os módulos TS regenerados (ordem determinística). */
export function renderCurrentSeasonResults({ results, metadata }) {
  const lines = results.map((match) =>
    `  { home: "${match.home}", away: "${match.away}", homeGoals: ${match.homeGoals}, awayGoals: ${match.awayGoals}, kickoff: "${match.kickoff}", source: "${match.source}", sourceRef: "${match.sourceRef}" },`)
  return `// Empacotado automaticamente por scripts/update-data.mjs em ${metadata.generatedAt}.
// Fontes e hashes em CURRENT_SEASON_SOURCE; cópias brutas em data/source-snapshots/.
// Football-Data: ${metadata.rows2026} linhas 2026 no CSV da coleta (sha256 ${metadata.sha256}).
// ESPN: ${metadata.espnCount} resultados atribuídos à fonte no conjunto empacotado.
export type CurrentSeasonMatch = {
  home: string
  away: string
  homeGoals: number
  awayGoals: number
  kickoff: string
  source: 'football-data' | 'espn'
  sourceRef: string
}

export const CURRENT_SEASON_PACK_GENERATED_AT = '${metadata.generatedAt}'

export const CURRENT_SEASON_SOURCE = {
  footballData: {
    url: 'https://www.football-data.co.uk/new/BR.csv',
    collectedAt: '${metadata.collectedAt}',
    timezone: 'not specified by the source; original date/time preserved',
    sha256: '${metadata.sha256}',
    file: 'data/source-snapshots/football-data-BR.csv',
    rows2026: ${metadata.rows2026},
  },
  espn: {
    url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/bra.1/scoreboard',
    collectedAt: '${metadata.collectedAt}',
    timezone: 'UTC (kickoff timestamps include Z)',
    sha256: '${metadata.espnSha256}',
    file: '${metadata.espnFiles}',
    completedMatches: ${metadata.espnCount},
    withoutFootballDataScore: ${metadata.espnMissingFromFootballDataCount},
  },
  historical: {
    url: 'https://www.football-data.co.uk/new/BR.csv',
    sha256: '${metadata.historicalSha256}',
    sourceAcquisitionForPriorPack: 'not independently established; local mtime/hash are the earlier supplied metadata',
  },
  cbfStandings: {
    url: 'https://www.cbf.com.br/futebol-brasileiro/tabelas/campeonato-brasileiro/serie-a/2026',
    collectedAt: '${metadata.cbfCollectedAt}',
    displayedTimestamp: '${metadata.cbfDisplayed}',
    displayedTimestampTimezone: 'not specified',
    sha256: '${metadata.cbfSha256}',
    file: 'data/source-snapshots/cbf-table-2026.html',
    validation: '${metadata.cbfValidation}',
  },
} as const

export const currentSeasonResults: CurrentSeasonMatch[] = [
${lines.join('\n')}
]
`
}

export function renderProjectionData({ standings, remaining, displayNameFor, espnTeamIdsJson = '{}' }) {
  const clubLines = standings.map((row) => {
    const initials = displayNameFor[row.id]?.initials ?? row.id.slice(0, 3).toUpperCase()
    const name = displayNameFor[row.id]?.club ?? row.id
    return `  { id: '${row.id}', club: '${name}', initials: '${initials}', position: ${row.position}, points: ${row.points}, played: ${row.played}, wins: ${row.wins}, draws: ${row.draws}, losses: ${row.losses}, goalsFor: ${row.goalsFor}, goalsAgainst: ${row.goalsAgainst} },`
  })
  const fixtureLines = remaining.map((fixture) =>
    `  { round: '${fixture.round}', home: '${fixture.home}', away: '${fixture.away}', cbfRef: '${fixture.cbfRef}' },`)
  // Temporada encerrada gera um array vazio compacto, estável a partir do estado
  // 380+0 (sem bloco com linha em branco entre colchetes).
  const fixtureBlock = fixtureLines.length > 0 ? `[\n${fixtureLines.join('\n')}\n]` : '[]'
  return `// Empacotado automaticamente por scripts/update-data.mjs; agregado reconciliado com os resultados.
export interface ProjectionClub {
  id: string
  club: string
  initials: string
  position: number
  points: number
  played: number
  wins: number
  draws: number
  losses: number
  goalsFor: number
  goalsAgainst: number
}

export interface RemainingFixture {
  round: string
  home: string
  away: string
  cbfRef: string
}

export const currentClubs: ProjectionClub[] = [
${clubLines.join('\n')}
]

export const remainingFixtures: RemainingFixture[] = ${fixtureBlock}

export { historicalSeasons } from './historicalSeasons'

/**
 * IDs ESPN dos 20 clubes — base dos escudos oficiais em
 * https://a.espncdn.com/i/teamlogos/soccer/500/{id}.png (CDN pública ESPN).
 */
export const ESPN_TEAM_IDS: Readonly<Record<string, number>> = ${espnTeamIdsJson}

export function espnLogoUrl(clubId: string): string | undefined {
  const id = ESPN_TEAM_IDS[clubId]
  return id ? 'https://a.espncdn.com/i/teamlogos/soccer/500/' + id + '.png' : undefined
}

/** Escudo pelo nome de exibição (usado onde não há slug, ex. standings da Visão Geral). */
export function espnLogoUrlByClub(clubName: string): string | undefined {
  const club = currentClubs.find((entry) => entry.club === clubName)
  return club ? espnLogoUrl(club.id) : undefined
}
`
}

export function renderSourceMetadata({ cutoffLocal, cutoffUtc }) {
  return `// Corte analítico do pacote gerado; não é kickoff, captura individual nem horário de publicação.
// Football-Data não informa fuso; o dia-limite inteiro permanece de fora (política conservadora).
export const ANALYTICAL_CUTOFF_LOCAL = '${cutoffLocal}'
export const ANALYTICAL_CUTOFF_UTC = '${cutoffUtc}'

export interface CutoffDatedMatch {
  kickoff: string
  source: 'football-data' | 'espn'
}

/**
 * Regras do corte por fonte: Football-Data é comparado pela data (string) por
 * não informar fuso — o dia-limite inteiro é excluído por conservadorismo;
 * ESPN exige sufixo de fuso explícito e usa o instante exato do kickoff.
 */
export function isAtOrBeforeAnalyticalCutoff(kickoff: string, source: CutoffDatedMatch['source']): boolean {
  if (source === 'espn') {
    if (!/(?:Z|[+-]\\d{2}:\\d{2})$/i.test(kickoff)) return false
    return Date.parse(kickoff) <= Date.parse(ANALYTICAL_CUTOFF_UTC)
  }
  const cutoffDate = ANALYTICAL_CUTOFF_UTC.slice(0, 10)
  return kickoff.slice(0, 10) < cutoffDate
}

/** Corte em bloco: registros com kickoff idêntico entram ou saem juntos. */
export function filterAtOrBeforeAnalyticalCutoff<T extends CutoffDatedMatch>(matches: readonly T[]): T[] {
  const decisions = new Map<string, boolean>()
  for (const match of matches) {
    if (!decisions.has(match.kickoff)) decisions.set(match.kickoff, isAtOrBeforeAnalyticalCutoff(match.kickoff, match.source))
  }
  return matches.filter((match) => decisions.get(match.kickoff)!)
}
`
}

/** Carrega o calendário do fonte TS (o updater roda fora do Vite/TS). */
export function loadCbfSchedule(srcRoot) {
  const source = readFileSync(`${srcRoot}/cbfOfficialSchedule.ts`, 'utf8')
  return parseCbfSchedule(source)
}
