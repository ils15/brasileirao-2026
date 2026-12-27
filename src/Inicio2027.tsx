import { useMemo, useState, type JSX } from 'react'
import { Link } from 'react-router-dom'
import { buildCalendarSummary, formatCalendarWindow } from './calendarSummary'
import { ClubMark2027 } from './ClubMark2027'
import { clubs2027List } from './clubs2027View'
import { Projection2027Standings } from './Projection2027Standings'
import { useProjection2027 } from './Projection2027Context'
import { projection2027ClubMeta } from './projection2027Meta'
import { resolveLibertadoresZones } from './projectionConfig'
import { clubs2027, fixtures2027 } from './serieA2027'

type ClubFilter2027 = 'all' | 'promoted' | 'present'

const CLUB_FILTERS: { id: ClubFilter2027; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'promoted', label: 'Promovidos (sem 2026 na Série A)' },
  { id: 'present', label: 'Presentes em 2026' },
]

/**
 * Visão Geral 2027: indicadores da pré-temporada, tabela projetada (a mesma
 * projeção de Projeções/Cenários), recorte do calendário e os 20 clubes.
 * Nenhum resultado de 2027 é fabricado — tudo que é projeção ou base 2026
 * aparece rotulado como tal.
 */
export function Inicio2027(): JSX.Element {
  const [clubFilter, setClubFilter] = useState<ClubFilter2027>('all')
  const summary = useMemo(() => buildCalendarSummary(fixtures2027), [])
  const meta = useMemo(() => projection2027ClubMeta(), [])
  const { result, scenario } = useProjection2027()
  const zones = result?.libertadoresZones ?? resolveLibertadoresZones(scenario)
  const metaById = useMemo(() => new Map(meta.map((entry) => [entry.id, entry])), [meta])
  const promotedCount = meta.filter((entry) => entry.promoted).length
  const presentCount = meta.length - promotedCount
  const clubs = useMemo(
    () =>
      clubs2027List.filter((club) => {
        const entry = metaById.get(club.id)
        if (clubFilter === 'promoted') return entry?.promoted === true
        if (clubFilter === 'present') return entry?.promoted === false
        return true
      }),
    [clubFilter, metaById],
  )
  const roundOne = useMemo(() => fixtures2027.filter((fixture) => fixture.round === 1), [])
  const maxMonthCount = summary.byMonth.reduce((max, month) => Math.max(max, month.count), 0)
  const nextWindow = summary.nextWindow
  const windowLabel = nextWindow ? formatCalendarWindow([nextWindow.start, nextWindow.end]) : 'Data pendente'

  return (
    <>
      <section className="kpi-strip" aria-label="Indicadores da temporada">
        <div className="kpi-card">
          <strong className="kpi-value">{Object.keys(clubs2027).length}</strong>
          <span className="kpi-label">Clubes na Série A 2027</span>
        </div>
        <div className="kpi-card">
          <strong className="kpi-value">{summary.totalMatches}<span className="kpi-divider"> / {summary.roundCount} rodadas</span></strong>
          <span className="kpi-label">Jogos na tabela básica CBF 2027</span>
        </div>
        <div className="kpi-card">
          <strong className="kpi-value">{zones.libertadoresTo}</strong>
          <span className="kpi-label">Vagas de Libertadores (1º–{zones.libertadoresTo}º)</span>
        </div>
        <div className="kpi-card">
          <strong className="kpi-value">0<span className="kpi-divider">/{summary.totalMatches}</span></strong>
          <span className="kpi-label">Jogos disputados em 2027 · pré-temporada</span>
        </div>
      </section>

      <section className="dashboard-grid" id="tabela-projetada" aria-labelledby="projected-standings-title">
        <div className="standings-panel panel">
          <div className="section-heading">
            <div><p className="eyebrow eyebrow-dark">PRÉ-TEMPORADA · PROJEÇÃO 2027</p><h2 id="projected-standings-title">Tabela projetada 2027</h2></div>
            <span className="section-index">01 <span>/ PROJEÇÃO</span></span>
          </div>
          <p className="table-note table-note--lead">
            <strong>Sem jogos em 2027 ainda:</strong> nenhum resultado foi disputado, então não existe classificação
            real. A ordem abaixo é a <strong>projeção</strong> de pontos esperados do modelo (base 2026 + histórico
            2012–2025) sobre as 380 partidas da tabela básica CBF — não é placar nem tabela oficial.
          </p>
          <Projection2027Standings caption="Tabela projetada 2027 por pontos esperados" />
          <p className="table-note">
            Cenário de vagas ativo: G-{zones.libertadoresTo} (1º–{zones.libertadoresTo}º na Libertadores). Ajuste o
            cenário e veja probabilidades por clube em <Link className="text-link" to="/projecoes">Projeções &amp; Cenários</Link>.
          </p>
        </div>

        <div className="panel calendar-preview">
          <div className="section-heading">
            <div><p className="eyebrow eyebrow-dark">TABELA BÁSICA CBF</p><h2 id="calendar-preview-title">Calendário 2027</h2></div>
            <span className="section-index">02 <span>/ CALENDÁRIO</span></span>
          </div>
          <div className="br27-scope calendar-preview-body">
            <div className="br27-summary calendar-preview-summary">
              <div className="br27-summary-copy">
                <p><strong>Próxima janela:</strong> {nextWindow ? `${windowLabel} (rodada ${nextWindow.round})` : 'Data pendente'}</p>
                <p>{summary.roundCount} rodadas · {summary.matchesPerRound} jogos por rodada</p>
              </div>
              {summary.byMonth.length > 0 && (
                <div className="br27-months">
                  <p className="br27-months-title">Jogos por mês</p>
                  <div
                    className="br27-months-bars"
                    role="img"
                    aria-label={`Jogos por mês: ${summary.byMonth.map((month) => `${month.label} ${month.count}`).join(', ')}`}
                  >
                    {summary.byMonth.map((month) => (
                      <span className="br27-month" key={month.month}>
                        <span className="br27-month-bar" aria-hidden="true">
                          <span
                            className="br27-month-fill"
                            style={{ height: `${maxMonthCount > 0 ? Math.round((month.count / maxMonthCount) * 100) : 0}%` }}
                          />
                        </span>
                        <span className="br27-month-label" aria-hidden="true">{month.label} {month.count}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <h3 className="calendar-preview-subtitle">Rodada 1 <span className="calendar-preview-window">{formatCalendarWindow(roundOne[0]?.dates ?? [])}</span></h3>
            <ul className="calendar-preview-list" aria-label="Jogos da rodada 1 de 2027">
              {roundOne.map((match) => (
                <li key={match.ref}>
                  <strong>{clubs2027[match.home] ?? match.home} × {clubs2027[match.away] ?? match.away}</strong>
                </li>
              ))}
            </ul>
            <p className="br27-notice">
              Tabela básica: as datas são janelas não confirmadas e os horários e locais ainda estão pendentes.
            </p>
          </div>
          <Link className="text-link" to="/jogos">Ver os {summary.totalMatches} jogos do calendário <span aria-hidden="true">→</span></Link>
        </div>
      </section>

      <section className="clubs-section" id="clubes" aria-labelledby="clubs-title">
        <div className="clubs-heading">
          <div><p className="eyebrow eyebrow-dark">OS PROTAGONISTAS</p><h2 id="clubs-title">Clubes da Série A 2027</h2></div>
          <p>Vinte clubes, uma só disputa.<br />Quatro promovidos entram sem 2026 na Série A.</p>
        </div>
        <div className="club-filters" role="group" aria-label="Filtrar clubes da Série A 2027">
          {CLUB_FILTERS.map((filter) => (
            <button
              aria-pressed={clubFilter === filter.id}
              className={clubFilter === filter.id ? 'filter-button is-selected' : 'filter-button'}
              key={filter.id}
              onClick={() => setClubFilter(filter.id)}
              type="button"
            >{filter.label}</button>
          ))}
          <span className="filter-count" aria-live="polite">{clubs.length} clubes</span>
        </div>
        <ul className="club-list" aria-label="Clubes da Série A 2027 filtrados">
          {clubs.map((club) => {
            const entry = metaById.get(club.id)
            return (
              <li className="club-card" key={club.id}>
                <ClubMark2027 clubId={club.id} initials={club.initials} />
                <span className="club-card-name">{club.club}</span>
                {entry?.promoted && <span className="club-card-note">Promovido</span>}
              </li>
            )
          })}
        </ul>
        <p className="table-note">
          {promotedCount} promovidos (sem 2026 na Série A) · {presentCount} clubes vindos da Série A 2026. Elencos e
          estatísticas de jogadores em <Link className="text-link" to="/elencos">Jogadores &amp; Comparador</Link>.
        </p>
      </section>
    </>
  )
}
