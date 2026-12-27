import { ArrowDown } from 'lucide-react'
import type { JSX } from 'react'
import { buildCalendarSummary, formatCalendarWindow } from './calendarSummary'
import { clubs2027, fixtures2027 } from './serieA2027'

/**
 * Abertura do painel 2027: mesma linguagem visual da hero 2026, mas o cartão
 * lateral é a pré-temporada (janela inicial, 20 clubes, 380 jogos, 0
 * resultados) — não há líder de tabela sem jogos em 2027.
 */
export function Hero2027(): JSX.Element {
  const summary = buildCalendarSummary(fixtures2027)
  const clubCount = Object.keys(clubs2027).length
  const nextWindow = summary.nextWindow
  const windowLabel = nextWindow ? formatCalendarWindow([nextWindow.start, nextWindow.end]) : 'Data pendente'

  return (
    <section className="hero" id="inicio" aria-labelledby="hero-title">
      <div className="hero-pattern" aria-hidden="true" />
      <div className="hero-inner">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-line" />CAMPEONATO BRASILEIRO · SÉRIE A · 2027</p>
          <h1 id="hero-title">O Brasileirão 2027<br /><em>em números.</em></h1>
          <p className="hero-description">Pré-temporada 2027: calendário da tabela básica CBF, projeções Monte Carlo, elencos, estatísticas e comparação de jogadores — base 2026 e histórico desde 2012.</p>
          <a className="hero-link" href="#tabela-projetada">Explorar a pré-temporada <ArrowDown aria-hidden="true" size={15} strokeWidth={2.6} /></a>
        </div>
        <aside className="leader-card" aria-label="Pré-temporada 2027">
          <div className="leader-card-top"><span>PRÉ-TEMPORADA 2027</span>
            <span className="leader-rank">{String(nextWindow?.round ?? 1).padStart(2, '0')} <small>/ {summary.roundCount}</small></span>
          </div>
          <div className="leader-main">
            <div><p>PRÓXIMA JANELA</p><h2>{nextWindow ? `Rodada ${nextWindow.round}` : 'Data pendente'}</h2></div>
          </div>
          <p className="leader-next-window">{windowLabel}</p>
          <div className="leader-stats">
            <div><strong>{clubCount}</strong><span>Clubes</span></div>
            <div><strong>{summary.totalMatches}</strong><span>Jogos</span></div>
            <div><strong>{summary.roundCount}</strong><span>Rodadas</span></div>
            <div><strong>0</strong><span>Resultados</span></div>
            <span className="leader-stat-caption sr-only">Tabela básica CBF 2027 — datas são janelas provisórias</span>
          </div>
          <div className="leader-form">
            <span className="leader-form-label">SEM JOGOS EM 2027</span>
            <span className="leader-form-empty">Pré-temporada: nenhum resultado atribuído</span>
          </div>
        </aside>
      </div>
      <div className="hero-foot"><span>20 CLUBES · UM CAMPEÃO</span><span>BRASIL <span aria-hidden="true">✳</span> 2027</span></div>
    </section>
  )
}
