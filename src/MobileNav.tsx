import { NavLink } from 'react-router-dom'
import type { JSX } from 'react'
import { APP_ROUTES } from './navigation'

/**
 * Barra de navegação inferior fixa (mobile): os mesmos destinos do header com
 * rótulos curtos e ícones. Some ≥768px, quando a nav do header assume.
 */
export function MobileNav(): JSX.Element {
  return (
    <nav className="mobile-nav" aria-label="Navegação inferior">
      {APP_ROUTES.map((route) => (
        <NavLink
          key={route.id}
          to={route.path}
          end={route.path === '/'}
          className={({ isActive }) => (isActive ? 'mobile-nav-link is-active' : 'mobile-nav-link')}
        >
          <route.icon aria-hidden="true" size={20} strokeWidth={2} />
          <span className="mobile-nav-label">{route.shortLabel}</span>
        </NavLink>
      ))}
    </nav>
  )
}
