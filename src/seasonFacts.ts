import { currentSeasonResults, CURRENT_SEASON_SOURCE } from './currentSeasonResults'
import { SCORERS_SOURCE } from './scorers2026'
import { currentClubs, remainingFixtures } from './projectionData'
import { cbfOfficialSchedule } from './cbfOfficialSchedule'
import { filterAtOrBeforeAnalyticalCutoff, ANALYTICAL_CUTOFF_LOCAL, ANALYTICAL_CUTOFF_UTC } from './sourceMetadata'

/**
 * Fatos voláteis da temporada derivados dos módulos de dados. Toda a UI lê
 * estes valores em vez de literais (contagens, datas), para que a
 * atualização automática pós-rodada não deixe números defasados nas telas.
 */

/** Horário local declarado, sem converter nem ocultar o fuso de origem. */
function formatLocalIso(iso: string): string {
  const [date, rest] = iso.split('T')
  const [year, month, day] = date.split('-')
  return `${day}/${month}/${year} · ${rest.slice(0, 8)}`
}

/** Timestamp ISO UTC de captura, preservando segundos e seu fuso explícito. */
export function formatUtcIso(iso: string): string {
  const [date, time] = iso.replace(/Z$/, '').split('T')
  const [year, month, day] = date.split('-')
  return `${day}/${month}/${year} · ${time.slice(0, 8)} UTC`
}

const playedMatches = filterAtOrBeforeAnalyticalCutoff(currentSeasonResults)

const roundByPair = new Map(cbfOfficialSchedule.map(([, round, home, away]) => [`${home}:${away}`, round]))

export type SeasonState = 'in-progress' | 'complete'

/**
 * Estado da temporada a partir do calendário conciliado.
 *
 * Só declara `complete` com evidência positiva: calendário não vazio, todas as
 * partidas agendadas disputadas e nenhum confronto pendente. Entrada parcial
 * ou inconsistente (`0` jogos, `played + remaining !== scheduled`, `played >
 * scheduled`) permanece `in-progress`: anunciar o fim por engano é pior do que
 * manter a cadência de atualização, então a opção conservadora é nunca inferir
 * `complete` de contagens incompletas.
 */
export function deriveSeasonState({
  playedCount,
  scheduledCount,
  remainingCount,
}: {
  playedCount: number
  scheduledCount: number
  remainingCount: number
}): SeasonState {
  const consistent = scheduledCount > 0 && playedCount <= scheduledCount && playedCount + remainingCount === scheduledCount
  return consistent && playedCount === scheduledCount && remainingCount === 0 ? 'complete' : 'in-progress'
}

const EXPLICIT_ZONE_SUFFIX = /(?:Z|[+-]\d{2}:\d{2})$/i

/**
 * Kickoff mais recente entre partidas que declaram fuso explícito (`Z` ou
 * `±hh:mm`). Football-Data não declara fuso; um kickoff zoneless não pode virar
 * "data final" por acidente (regra de `src/sourceMetadata.ts`). Retorna o ISO
 * original — normalizar aqui apagaria a distinção entre fuso declarado e não
 * declarado que a UI precisa preservar.
 */
export function latestPlayedKickoff(matches: readonly { kickoff: string }[]): string | null {
  let latest: string | null = null
  let latestMs = Number.NEGATIVE_INFINITY
  for (const { kickoff } of matches) {
    if (!EXPLICIT_ZONE_SUFFIX.test(kickoff)) continue
    const ms = Date.parse(kickoff)
    if (Number.isNaN(ms) || ms <= latestMs) continue
    latestMs = ms
    latest = kickoff
  }
  return latest
}

const brazilDateTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/**
 * Instante ISO convertido para Brasília, determinístico independentemente do
 * fuso do runtime. Ex.: `2026-12-03T00:30Z` → `02/12/2026 · 21:30 BRT`.
 */
export function formatBrazilDateTime(iso: string): string {
  const parts = brazilDateTime.formatToParts(new Date(iso))
  const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find((entry) => entry.type === type)?.value ?? ''
  return `${part('day')}/${part('month')}/${part('year')} · ${part('hour')}:${part('minute')} BRT`
}

export type FreshnessState = 'complete' | 'stale' | 'current'

/**
 * Frescor declarado da base. Temporada encerrada tem precedência: depois do
 * último jogo a passagem do tempo não é atraso. Fora disso, 2 dias ou mais sem
 * o corte avançar é atraso; 0–1 dia mantém a cadência corrente.
 */
export function deriveFreshnessState({
  seasonState,
  daysSinceCutoff,
}: {
  seasonState: SeasonState
  daysSinceCutoff: number
}): FreshnessState {
  if (seasonState === 'complete') return 'complete'
  return daysSinceCutoff >= 2 ? 'stale' : 'current'
}

export interface SourceStripCopyInput {
  freshness: FreshnessState
  cutoffLabel: string
  lastMatchLabel: string | null
  playedCount: number
  scheduledCount: number
  /** Dias desde o corte, lido na borda da UI; a copy nunca consulta o relógio. */
  daysSinceCutoff?: number
}

export interface SourceStripCopy {
  badge: string
  headline: string
  cutoffLine: string
  freshnessLabel: string
  freshnessValue: string
  nextLabel: string
  nextValue: string
}

function freshnessValueFor(freshness: FreshnessState, daysSinceCutoff?: number): string {
  if (freshness === 'complete') return 'base final'
  if (daysSinceCutoff === undefined) return freshness === 'stale' ? 'desatualizado' : 'em dia'
  if (daysSinceCutoff <= 0) return 'hoje'
  if (daysSinceCutoff === 1) return 'ontem'
  return `${daysSinceCutoff} dias atrás`
}

export function cutoffSummaryLineFor(label: string): string {
  return `Resultados e análises até ${label}`
}

/**
 * Textos da faixa de fonte para os três estados. O estado `complete` não pode
 * prometer atualização ("2 horas") e precisa citar a data final; o `stale`
 * precisa nomear o atraso e não pode exibir "Próxima verificação".
 *
 * No estado `complete` o corte analítico é o instante de geração do pacote
 * (D01=A), não uma data de cobertura — por isso a linha diz "Pacote gerado em"
 * e a cobertura fica na headline com a data do último kickoff real.
 */
export function sourceStripCopy({
  freshness,
  cutoffLabel: label,
  lastMatchLabel,
  playedCount,
  scheduledCount,
  daysSinceCutoff,
}: SourceStripCopyInput): SourceStripCopy {
  const cutoffLine = freshness === 'complete'
    ? `Pacote gerado em ${label}`
    : cutoffSummaryLineFor(label)
  const freshnessValue = freshnessValueFor(freshness, daysSinceCutoff)

  if (freshness === 'complete') {
    const finalLabel = lastMatchLabel ?? 'última partida disputada'
    return {
      badge: 'Temporada encerrada',
      headline: `Temporada encerrada · dados finais de ${finalLabel} · ${playedCount} de ${scheduledCount} jogos disputados.`,
      cutoffLine,
      freshnessLabel: 'Frescor',
      freshnessValue,
      nextLabel: 'Atualização',
      nextValue: 'sem novas coletas até a próxima temporada',
    }
  }

  if (freshness === 'stale') {
    return {
      badge: 'Atualização atrasada',
      headline: 'Sem placares ao vivo — a atualização automática está atrasada.',
      cutoffLine,
      freshnessLabel: 'Frescor',
      freshnessValue,
      nextLabel: 'Atualização',
      nextValue: 'atrasada — o corte analítico tem 2 dias ou mais',
    }
  }

  return {
    badge: 'Snapshot automático',
    headline: 'Sem placares ao vivo — atualização automática a cada 2 horas.',
    cutoffLine,
    freshnessLabel: 'Frescor',
    freshnessValue,
    nextLabel: 'Próxima verificação',
    nextValue: 'a cada 2 horas',
  }
}

const playedCount = playedMatches.length
const scheduledCount = cbfOfficialSchedule.length
const remainingCount = remainingFixtures.length
const lastPlayedKickoffIso = latestPlayedKickoff(playedMatches)

export const seasonFacts = {
  clubsCount: currentClubs.length,
  playedCount,
  remainingCount,
  scheduledCount,
  seasonState: deriveSeasonState({ playedCount, scheduledCount, remainingCount }),
  /** Kickoff mais recente com fuso declarado (nunca Football-Data zoneless). */
  lastPlayedKickoff: lastPlayedKickoffIso,
  /** Data final legível em Brasília; `null` até existir kickoff com fuso. */
  lastMatchLabel: lastPlayedKickoffIso ? formatBrazilDateTime(lastPlayedKickoffIso) : null,
  /** Maior rodada com jogo disputado (adiados podem deixar rodadas futuras com jogos a menos). */
  lastPlayedRound: Math.max(0, ...playedMatches.map((match) => roundByPair.get(`${match.home}:${match.away}`) ?? 0)),
  cutoffLocal: ANALYTICAL_CUTOFF_LOCAL,
  cutoffUtc: ANALYTICAL_CUTOFF_UTC,
} as const

/** Rótulo legível do corte analítico (horário local de Brasília declarado). */
export const cutoffLabel = `${formatLocalIso(ANALYTICAL_CUTOFF_LOCAL)} BRT`

/**
 * Resumo do corte analítico, distinto da captura e da geração do pacote.
 * A cadência não mora aqui: quem sabe se há próxima verificação é a faixa de
 * fonte (`sourceStripCopy`), que conhece o estado da temporada.
 */
export const cutoffSummaryLine = cutoffSummaryLineFor(cutoffLabel)

/** Captura da fonte de artilharia; não implica cobertura por partida até esse horário. */
export const scorersCaptureLabel = formatUtcIso(SCORERS_SOURCE.fetchedAt)

/**
 * Relação declarada entre a captura de uma fonte secundária e o corte vigente.
 * O corte avança a cada rodada; quando a fonte secundária não pode ser
 * recoletada, a captura fica anterior ao corte e a UI precisa dizer isso em
 * vez de afirmar uma defasagem que não existe.
 */
export function captureRelation(fetchedAt: string): 'anterior ao corte analítico' | 'posterior ao corte analítico' {
  return Date.parse(fetchedAt) > Date.parse(ANALYTICAL_CUTOFF_UTC)
    ? 'posterior ao corte analítico'
    : 'anterior ao corte analítico'
}

export const scorersCaptureRelation = captureRelation(SCORERS_SOURCE.fetchedAt)

/**
 * Cobertura declarada da artilharia: derivada dos eventos de cada partida,
 * não de uma lista agregada sem procedência. Σgols fecha com o pacote menos
 * os gols contra, que não são creditados a atleta.
 */
export const scorersCoverageNote = `cobertura declarada de ${SCORERS_SOURCE.matchesCovered} partidas · Σgols de atletas ${SCORERS_SOURCE.goalsAttributed}/${SCORERS_SOURCE.goalsInPackage}; gols contra não entram na artilharia`

/**
 * Relação entre a cópia CBF arquivada e o pacote, derivada do metadata da fonte.
 * O pacote não guarda o total de jogos que a tabela CBF imprime, então a UI
 * descreve a relação (marca exibida + ausência de reconciliação) em vez de
 * citar uma contagem que a próxima coleta invalidaria.
 */
export const cbfArchiveProvenance = `a cópia CBF arquivada (${CURRENT_SEASON_SOURCE.cbfStandings.displayedTimestamp}, fuso não declarado) não é reconciliada com os resultados empacotados`

/** Relógio de atualização: corte analítico, última coleta e dias de defasagem. */
export const updateClock = {
  /** Corte analítico como Date (BRT declarado). */
  cutoffDate: new Date(ANALYTICAL_CUTOFF_LOCAL),
  /** Última coleta declarada pelas fontes. */
  lastCollected: CURRENT_SEASON_SOURCE.footballData.collectedAt,
  /** Dias entre o corte e hoje (0 quando o corte é de hoje ou ainda não chegou). */
  get daysSinceCutoff(): number {
    return Math.max(0, Math.floor((Date.now() - this.cutoffDate.getTime()) / 86_400_000))
  },
} as const
