import type { JSX } from 'react'
import { Link } from 'react-router-dom'
import { currentClubs } from './projectionData'
import { Projection2027Standings } from './Projection2027Standings'
import { useProjection2027 } from './Projection2027Context'
import { resolveLibertadoresZones } from './projectionConfig'
import { TeamBadge } from './TeamBadge'
import { InfoIcon } from './icons'
import { SIMULATION_COUNT } from './projectionConfig'

/**
 * Aba Tabelas & Análises 2027. Pré-temporada: não há classificação real — o
 * estado "sem jogos ainda" é explícito e a tabela exibida é a projeção 2027
 * (mesmo resultado de Projeções/Cenários). A classificação final 2026 entra
 * como base histórica consultável, não como tabela corrente.
 */
export function Tabelas2027(): JSX.Element {
  const { result, scenario } = useProjection2027()
  const zones = result?.libertadoresZones ?? resolveLibertadoresZones(scenario)
  const base2026 = [...currentClubs].sort((left, right) => left.position - right.position)

  return (
    <>
      <section className="panel tabelas-panel" aria-labelledby="tabelas-2027-title">
        <div className="section-heading">
          <div><p className="eyebrow eyebrow-dark">TABELAS · SÉRIE A 2027</p><h2 id="tabelas-2027-title">Tabelas &amp; Análises</h2></div>
          <span className="section-index">01 <span>/ TABELAS</span></span>
        </div>
        <p className="tabelas-lead">
          A Série A 2027 ainda não começou: zero jogos disputados, nenhuma classificação real, nenhuma rodada
          concluída. Esta aba mostra o que já é calculável — a <strong>tabela projetada</strong> da pré-temporada — e a
          classificação final de 2026 que serve de base ao modelo.
        </p>
        <div className="empty-state-card tabelas-empty" role="status">
          <p className="empty-state-title">Sem jogos em 2027 ainda</p>
          <p className="empty-state-description">
            Não há resultados de 2027 para derivar classificação, últimos jogos, mando de campo, turno/returno ou
            sequências. O calendário completo está em Jogos &amp; Calendário e as probabilidades por clube em
            Projeções &amp; Cenários.
          </p>
        </div>

        <div className="projection-block">
          <div className="projection-block-heading">
            <div>
              <p className="eyebrow eyebrow-dark">PRÉ-TEMPORADA · PROJEÇÃO</p>
              <h3 id="tabela-projetada-2027">Tabela projetada 2027</h3>
            </div>
            <span>Cenário G-{zones.libertadoresTo} · {result ? `${result.simulations.toLocaleString('pt-BR')} simulações` : 'projeção'}</span>
          </div>
          <p className="projection-table-note">
            Ordem dos 20 clubes por pontos esperados nas {SIMULATION_COUNT.toLocaleString('pt-BR')} temporadas simuladas
            sobre as 380 partidas da tabela básica CBF 2027, com o λ congelado no modelo ao fim de 2026 (treino
            2012–2025 + 2026 final).<strong> É projeção, não classificação oficial</strong> — nenhum placar de 2027 foi
            atribuído.
          </p>
          <Projection2027Standings caption="Tabela projetada 2027 por pontos esperados" />
          <p className="projection-table-note">
            Ajuste o cenário de vagas (G-5…G-9) em <Link className="text-link" to="/projecoes">Projeções &amp; Cenários</Link>;
            a tabela acompanha o cenário ativo.
          </p>
        </div>
      </section>

      <section className="panel tabelas-panel" aria-labelledby="base-2026-title">
        <div className="section-heading">
          <div><p className="eyebrow eyebrow-dark">BASE DO MODELO · TEMPORADA ENCERRADA</p><h2 id="base-2026-title">Classificação final 2026</h2></div>
          <span className="section-index">02 <span>/ BASE 2026</span></span>
        </div>
        <p className="tabelas-lead">
          A temporada 2026 terminou e é a base direta do modelo 2027 (junto ao histórico 2012–2025). Os números abaixo
          são da temporada encerrada — histórico consultável, não a tabela corrente.
        </p>
        <div
          className="table-scroll"
          role="region"
          aria-label="Classificação final 2026 (base do modelo); role para rolagem horizontal em telas pequenas"
          tabIndex={0}
        >
          <table className="base-2026-table">
            <caption className="sr-only">Classificação final da Série A 2026 — base de treino do modelo 2027</caption>
            <thead>
              <tr>
                <th scope="col">Pos</th>
                <th scope="col">Clube</th>
                <th scope="col" className="numeric">Pts</th>
                <th scope="col" className="numeric">J</th>
                <th scope="col" className="numeric">V</th>
                <th scope="col" className="numeric">E</th>
                <th scope="col" className="numeric">D</th>
                <th scope="col" className="numeric">GP</th>
                <th scope="col" className="numeric">GC</th>
                <th scope="col" className="numeric">SG</th>
              </tr>
            </thead>
            <tbody>
              {base2026.map((club) => (
                <tr key={club.id}>
                  <td className="position-cell"><span>{String(club.position).padStart(2, '0')}</span></td>
                  <th scope="row" className="club-cell">
                    <TeamBadge team={club} />
                    <span className="club-cell-name">{club.club}</span>
                  </th>
                  <td className="numeric points-cell">{club.points}</td>
                  <td className="numeric">{club.played}</td>
                  <td className="numeric">{club.wins}</td>
                  <td className="numeric">{club.draws}</td>
                  <td className="numeric">{club.losses}</td>
                  <td className="numeric">{club.goalsFor}</td>
                  <td className="numeric">{club.goalsAgainst}</td>
                  <td className="numeric">{club.goalsFor - club.goalsAgainst > 0 ? `+${club.goalsFor - club.goalsAgainst}` : club.goalsFor - club.goalsAgainst}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details className="clean-disclosure">
          <summary><InfoIcon className="inline-icon" /> De onde vem a base 2026</summary>
          <p className="table-note">
            Classificação final derivada dos 380 resultados da Série A 2026 no pacote estático (Football-Data +
            ESPN, corte analítico declarado); {base2026.length} clubes. A auditoria completa da temporada 2026 está
            no <Link className="text-link" to="/2026/metodologia">arquivo 2026 → Metodologia &amp; Auditoria</Link>.
          </p>
        </details>
      </section>
    </>
  )
}
