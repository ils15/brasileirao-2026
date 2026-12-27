import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type JSX } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { AppHeader, BrandMark } from './AppHeader'
import { AsyncStatus } from './AsyncStatus'
import { Hero2027 } from './Hero2027'
import { Inicio2027 } from './Inicio2027'
import { MobileNav } from './MobileNav'
import { Projection2027Provider } from './Projection2027Context'
import { buildCalendarSummary, formatCalendarWindow } from './calendarSummary'
import { formatIsoDateBr } from './clubs2027View'
import { resolveRoute, type RouteId } from './navigation'
import { applyDocumentHead, HEAD_2027 } from './seasonHead'
import { clubs2027, fixtures2027, meta2027 } from './serieA2027'
import { formatUtcIso } from './seasonFacts'
import { buildInfo } from './buildInfo'
import { useThemeMode } from './useThemeMode'

/**
 * Painel principal da temporada corrente (Série A 2027), montado na rota `/`.
 * Mesma experiência "em números" da temporada 2026, com os dados de 2027:
 * pré-temporada (calendário da tabela básica CBF + projeções + elencos e
 * estatísticas de jogadores + comparador). Nada de resultado 2027: o que é
 * projeção ou base 2026 aparece rotulado nas próprias abas.
 */

const Tabelas2027 = lazy(() => import('./Tabelas2027').then((module) => ({ default: module.Tabelas2027 })))
const Jogos2027Tab = lazy(() => import('./Jogos2027Tab').then((module) => ({ default: module.Jogos2027Tab })))
const ElencosTab = lazy(() => import('./ElencosTab').then((module) => ({ default: module.ElencosTab })))
const Projecoes2027Tab = lazy(() => import('./Projecoes2027Tab').then((module) => ({ default: module.Projecoes2027Tab })))
const Metodologia2027Tab = lazy(() => import('./Metodologia2027Tab').then((module) => ({ default: module.Metodologia2027Tab })))

function TabLoading({ label }: { label: string }): JSX.Element {
  return <AsyncStatus phase="loading" message={`Carregando ${label}…`} />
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

export function Painel2027(): JSX.Element {
  const location = useLocation()
  const { mode: themeMode, setMode: setThemeMode } = useThemeMode()
  const activeRoute = resolveRoute(location.pathname).route
  const [visitedRoutes, setVisitedRoutes] = useState<ReadonlySet<RouteId>>(() => new Set<RouteId>(['visao-geral']))
  const [readyRoutes, setReadyRoutes] = useState<ReadonlySet<RouteId>>(() => new Set<RouteId>(['visao-geral']))

  useEffect(() => {
    applyDocumentHead(HEAD_2027)
  }, [])

  useEffect(() => {
    setVisitedRoutes((current) => (current.has(activeRoute) ? current : new Set(current).add(activeRoute)))
  }, [activeRoute])

  // Navegação por rota nova começa no topo; âncoras cuidam do próprio scroll.
  const [scrolledFor, setScrolledFor] = useState<string | null>(null)
  useEffect(() => {
    if (location.hash) return
    if (scrolledFor === location.pathname) return
    setScrolledFor(location.pathname)
    document.documentElement.scrollTop = 0
  }, [location.pathname, location.hash, scrolledFor])

  const isRouteMounted = (route: RouteId): boolean => route === activeRoute || visitedRoutes.has(route)
  const isRouteBusy = (route: RouteId): boolean | undefined => (activeRoute === route ? !readyRoutes.has(route) : undefined)
  const markRouteReady = useCallback((route: RouteId) => {
    setReadyRoutes((current) => (current.has(route) ? current : new Set(current).add(route)))
  }, [])

  // Início, Tabelas e Projeções compartilham a mesma projeção 2027 (um fetch/worker).
  const projectionEnabled = activeRoute === 'visao-geral' || activeRoute === 'classificacoes' || activeRoute === 'projecoes'

  const summary = useMemo(() => buildCalendarSummary(fixtures2027), [])
  const clubCount = Object.keys(clubs2027).length
  const nextWindow = summary.nextWindow
  const windowLabel = nextWindow ? formatCalendarWindow([nextWindow.start, nextWindow.end]) : 'Data pendente'

  return (
    <>
      <a className="skip-link" href="#conteudo">Pular para o conteúdo</a>
      <AppHeader themeMode={themeMode} onThemeChange={setThemeMode} season="2027" />
      <MobileNav season="2027" />

      <main id="conteudo">
        <Projection2027Provider enabled={projectionEnabled}>
          {activeRoute === 'visao-geral' && <Hero2027 />}
          <div className="season-switch-bar">
            <p className="season-switch-note">Temporada corrente 2027 · pré-temporada — a temporada 2026 encerrada está no arquivo histórico.</p>
            <Link className="season-switch-link" to="/2026">Arquivo 2026</Link>
          </div>

          <section className="source-strip" aria-label="Fonte e horário dos dados">
            <div className="snapshot-summary">
              <span className="snapshot-badge">TABELA BÁSICA CBF 2027</span>
              <div className="snapshot-copy">
                <p className="snapshot-state">Calendário 2027: {clubCount} clubes · {summary.totalMatches} jogos em {summary.roundCount} rodadas</p>
                <p>Emitida em {formatIsoDateBr(meta2027.issued)} · coletada em {formatIsoDateBr(meta2027.collected)} · datas são janelas provisórias (horários e locais pendentes) · nenhum resultado de 2027 atribuído.</p>
              </div>
            </div>
            <div className="source-strip-right">
              <div className="update-clock" aria-label="Relógio de atualização dos dados">
                <div><strong>Temporada 2027</strong><span>pré-temporada · 0 jogos disputados</span></div>
                <div><strong>Próxima janela</strong><span>{nextWindow ? `${windowLabel}` : 'Data pendente'}</span></div>
              </div>
              <a className="cbf-source" href={meta2027.url} target="_blank" rel="noreferrer">
                <img className="cbf-logo" src="https://www.cbf.com.br/logo/logo-verde.svg" alt="" aria-hidden="true" loading="lazy" onError={(event) => { event.currentTarget.style.display = 'none' }} />
                CBF <ArrowUpRight aria-hidden="true" size={13} strokeWidth={2.4} />
              </a>
            </div>
          </section>

          <div className="content-wrap">
            <section id="painel-visao-geral" aria-busy={isRouteBusy('visao-geral')} hidden={activeRoute !== 'visao-geral'}>
              <Inicio2027 />
            </section>

            <section id="painel-classificacoes" aria-busy={isRouteBusy('classificacoes')} hidden={activeRoute !== 'classificacoes'}>
              {isRouteMounted('classificacoes') && (
                <Suspense fallback={<TabLoading label="tabelas" />}>
                  <Tabelas2027 />
                  <RouteReady route="classificacoes" onReady={markRouteReady} />
                </Suspense>
              )}
            </section>

            <section id="painel-jogos" aria-busy={isRouteBusy('jogos')} hidden={activeRoute !== 'jogos'}>
              {isRouteMounted('jogos') && (
                <Suspense fallback={<TabLoading label="calendário 2027" />}>
                  <Jogos2027Tab />
                  <RouteReady route="jogos" onReady={markRouteReady} />
                </Suspense>
              )}
            </section>

            <section id="painel-elencos" aria-busy={isRouteBusy('elencos')} hidden={activeRoute !== 'elencos'}>
              {isRouteMounted('elencos') && (
                <Suspense fallback={<TabLoading label="jogadores e comparador" />}>
                  <ElencosTab />
                  <RouteReady route="elencos" onReady={markRouteReady} />
                </Suspense>
              )}
            </section>

            <section id="painel-projecoes" aria-busy={isRouteBusy('projecoes')} hidden={activeRoute !== 'projecoes'}>
              {isRouteMounted('projecoes') && (
                <Suspense fallback={<TabLoading label="projeções 2027" />}>
                  <Projecoes2027Tab />
                  <RouteReady route="projecoes" onReady={markRouteReady} />
                </Suspense>
              )}
            </section>

            <section id="painel-metodologia" aria-busy={isRouteBusy('metodologia')} hidden={activeRoute !== 'metodologia'}>
              {isRouteMounted('metodologia') && (
                <Suspense fallback={<TabLoading label="metodologia e auditoria" />}>
                  <Metodologia2027Tab />
                  <RouteReady route="metodologia" onReady={markRouteReady} />
                </Suspense>
              )}
            </section>
          </div>
        </Projection2027Provider>
      </main>

      <footer className="site-footer">
        <div className="footer-brand"><BrandMark /><strong>PAINEL BRASILEIRÃO <span>· 2027</span></strong></div>
        <p>Snapshot estático · Pré-temporada 2027 · Simulações em segundo plano · Sem dados ao vivo.</p>
        <div className="footer-sources">
          <a href={meta2027.url} target="_blank" rel="noreferrer"><img className="cbf-logo" src="https://www.cbf.com.br/logo/logo-verde.svg" alt="" aria-hidden="true" loading="lazy" onError={(event) => { event.currentTarget.style.display = 'none' }} /> CBF · Tabela básica 2027 <ArrowUpRight aria-hidden="true" size={12} strokeWidth={2.4} /></a>
          <Link to="/2026">Arquivo histórico 2026 <ArrowUpRight aria-hidden="true" size={12} strokeWidth={2.4} /></Link>
        </div>
        <details className="footer-provenance">
          <summary>Proveniência, pré-temporada e critérios das fontes</summary>
          <p>Tabela básica CBF 2027: emitida em {formatIsoDateBr(meta2027.issued)}, coletada em {formatIsoDateBr(meta2027.collected)} (SHA-256 {meta2027.sha256}). As datas são janelas não confirmadas, com horários e locais pendentes; nenhum resultado de 2027 foi atribuído. Projeções: {clubCount} clubes zerados e {summary.totalMatches} jogos simulados pelo mesmo motor Monte Carlo da temporada 2026, com o λ congelado no modelo ao fim de 2026 (treino 2012–2025 + 2026 encerrada). Elencos e estatísticas de jogadores: FotMob (temporada 2026, Série A + Série B).</p>
          <p>Versão {buildInfo.version} · build {buildInfo.sha7} · {buildInfo.time ? formatUtcIso(buildInfo.time) : 'data do commit indisponível'}</p>
        </details>
      </footer>
    </>
  )
}
