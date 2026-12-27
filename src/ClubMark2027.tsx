import { useState, type JSX } from 'react'
import { espnLogoUrl } from './projectionData'

/**
 * Escudo do clube 2027: CDN pública da ESPN com fallback silencioso para as
 * iniciais (os quatro promovidos não têm ID ESPN no pacote 2026).
 */
export function ClubMark2027({ clubId, initials }: { clubId: string; initials: string }): JSX.Element {
  const logo = espnLogoUrl(clubId)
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
  return <span className="team-badge" aria-hidden="true">{initials}</span>
}
