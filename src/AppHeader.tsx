import { Link, NavLink } from 'react-router-dom'
import { useEffect, useState, type JSX } from 'react'
import { ARCHIVE_SEASON, routesForSeason, type SeasonId } from './navigation'
import { ShareButton } from './ShareButton'
import { ThemeToggle } from './ThemeToggle'
import type { ThemeMode } from './useThemeMode'

/** Marca do painel, reusada no header e no rodapé. */
export function BrandMark(): JSX.Element {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 40 40" fill="none">
        <path d="M20 2.5 35.2 11v18L20 37.5 4.8 29V11L20 2.5Z" />
        <path d="m20 9 8.7 5v12L20 31l-8.7-5V14L20 9Z" />
        <path d="M12 20h16M20 12v16" />
      </svg>
    </span>
  )
}

/**
 * Header fixo: marca, navegação desktop (as mesmas rotas da barra inferior
 * mobile) e o controle de tema. Em telas pequenas o CSS esconde a nav — a
 * navegação fica na barra inferior (`MobileNav`).
 *
 * A temporada muda rótulos, destinos e o selo: `/` é a temporada corrente
 * (2027) e `/2026` é o arquivo histórico.
 */
export function AppHeader({ themeMode, onThemeChange, season }: { themeMode: ThemeMode; onThemeChange: (mode: ThemeMode) => void; season: SeasonId }): JSX.Element {
  const [isCondensed, setIsCondensed] = useState(false)
  useEffect(() => {
    const onScroll = (): void => setIsCondensed(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  const homePath = season === ARCHIVE_SEASON ? '/2026' : '/'
  const isArchive = season === ARCHIVE_SEASON
  return (
    <header className={isCondensed ? 'site-header is-condensed' : 'site-header'}>
      <Link className="brand" to={homePath} aria-label={`Painel Brasileirão ${season}, início`}>
        <BrandMark />
        <span className="brand-copy"><strong>PAINEL BRASILEIRÃO</strong><small>{isArchive ? `ARQUIVO · ${season}` : `SÉRIE A · ${season}`}</small></span>
      </Link>
      <nav className="header-nav" aria-label="Navegação principal">
        {routesForSeason(season).map((route) => (
          <NavLink
            key={route.id}
            to={route.path}
            end={route.id === 'visao-geral'}
            className={({ isActive }) => (isActive ? 'header-link is-active' : 'header-link')}
          >
            <route.icon aria-hidden="true" size={15} strokeWidth={2.2} />
            <span className="header-link-label">{route.label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="header-actions">
        <span className="season-pill"><span aria-hidden="true" /> {isArchive ? `ARQUIVO ${season}` : `TEMPORADA ${season}`}</span>
        <ShareButton />
        <ThemeToggle value={themeMode} onChange={onThemeChange} />
      </div>
    </header>
  )
}
