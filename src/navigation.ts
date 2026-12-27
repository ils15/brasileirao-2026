import type { LucideIcon } from 'lucide-react'
import { CalendarDays, ChartLine, LayoutDashboard, ListOrdered, ShieldCheck, Users } from 'lucide-react'

/**
 * Rotas do react-router e seus metadados de navegação. Header (desktop) e
 * barra inferior (mobile) consomem a mesma lista — os destinos nunca divergem.
 *
 * A rota raiz é a temporada corrente (2027). A temporada 2026 encerrada
 * continua consultável como arquivo histórico sob o prefixo `/2026`.
 */

export type RouteId = 'visao-geral' | 'classificacoes' | 'jogos' | 'elencos' | 'projecoes' | 'metodologia'
export type SeasonId = '2027' | '2026'

export interface AppRoute {
  id: RouteId
  /** Caminho do router; `/` é a Visão Geral da temporada corrente. */
  path: string
  /** Rótulo completo da navegação desktop e dos testes. */
  label: string
  /** Rótulo curto da barra inferior no mobile. */
  shortLabel: string
  icon: LucideIcon
}

export const CURRENT_SEASON: SeasonId = '2027'
export const ARCHIVE_SEASON: SeasonId = '2026'
/** Prefixo das rotas do arquivo histórico 2026. */
export const ARCHIVE_BASE = '/2026'

interface RouteDefinition {
  id: RouteId
  segment: string
  label2027: string
  label2026: string
  shortLabel2027: string
  shortLabel2026: string
  icon: LucideIcon
}

const DEFINITIONS: readonly RouteDefinition[] = [
  { id: 'visao-geral', segment: '', label2027: 'Visão Geral', label2026: 'Visão Geral', shortLabel2027: 'Início', shortLabel2026: 'Início', icon: LayoutDashboard },
  { id: 'classificacoes', segment: '/classificacoes', label2027: 'Tabelas & Análises', label2026: 'Classificações & Análises', shortLabel2027: 'Tabelas', shortLabel2026: 'Tabelas', icon: ListOrdered },
  { id: 'jogos', segment: '/jogos', label2027: 'Jogos & Calendário', label2026: 'Jogos & Confrontos', shortLabel2027: 'Jogos', shortLabel2026: 'Jogos', icon: CalendarDays },
  { id: 'elencos', segment: '/elencos', label2027: 'Jogadores & Comparador', label2026: 'Elencos & Comparador', shortLabel2027: 'Jogadores', shortLabel2026: 'Elencos', icon: Users },
  { id: 'projecoes', segment: '/projecoes', label2027: 'Projeções & Cenários', label2026: 'Projeções & Simulador', shortLabel2027: 'Projeções', shortLabel2026: 'Projeções', icon: ChartLine },
  { id: 'metodologia', segment: '/metodologia', label2027: 'Metodologia & Auditoria', label2026: 'Metodologia & Auditoria', shortLabel2027: 'Método', shortLabel2026: 'Método', icon: ShieldCheck },
]

function buildRoutes(season: SeasonId): AppRoute[] {
  const base = season === ARCHIVE_SEASON ? ARCHIVE_BASE : ''
  return DEFINITIONS.map((definition) => ({
    id: definition.id,
    path: definition.segment === '' ? (base === '' ? '/' : base) : `${base}${definition.segment}`,
    label: season === ARCHIVE_SEASON ? definition.label2026 : definition.label2027,
    shortLabel: season === ARCHIVE_SEASON ? definition.shortLabel2026 : definition.shortLabel2027,
    icon: definition.icon,
  }))
}

export const CURRENT_ROUTES: readonly AppRoute[] = buildRoutes(CURRENT_SEASON)
export const ARCHIVE_ROUTES: readonly AppRoute[] = buildRoutes(ARCHIVE_SEASON)

export function routesForSeason(season: SeasonId): readonly AppRoute[] {
  return season === ARCHIVE_SEASON ? ARCHIVE_ROUTES : CURRENT_ROUTES
}

export interface ResolvedRoute {
  season: SeasonId
  route: RouteId
}

function matchRoute(routes: readonly AppRoute[], path: string): RouteId {
  const route = routes.find((candidate) => candidate.path !== '/' && candidate.path === path)
  if (route) return route.id
  // Visão Geral é a raiz da temporada (`/` ou `/2026`), com ou sem barra final.
  return 'visao-geral'
}

/**
 * Deriva temporada e rota do pathname. Qualquer caminho sob `/2026` é o
 * arquivo histórico; o restante pertence à temporada corrente (2027).
 */
export function resolveRoute(pathname: string): ResolvedRoute {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') || '/' : pathname
  if (normalized === ARCHIVE_BASE || normalized.startsWith(`${ARCHIVE_BASE}/`)) {
    const rest = normalized.slice(ARCHIVE_BASE.length)
    const full = rest === '' || rest === '/' ? ARCHIVE_BASE : `${ARCHIVE_BASE}${rest}`
    return { season: ARCHIVE_SEASON, route: matchRoute(ARCHIVE_ROUTES, full) }
  }
  return { season: CURRENT_SEASON, route: matchRoute(CURRENT_ROUTES, normalized) }
}

/** Deriva a rota ativa do pathname (compatibilidade: ano implícito). */
export function routeFromPathname(pathname: string): RouteId {
  return resolveRoute(pathname).route
}

/**
 * Âncoras legadas da versão de hash puro da temporada 2026: continuam abrindo
 * a rota equivalente no arquivo histórico, independente da temporada em que o
 * link antigo é aberto.
 */
export const LEGACY_HASH_ROUTES: Record<string, { path: string; search?: string }> = {
  '#classificacoes': { path: `${ARCHIVE_BASE}/classificacoes` },
  '#jogos': { path: `${ARCHIVE_BASE}/jogos` },
  '#calendario': { path: `${ARCHIVE_BASE}/jogos` },
  '#resultados': { path: `${ARCHIVE_BASE}/jogos` },
  '#confrontos': { path: `${ARCHIVE_BASE}/jogos` },
  '#elencos': { path: `${ARCHIVE_BASE}/elencos` },
  '#comparador': { path: `${ARCHIVE_BASE}/elencos`, search: 'vista=comparador' },
  '#projecoes': { path: `${ARCHIVE_BASE}/projecoes` },
  '#simulador': { path: `${ARCHIVE_BASE}/projecoes`, search: 'vista=simulador' },
  '#probabilidades-time': { path: `${ARCHIVE_BASE}/projecoes` },
  '#por-pontuacao': { path: `${ARCHIVE_BASE}/projecoes`, search: 'vista=pontuacao' },
  '#estatisticas': { path: `${ARCHIVE_BASE}/metodologia` },
  '#metodologia': { path: `${ARCHIVE_BASE}/metodologia` },
  '#forcas-time': { path: `${ARCHIVE_BASE}/metodologia` },
  '#dados': { path: `${ARCHIVE_BASE}/metodologia` },
  '#auditoria': { path: `${ARCHIVE_BASE}/metodologia` },
}
