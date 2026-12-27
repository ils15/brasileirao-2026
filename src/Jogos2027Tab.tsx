import type { JSX } from 'react'
import { Link } from 'react-router-dom'
import Calendar2027 from './Calendar2027'
import { history2027 } from './seasons'

/**
 * Aba Jogos & Calendário 2027: envolve o calendário da tabela básica CBF com
 * o mesmo cabeçalho de seção das abas 2026.
 */
export function Jogos2027Tab(): JSX.Element {
  const total2026 = history2027.find((season) => season.year === 2026)?.matches.length ?? 0
  return (
    <section className="panel jogos2027-panel" aria-labelledby="jogos-2027-title">
      <div className="section-heading">
        <div><p className="eyebrow eyebrow-dark">JOGOS · SÉRIE A 2027</p><h2 id="jogos-2027-title">Jogos &amp; Calendário</h2></div>
        <span className="section-index">02 <span>/ CALENDÁRIO</span></span>
      </div>
      <p className="jogos2027-lead">
        As 380 partidas da tabela básica da CBF para a Série A 2027, com filtro por rodada e por clube. As datas são
        janelas provisórias (horários e locais pendentes) e nenhum resultado de 2027 foi atribuído. A temporada 2026
        encerrada está no <Link className="text-link" to="/2026/jogos">arquivo 2026 ({total2026} jogos)</Link>.
      </p>
      <Calendar2027 />
    </section>
  )
}
