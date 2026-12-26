import { ArrowDown } from 'lucide-react'
import { currentClubs } from './projectionData'
import { buildLeaderForm, type LeaderMatchResult } from './leaderForm'
import { TeamBadge } from './TeamBadge'
import type { Standing } from './data'
import type { JSX } from 'react'

const RESULT_LABEL: Record<LeaderMatchResult, string> = {
  V: 'vitória',
  E: 'empate',
  D: 'derrota',
}

/**
 * Abertura do painel, exclusiva da rota `/`. Nas outras rotas o espaço vira
 * conteúdo direto: o cabeçalho de cada seção assume o papel de abertura.
 */
export function HeroSection({ leader }: { leader: Standing }): JSX.Element {
  const leaderClub = currentClubs.find((club) => club.club === leader.club) ?? currentClubs[0]!
  const goalDifference = leaderClub.goalsFor - leaderClub.goalsAgainst
  const form = buildLeaderForm(leaderClub.id)
  const sparklineCoords = (() => {
    const byRound = form.byRound
    if (byRound.length === 0) return []
    const maxC = Math.max(...byRound.map((entry) => entry.cumulative), 1)
    return byRound.map((entry, index) => {
      const x = byRound.length === 1 ? 2 : 2 + (index / (byRound.length - 1)) * 96
      const y = 30 - (entry.cumulative / maxC) * 26
      return { x, y }
    })
  })()
  const sparklinePoints = sparklineCoords.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const lastSparklinePoint = sparklineCoords[sparklineCoords.length - 1]
  const finalPoints = form.byRound.length > 0 ? form.byRound[form.byRound.length - 1]!.cumulative : 0

  return (
    <section className="hero" id="inicio" aria-labelledby="hero-title">
      <div className="hero-pattern" aria-hidden="true" />
      <div className="hero-inner">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-line" />CAMPEONATO BRASILEIRO · SÉRIE A</p>
          <h1 id="hero-title">O Brasileirão 2026<br /><em>em números.</em></h1>
          <p className="hero-description">Projeções Monte Carlo, probabilidades de vagas e auditoria de dados — base do modelo desde 2012 e retrospecto H2H desde 2003.</p>
          <a className="hero-link" href="#classificacao">Explorar classificação <ArrowDown aria-hidden="true" size={15} strokeWidth={2.6} /></a>
        </div>
        <aside className="leader-card" aria-label="Líder da classificação">
          <div className="leader-card-top"><span>LÍDER DA TABELA</span>
            <span className="leader-rank">01 <small>/ 20</small></span>
          </div>
          <div className="leader-main">
            <TeamBadge team={leader} />
            <div><p>NA PONTA</p><h2>{leader.club}</h2></div>
          </div>
          <div className="leader-stats">
            <div><strong>{leader.points}</strong><span>Pontos</span></div>
            <div><strong>{leader.played}</strong><span>Jogos</span></div>
            <div><strong>{leaderClub.wins}</strong><span>Vitórias</span></div>
            <div><strong>{goalDifference > 0 ? `+${goalDifference}` : goalDifference}</strong><span>Saldo</span></div>
            <span className="leader-stat-caption sr-only">Classificação derivada do pacote</span>
          </div>
          <div className="leader-form">
            <span className="leader-form-label">ÚLTIMOS 5</span>
            {form.recent.length > 0 ? (
              <ul className="leader-form-chips" aria-label={`Últimos ${form.recent.length} jogos do líder`}>
                {form.recent.map((match) => (
                  <li
                    key={`${match.round}-${match.opponentId}`}
                    className={`leader-form-chip leader-form-chip--${match.result.toLowerCase()}`}
                    aria-label={`Rodada ${match.round}: ${RESULT_LABEL[match.result]}, ${match.points} ${match.points === 1 ? 'ponto' : 'pontos'}`}
                  >
                    <span aria-hidden="true">{match.result}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="leader-form-empty">Sem jogos no corte</span>
            )}
            {form.byRound.length > 0 && (
              <svg
                className="leader-sparkline"
                viewBox="0 0 100 32"
                preserveAspectRatio="none"
                role="img"
                aria-label={`Pontos acumulados do líder por rodada: ${finalPoints} pontos ao fim de ${form.byRound.length} rodadas`}
              >
                <polyline points={sparklinePoints} fill="none" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
                {lastSparklinePoint && (
                  <circle cx={lastSparklinePoint.x} cy={lastSparklinePoint.y} r="2" fill="currentColor" />
                )}
              </svg>
            )}
          </div>
        </aside>
      </div>
      <div className="hero-foot"><span>20 CLUBES · UM CAMPEÃO</span><span>BRASIL <span aria-hidden="true">✳</span> 2026</span></div>
    </section>
  )
}
