import { useState, type JSX } from 'react'
import { espnLogoUrlByClub } from './projectionData'
import type { Standing } from './data'

/**
 * Escudo do clube (CDN ESPN) com fallback silencioso para as iniciais —
 * compartilhado pela hero, pela tabela da visão geral e pelos cartões de clube.
 */
export function TeamBadge({ team }: { team: Standing }): JSX.Element {
  const logo = espnLogoUrlByClub(team.club)
  const [failed, setFailed] = useState(false)
  if (logo && !failed) {
    return (
      <img
        className="team-badge team-badge--logo"
        src={logo}
        alt=""
        aria-hidden="true"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    )
  }
  return <span className="team-badge" aria-hidden="true">{team.initials}</span>
}
