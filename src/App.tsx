import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowUpRight, RotateCcw, Search } from 'lucide-react'
import { getZoneLabel, matchesClubFilter, scorers, standings, SCORERS_SOURCE, zoneLabelsFor, type ClubFilter, type Standing } from './data'
import { ScorersPanel } from './ScorersPanel'
import { InfoIcon, SortIndicator } from './icons'
import { ZoneLegend } from './ZoneLegend'
import { ProjectionProvider, useProjection } from './ProjectionContext'
import { AsyncStatus } from './AsyncStatus'
import { useTableSort, type SortableColumn } from './useTableSort'
import { ZONES, resolveLibertadoresZones, type LibertadoresZones } from './projectionConfig'
import { seasonFacts, cutoffLabel, scorersCaptureLabel, scorersCaptureRelation, scorersCoverageNote, updateClock, cbfArchiveProvenance, formatUtcIso, deriveFreshnessState, sourceStripCopy } from './seasonFacts'
import { buildInfo } from './buildInfo'
import { routeFromPathname, type RouteId } from './navigation'
import { AppHeader, BrandMark } from './AppHeader'
import { MobileNav } from './MobileNav'
import { HeroSection } from './HeroSection'
import { TeamBadge } from './TeamBadge'
import { useThemeMode } from './useThemeMode'
import { applyDocumentHead, HEAD_2026 } from './seasonHead'

/**
 * Rotas pesadas são carregadas sob demanda: Jogos & Confrontos (NextRoundPanel
 * dispara o backtest walk-forward no render), Projeções (section inteira),
 * Metodologia (backtest + auditoria) e Classificações (tabelas derivadas).
 * A Visão Geral permanece síncrona para o primeiro paint não pagar Suspense.
 */
const ClassificacoesTab = lazy(() => import('./ClassificacoesTab').then((module) => ({ default: module.ClassificacoesTab })))
const JogosTab = lazy(() => import('./JogosTab').then((module) => ({ default: module.JogosTab })))
const ElencosTab = lazy(() => import('./ElencosTab').then((module) => ({ default: module.ElencosTab })))
const ProjecoesTab = lazy(() => import('./ProjecoesTab').then((module) => ({ default: module.ProjecoesTab })))
const MetodologiaTab = lazy(() => import('./MetodologiaTab').then((module) => ({ default: module.MetodologiaTab })))

function TabLoading({ label }: { label: string }): JSX.Element {
  return <AsyncStatus phase="loading" message={`Carregando ${label}…`} />
}

const CBF_URL = 'https://www.cbf.com.br/futebol-brasileiro/tabelas/campeonato-brasileiro/serie-a/2026'
const ESPN_URL = 'https://www.espn.com.br/futebol/estatisticas/_/liga/BRA.1/vista/gols'

/** Âncoras legadas da versão de hash puro continuam abrindo a rota certa. */
const LEGACY_HASH_ROUTES: Record<string, { path: string; search?: string }> = {
  '#classificacoes': { path: '/classificacoes' },
  '#jogos': { path: '/jogos' },
  '#calendario': { path: '/jogos' },
  '#resultados': { path: '/jogos' },
  '#confrontos': { path: '/jogos' },
  '#elencos': { path: '/elencos' },
  '#comparador': { path: '/elencos', search: 'vista=comparador' },
  '#projecoes': { path: '/projecoes' },
  '#simulador': { path: '/projecoes', search: 'vista=simulador' },
  '#probabilidades-time': { path: '/projecoes' },
  '#por-pontuacao': { path: '/projecoes', search: 'vista=pontuacao' },
  '#estatisticas': { path: '/metodologia' },
  '#metodologia': { path: '/metodologia' },
  '#forcas-time': { path: '/metodologia' },
  '#dados': { path: '/metodologia' },
  '#auditoria': { path: '/metodologia' },
}

/**
 * Marcador de rota pronta: fica dentro do Suspense, então só monta quando o
 * chunk lazy resolve — é o sinal que tira o `aria-busy` da section.
 */
function RouteReady({ route, onReady }: { route: RouteId; onReady: (route: RouteId) => void }): null {
  useEffect(() => {
    onReady(route)
  }, [onReady, route])
  return null
}

const filters: { id: ClubFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'libertadores', label: 'Libertadores' },
  { id: 'sudamericana', label: 'Sul-Americana' },
  { id: 'sem-internacional', label: 'Sem competição internacional' },
  { id: 'relegation', label: 'Série B' },
]

function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')
}

function zoneClass(position: number, zones?: LibertadoresZones): string {
  if (position <= (zones?.libertadoresTo ?? ZONES.libertadores.to)) return 'qualification'
  if (position <= (zones?.sudamericanaTo ?? ZONES.sudamericana.to)) return 'sudamericana'
  if (position >= ZONES.relegation.from) return 'relegation'
  return 'middle'
}

const standingsColumns: SortableColumn<Standing>[] = [
  { id: 'position', header: 'Pos', accessor: ({ position }) => position, numeric: true },
  { id: 'club', header: 'Clube', accessor: ({ club }) => club, numeric: false },
  { id: 'points', header: 'Pts', accessor: ({ points }) => points, numeric: true },
  { id: 'played', header: 'J', accessor: ({ played }) => played, numeric: true },
]

/**
 * Zonas efetivas dentro do ProjectionProvider: o resultado do worker manda
 * enquanto existir (reflete o cenário simulado); sem resultado, o próprio
 * cenário selecionado resolve as fronteiras — G-6 no default.
 */
function useActiveZones(): LibertadoresZones {
  const { result, scenario } = useProjection()
  return result?.libertadoresZones ?? resolveLibertadoresZones(scenario)
}

/** KPI da visão geral com a linha da Libertadores do cenário ativo. */
function LibertadoresSlotsKpi(): JSX.Element {
  const zones = useActiveZones()
  return (
    <div className="kpi-card"><strong className="kpi-value">{zones.libertadoresTo}</strong><span className="kpi-label">Vagas de Libertadores (1º–{zones.libertadoresTo}º)</span></div>
  )
}

/** Legenda de zonas da classificação presa ao cenário ativo. */
function StandingsZonesLegend(): JSX.Element {
  const zones = useActiveZones()
  const labels = zoneLabelsFor(zones)
  return (
    <>
      <ZoneLegend ariaLabel="Legenda de zonas da classificação" describedBy="standings-zone-legend-note" zones={zones} />
      <p className="zone-legend-note" id="standings-zone-legend-note" role="note">
        Linha da Libertadores: {labels.libertadores.detail}; Sul-Americana {labels.sudamericana.range}. A linha desliza quando uma vaga das copas volta à tabela — ajuste o cenário em Projeções & Simulador. Cada clube ocupa uma única posição: Libertadores, Sul-Americana, meio de tabela e rebaixamento são faixas exclusivas e somam 100%; o título está dentro da Libertadores.
      </p>
    </>
  )
}

/** Linha da classificação da visão geral com zona e rótulo acessível dinâmicos. */
function OverviewStandingsRow({ team, index, customSort }: { team: Standing; index: number; customSort: boolean }): JSX.Element {
  const zones = useActiveZones()
  return (
    <tr className={`standing-row standing-row--${zoneClass(team.position, zones)}`}>
      <td className="position-cell"><span>{String(index + 1).padStart(2, '0')}</span></td>
      <th scope="row" className="club-cell">
        <TeamBadge team={team} />
        <span className="club-cell-name">{team.club}</span>
        {customSort && (
          <span className="official-pos-badge" title={`Posição oficial no campeonato: ${team.position}º`}>
            {team.position}º oficial
          </span>
        )}
        <span className="sr-only">Zona: {getZoneLabel(team.position, zones)}</span>
      </th>
      <td className="points-cell numeric">{team.points}</td>
      <td className="games-cell numeric">{team.played}</td>
    </tr>
  )
}

function App(): JSX.Element {
  const location = useLocation()
  const navigate = useNavigate()
  const { mode: themeMode, setMode: setThemeMode } = useThemeMode()
  const [query, setQuery] = useState('')
  const [clubFilter, setClubFilter] = useState<ClubFilter>('all')
  const activeRoute = routeFromPathname(location.pathname)
  const [visitedRoutes, setVisitedRoutes] = useState<ReadonlySet<RouteId>>(() => new Set<RouteId>(['visao-geral']))
  // `visao-geral` é síncrona: já nasce pronta. As lazy entram quando o marcador monta.
  const [readyRoutes, setReadyRoutes] = useState<ReadonlySet<RouteId>>(() => new Set<RouteId>(['visao-geral']))
  const leader = standings[0]!
  const normalizedQuery = normalizeText(query.trim())

  const filteredStandings = useMemo(
    () => standings.filter((team) => normalizeText(team.club).includes(normalizedQuery)),
    [normalizedQuery],
  )
  const filteredClubs = useMemo(
    () => standings.filter((team) => matchesClubFilter(team.position, clubFilter)),
    [clubFilter],
  )
  const { sortedRows: sortedStandings, sortColumnId, direction, toggleSort, resetSort, ariaSort } = useTableSort(filteredStandings, standingsColumns, 'position')
  const isCustomStandingsSort = sortColumnId !== 'position' || direction !== 'ascending'

  useEffect(() => {
    applyDocumentHead(HEAD_2026)
  }, [])

  // Âncoras legadas (#simulador, #estatisticas…): abrem a rota certa uma vez.
  // Âncoras in-page (#inicio, #classificacao, #artilharia, #clubes) não são
  // rotas — o efeito de rolagem abaixo cuida delas.
  useEffect(() => {
    if (!location.hash || location.hash.startsWith('#/')) return
    const target = LEGACY_HASH_ROUTES[location.hash]
    if (!target) return
    navigate(target.search ? `${target.path}?${target.search}` : target.path, { replace: true })
  }, [location.hash, navigate])

  // Âncoras in-page: rolar suave até o destino (router não faz isso por nós).
  useEffect(() => {
    if (!location.hash || location.hash.startsWith('#/')) return
    if (LEGACY_HASH_ROUTES[location.hash]) return
    const target = document.getElementById(location.hash.slice(1))
    if (!target) return
    window.requestAnimationFrame(() => {
      // jsdom e leitores antigos não implementam scrollIntoView.
      if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ behavior: 'smooth' })
    })
  }, [location.hash])

  // Navegação por rota nova começa no topo; âncoras cuidam do próprio scroll.
  const scrolledFor = useRef<string | null>(null)
  useEffect(() => {
    if (location.hash) return
    if (scrolledFor.current === location.pathname) return
    scrolledFor.current = location.pathname
    document.documentElement.scrollTop = 0
  }, [location.pathname, location.hash])

  // Rota visitada continua montada (estado local preservado ao navegar),
  // mas nunca é montada antes da primeira visita — é o que mantém o boot leve.
  useEffect(() => {
    setVisitedRoutes((current) => (current.has(activeRoute) ? current : new Set(current).add(activeRoute)))
  }, [activeRoute])

  const isRouteMounted = (route: RouteId): boolean => route === activeRoute || visitedRoutes.has(route)
  /** Rota ativa sem chunk montado fica `aria-busy`; rota oculta não declara estado. */
  const isRouteBusy = (route: RouteId): boolean | undefined => (activeRoute === route ? !readyRoutes.has(route) : undefined)
  const markRouteReady = useCallback((route: RouteId) => {
    setReadyRoutes((current) => (current.has(route) ? current : new Set(current).add(route)))
  }, [])
  // Toda rota com componente que consome projeção ativa o provider. Jogos
  // consome (TeamAnalysisPanel), mas não deve pagar o Monte Carlo: a rota
  // roda em `snapshot`, que só adota o artefato publicado/cache.
  const projectionRoutesActive = activeRoute === 'projecoes' || activeRoute === 'metodologia' || activeRoute === 'jogos'
  const projectionLoadMode = activeRoute === 'jogos' ? 'snapshot' : 'full'
  // A borda lê o relógio uma vez; a copy é pura e recebe o valor pronto.
  const daysSinceCutoff = updateClock.daysSinceCutoff
  const sourceCopy = sourceStripCopy({
    freshness: deriveFreshnessState({ seasonState: seasonFacts.seasonState, daysSinceCutoff }),
    cutoffLabel,
    lastMatchLabel: seasonFacts.lastMatchLabel,
    playedCount: seasonFacts.playedCount,
    scheduledCount: seasonFacts.scheduledCount,
    daysSinceCutoff,
  })

  return (
    <>
      <a className="skip-link" href="#conteudo">Pular para o conteúdo</a>
      <AppHeader themeMode={themeMode} onThemeChange={setThemeMode} />
      <MobileNav />

      <main id="conteudo">
        <ProjectionProvider enabled={projectionRoutesActive} mode={projectionLoadMode}>
        {activeRoute === 'visao-geral' && <HeroSection leader={leader} />}
        <div className="season-switch-bar">
          <a className="season-switch-link" href={import.meta.env.BASE_URL}>Calendário 2027</a>
        </div>

        <section className="source-strip" aria-label="Fonte e horário dos dados">
          <div className="snapshot-summary">
            <span className="snapshot-badge">{sourceCopy.badge}</span>
            <div className="snapshot-copy">
              <p className="snapshot-state">{sourceCopy.headline}</p>
              <p>{sourceCopy.cutoffLine}</p>
            </div>
          </div>
          <div className="source-strip-right">
            <div className="update-clock" aria-label="Relógio de atualização dos dados">
              <div><strong>{sourceCopy.freshnessLabel}</strong><span>{sourceCopy.freshnessValue}</span></div>
              <div><strong>{sourceCopy.nextLabel}</strong><span>{sourceCopy.nextValue}</span></div>
            </div>
            <a className="cbf-source" href={CBF_URL} target="_blank" rel="noreferrer">
              <img className="cbf-logo" src="https://www.cbf.com.br/logo/logo-verde.svg" alt="" aria-hidden="true" loading="lazy" onError={(event) => { event.currentTarget.style.display = 'none' }} />
              CBF <ArrowUpRight aria-hidden="true" size={13} strokeWidth={2.4} />
            </a>
          </div>
        </section>

        <div className="content-wrap">
          <section id="painel-visao-geral" aria-busy={isRouteBusy('visao-geral')} hidden={activeRoute !== 'visao-geral'}>
            <section className="kpi-strip" aria-label="Indicadores da temporada">
              <div className="kpi-card"><strong className="kpi-value">{leader.points}</strong><span className="kpi-label">Pontos do líder · {leader.club}</span></div>
              <div className="kpi-card"><strong className="kpi-value">{seasonFacts.playedCount}<span className="kpi-divider">/{seasonFacts.scheduledCount}</span></strong><span className="kpi-label">Jogos disputados no corte</span></div>
              <LibertadoresSlotsKpi />
              <div className="kpi-card">
                <strong className="kpi-value">
                  {seasonFacts.seasonState === 'complete'
                    ? <>{seasonFacts.playedCount}<span className="kpi-divider">/{seasonFacts.scheduledCount}</span></>
                    : seasonFacts.remainingCount}
                </strong>
                <span className="kpi-label">{seasonFacts.seasonState === 'complete' ? 'Temporada encerrada' : 'Jogos restantes · rodadas + adiados'}</span>
              </div>
            </section>

            <section className="dashboard-grid" id="classificacao" aria-labelledby="standings-title">
              <div className="standings-panel panel">
                <div className="section-heading">
                  <div><p className="eyebrow eyebrow-dark">A CORRIDA PELO TOPO</p><h2 id="standings-title">Classificação</h2></div>
                  <span className="section-index">01 <span>/ TABELA</span></span>
                </div>
                <div className="table-tools">
                  <label className="search-field">
                    <Search aria-hidden="true" />
                    <span className="sr-only">Buscar clube na classificação</span>
                    <input
                      aria-label="Buscar clube na classificação"
                      type="search"
                      value={query}
                      onChange={(event) => setQuery(event.currentTarget.value)}
                      placeholder="Buscar clube..."
                    />
                  </label>
                  {isCustomStandingsSort && (
                    <button type="button" className="reset-sort-btn" onClick={resetSort} title="Restaurar ordenação oficial (1º ao 20º)">
                      <RotateCcw aria-hidden="true" size={12} strokeWidth={2.4} /> Ordem oficial (1º–20º)
                    </button>
                  )}
                  <p className="result-count" aria-live="polite">
                    {filteredStandings.length} {filteredStandings.length === 1 ? 'clube encontrado' : 'clubes encontrados'}
                  </p>
                </div>
                <StandingsZonesLegend />
                <div className="table-scroll" role="region" aria-label="Tabela classificatória; role para rolagem horizontal em telas pequenas" tabIndex={0}>
                  <table>
                    <thead>
                      <tr>
                        {standingsColumns.map((column) => (
                          <th key={column.id} scope="col" className={column.numeric ? 'numeric sortable' : 'sortable'} aria-sort={ariaSort(column.id)}>
                            <button type="button" className="sort-button" onClick={() => toggleSort(column.id)}>
                              {column.header}
                              <span className="sort-indicator" aria-hidden="true"><SortIndicator ariaSort={ariaSort(column.id)} /></span>
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sortedStandings.map((team, index) => (
                        <OverviewStandingsRow key={team.club} team={team} index={index} customSort={isCustomStandingsSort} />
                      ))}
                      {sortedStandings.length === 0 && (
                        <tr><td className="empty-state" colSpan={4}>Nenhum clube encontrado. Tente outro nome.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <details className="clean-disclosure">
                  <summary><InfoIcon className="inline-icon" /> Notas de conciliação de dados</summary>
                  <p className="table-note">Classificação calculada dos resultados do pacote; {cbfArchiveProvenance}. O número de jogos varia entre os clubes.</p>
                </details>
              </div>

              <ScorersPanel scorers={scorers} source={SCORERS_SOURCE} />
            </section>

            <section className="clubs-section" id="clubes" aria-labelledby="clubs-title">
              <div className="clubs-heading">
                <div><p className="eyebrow eyebrow-dark">OS PROTAGONISTAS</p><h2 id="clubs-title">Clubes da Série A</h2></div>
                <p>Vinte histórias, uma só disputa.<br />Filtre pela faixa da tabela.</p>
              </div>
              <div className="club-filters" role="group" aria-label="Filtrar clubes por zona da tabela">
                {filters.map((filter) => (
                  <button
                    aria-pressed={clubFilter === filter.id}
                    className={clubFilter === filter.id ? 'filter-button is-selected' : 'filter-button'}
                    key={filter.id}
                    onClick={() => setClubFilter(filter.id)}
                    type="button"
                  >{filter.label}</button>
                ))}
                <span className="filter-count" aria-live="polite">{filteredClubs.length} clubes</span>
              </div>
              <ul className="club-list" aria-label="Clubes filtrados por zona">
                {filteredClubs.map((team) => (
                  <li className={`club-card club-card--${zoneClass(team.position)}`} key={team.club}>
                    <span className="club-card-position">{String(team.position).padStart(2, '0')}</span>
                    <TeamBadge team={team} />
                    <span className="club-card-name">{team.club}</span>
                    <span className="club-card-points">{team.points}<small> PTS</small></span>
                  </li>
                ))}
              </ul>
            </section>
          </section>

          <section id="painel-classificacoes" aria-busy={isRouteBusy('classificacoes')} hidden={activeRoute !== 'classificacoes'}>
            {isRouteMounted('classificacoes') && (
              <Suspense fallback={<TabLoading label="classificações" />}>
                <ClassificacoesTab />
                <RouteReady route="classificacoes" onReady={markRouteReady} />
              </Suspense>
            )}
          </section>

          <section id="painel-jogos" aria-busy={isRouteBusy('jogos')} hidden={activeRoute !== 'jogos'}>
            {isRouteMounted('jogos') && (
              <Suspense fallback={<TabLoading label="jogos e confrontos" />}>
                <JogosTab />
                <RouteReady route="jogos" onReady={markRouteReady} />
              </Suspense>
            )}
            <div id="painel-confrontos" hidden={activeRoute !== 'jogos'} />
          </section>

          <section id="painel-elencos" aria-busy={isRouteBusy('elencos')} hidden={activeRoute !== 'elencos'}>
            {isRouteMounted('elencos') && (
              <Suspense fallback={<TabLoading label="elencos e comparador" />}>
                <ElencosTab />
                <RouteReady route="elencos" onReady={markRouteReady} />
              </Suspense>
            )}
          </section>

          <section id="painel-projecoes" aria-busy={isRouteBusy('projecoes')} hidden={activeRoute !== 'projecoes'}>
            {isRouteMounted('projecoes') && (
              <Suspense fallback={<TabLoading label="projeções" />}>
                <ProjecoesTab />
                <RouteReady route="projecoes" onReady={markRouteReady} />
              </Suspense>
            )}
          </section>

          <section id="painel-metodologia" aria-busy={isRouteBusy('metodologia')} hidden={activeRoute !== 'metodologia'}>
            {isRouteMounted('metodologia') && (
              <Suspense fallback={<TabLoading label="metodologia e auditoria" />}>
                <MetodologiaTab />
                <RouteReady route="metodologia" onReady={markRouteReady} />
              </Suspense>
            )}
            <div id="painel-dados" hidden={activeRoute !== 'metodologia'} />
          </section>
        </div>
        </ProjectionProvider>
      </main>

      <footer className="site-footer">
        <div className="footer-brand"><BrandMark /><strong>BRASILEIRÃO <span>2026</span></strong></div>
        <p>Snapshot estático · Simulações em segundo plano · Sem dados ao vivo.</p>
        <div className="footer-sources"><a href={CBF_URL} target="_blank" rel="noreferrer"><img className="cbf-logo" src="https://www.cbf.com.br/logo/logo-verde.svg" alt="" aria-hidden="true" loading="lazy" onError={(event) => { event.currentTarget.style.display = 'none' }} /> CBF · Página atual de classificação <ArrowUpRight aria-hidden="true" size={12} strokeWidth={2.4} /></a><a href={ESPN_URL} target="_blank" rel="noreferrer">ESPN · Consulta externa <ArrowUpRight aria-hidden="true" size={12} strokeWidth={2.4} /></a></div>
        <details className="footer-provenance">
          <summary>Proveniência, corte analítico e critérios das fontes</summary>
          <p>Corte analítico dos resultados: {cutoffLabel}. A classificação local é derivada do pacote, não uma classificação CBF oficial; {cbfArchiveProvenance}. A página CBF atual não faz parte do pacote. Artilharia: {SCORERS_SOURCE.name}, captura {scorersCaptureLabel}, {scorersCaptureRelation}; {scorersCoverageNote}.</p>
          <p>Versão {buildInfo.version} · build {buildInfo.sha7} · {buildInfo.time ? formatUtcIso(buildInfo.time) : 'data do commit indisponível'}</p>
        </details>
      </footer>
    </>
  )
}

export default App
