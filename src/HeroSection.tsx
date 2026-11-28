import { ArrowDown } from 'lucide-react'
import { currentClubs } from './projectionData'
import { TeamBadge } from './TeamBadge'
import type { Standing } from './data'
import type { JSX } from 'react'

/**
 * Abertura do painel, exclusiva da rota `/`. Nas outras rotas o espaço vira
 * conteúdo direto: o cabeçalho de cada seção assume o papel de abertura.
 */
export function HeroSection({ leader }: { leader: Standing }): JSX.Element {
  const leaderClub = currentClubs[0]!
  const goalDifference = leaderClub.goalsFor - leaderClub.goalsAgainst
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
          <span className="leader-watermark" aria-hidden="true">26</span>
        </aside>
      </div>
      <div className="hero-foot"><span>20 CLUBES · UM CAMPEÃO</span><span>BRASIL <span aria-hidden="true">✳</span> 2026</span></div>
    </section>
  )
}
