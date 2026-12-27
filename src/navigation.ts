import type { LucideIcon } from 'lucide-react'
import { CalendarDays, ChartLine, LayoutDashboard, ListOrdered, ShieldCheck, Users } from 'lucide-react'

/**
 * Rotas do react-router e seus metadados de navegação. Header (desktop) e
 * barra inferior (mobile) consumem a mesma lista — os destinos nunca divergem.
 */

export type RouteId = 'visao-geral' | 'classificacoes' | 'jogos' | 'elencos' | 'projecoes' | 'metodologia'

export interface AppRoute {
  id: RouteId
  /** Caminho do router; `/` é a Visão Geral (rota `end` do NavLink). */
  path: string
  /** Rótulo completo da navegação desktop e dos testes. */
  label: string
  /** Rótulo curto da barra inferior no mobile. */
  shortLabel: string
  icon: LucideIcon
}

export const APP_ROUTES: readonly AppRoute[] = [
  { id: 'visao-geral', path: '/', label: 'Visão Geral', shortLabel: 'Início', icon: LayoutDashboard },
  { id: 'classificacoes', path: '/classificacoes', label: 'Classificações & Análises', shortLabel: 'Tabelas', icon: ListOrdered },
  { id: 'jogos', path: '/jogos', label: 'Jogos & Confrontos', shortLabel: 'Jogos', icon: CalendarDays },
  { id: 'elencos', path: '/elencos', label: 'Elencos & Comparador', shortLabel: 'Elencos', icon: Users },
  { id: 'projecoes', path: '/projecoes', label: 'Projeções & Simulador', shortLabel: 'Projeções', icon: ChartLine },
  { id: 'metodologia', path: '/metodologia', label: 'Metodologia & Auditoria', shortLabel: 'Método', icon: ShieldCheck },
]

/** Deriva a rota ativa do pathname, tolerando barra final. */
export function routeFromPathname(pathname: string): RouteId {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  const route = APP_ROUTES.find((candidate) => candidate.path !== '/' && candidate.path === normalized)
  return route?.id ?? 'visao-geral'
}
