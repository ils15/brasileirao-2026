import type { JSX } from 'react'
import { Link } from 'react-router-dom'
import { formatIsoDateBr } from './clubs2027View'
import { InfoIcon } from './icons'
import { MC_CI_Z, SIMULATION_COUNT, SIMULATION_SEED, XG_BLEND_WEIGHT } from './projectionConfig'
import { projection2027ClubMeta } from './projection2027Meta'
import { computeProjection2027InputHash, projection2027GeneratedAt } from './projection2027InputHash'
import { clubs2027, fixtures2027, meta2027 } from './serieA2027'

const integer = new Intl.NumberFormat('pt-BR')

/**
 * Aba Metodologia & Auditoria 2027: método da pré-temporada (mesmo motor de
 * 2026, λ congelado em 2026), promovidos e prior, e auditoria dos dados de
 * 2027 (tabela básica CBF, projeção publicada, ausência de resultados).
 * A metodologia completa da temporada 2026 encerrada vive no arquivo.
 */
export function Metodologia2027Tab(): JSX.Element {
  const meta = projection2027ClubMeta()
  const promoted = meta.filter((entry) => entry.promoted)
  const clubCount = Object.keys(clubs2027).length
  const roundCount = new Set(fixtures2027.map((fixture) => fixture.round)).size
  const inputHash = computeProjection2027InputHash()
  const generatedAt = projection2027GeneratedAt()

  return (
    <section className="panel metodologia-2027" aria-labelledby="metodologia-2027-title">
      <div className="section-heading">
        <div><p className="eyebrow eyebrow-dark">METODOLOGIA · SÉRIE A 2027</p><h2 id="metodologia-2027-title">Metodologia &amp; Auditoria</h2></div>
        <span className="section-index">05 <span>/ MÉTODO</span></span>
      </div>
      <p className="metodologia-lead">
        Como a pré-temporada 2027 é calculada e o que os dados do pacote 2027 declaram. Nenhum resultado de 2027 foi
        fabricado: as probabilidades são projeção do modelo treinado em 2012–2025 + temporada 2026 encerrada.
      </p>
      <p className="projection-disclaimer">
        <strong>Pré-temporada.</strong> Zero jogos disputados em 2027; as datas vêm da tabela básica da CBF (janelas
        não confirmadas, horários e locais pendentes) e os clubes entram zerados na simulação. Não são odds nem
        recomendação de apostas.
      </p>

      <div className="projection-block" aria-labelledby="metodo-2027-calculo">
        <div className="projection-block-heading">
          <div><p className="eyebrow eyebrow-dark">MÉTODO</p><h3 id="metodo-2027-calculo">Como a pré-temporada 2027 é calculada</h3></div>
          <span>Mesmo motor Monte Carlo de 2026</span>
        </div>
        <p>
          O motor é o mesmo da projeção 2026 (<code>runMonteCarloProjection</code>): {integer.format(SIMULATION_COUNT)} temporadas
          simuladas com semente fixa {SIMULATION_SEED}, histograma de posições 1–20 por clube e derivação das 16
          combinações de vagas (G-5…G-9) do mesmo resultado bruto — trocar de cenário não re-simula. Os {fixtures2027.length}{' '}
          jogos vêm da tabela básica CBF 2027, com os {clubCount} clubes zerados (0 pontos, 0 jogos) e sem H2H inicial.
        </p>
        <p>
          O λ (gols esperados) de cada confronto é o modelo vigente ao fim de 2026: treino em 2012–2025 + temporada
          2026 encerrada, ano de referência 2026 (última temporada concluída), encolhimento k escolhido por
          walk-forward e blend xG de peso {XG_BLEND_WEIGHT.toLocaleString('pt-BR')} aplicado somente quando os dois clubes do
          confronto têm cobertura de xG em 2026.
        </p>
        <p>
          Probabilidades por clube vêm do histograma de posições; os intervalos de confiança de 95% por célula usam
          Wilson (z = {MC_CI_Z.toLocaleString('pt-BR')}). A dispersão de Monte Carlo mede a variação da simulação com este
          modelo — datas provisórias e a ausência de 2027 são incerteza adicional fora do intervalo.
        </p>
      </div>

      <div className="projection-block" aria-labelledby="metodo-2027-promovidos">
        <div className="projection-block-heading">
          <div><p className="eyebrow eyebrow-dark">PROMOVIDOS</p><h3 id="metodo-2027-promovidos">Clubes sem 2026 na Série A</h3></div>
          <span>{promoted.length} clubes entram sem partidas na temporada encerrada</span>
        </div>
        <p className="projection-table-note">
          Promovidos (ou retornos) são derivados de <code>history2027</code> — quem não participou da Série A 2026 —, não
          de lista literal. Com histórico modelável (2012–2025) usam o prior histórico decaído; sem histórico, a média
          da liga, com o mesmo encolhimento.
        </p>
        <div className="table-scroll" role="region" aria-label="Promovidos 2027 e prior do modelo; role para rolagem horizontal em telas pequenas" tabIndex={0}>
          <table className="projection-table promoted-2027-table">
            <thead>
              <tr>
                <th scope="col">Clube</th>
                <th scope="col">Prior</th>
                <th scope="col" className="numeric">Jogos 2012–2025</th>
                <th scope="col" className="numeric">Jogos 2026</th>
              </tr>
            </thead>
            <tbody>
              {promoted.map((entry) => (
                <tr key={entry.id}>
                  <th scope="row">{entry.club}</th>
                  <td>{entry.prior === 'historical' ? 'histórico decaído' : 'média da liga'}</td>
                  <td className="numeric">{entry.historicalMatches}</td>
                  <td className="numeric">{entry.matches2026}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="projection-block" aria-labelledby="metodo-2027-auditoria">
        <div className="projection-block-heading">
          <div><p className="eyebrow eyebrow-dark">AUDITORIA</p><h3 id="metodo-2027-auditoria">Dados do pacote 2027</h3></div>
          <span>Pacote estático e versionado — nada é buscado em runtime</span>
        </div>
        <dl className="audit-facts">
          <div>
            <dt>Calendário 2027</dt>
            <dd>
              Tabela Básica CBF ({meta2027.kind === 'basic' ? 'básica' : meta2027.kind}), emitida em {formatIsoDateBr(meta2027.issued)} e
              coletada em {formatIsoDateBr(meta2027.collected)}: {clubCount} clubes, {fixtures2027.length} jogos em {roundCount}{' '}
              rodadas, pares ordenados casa–fora únicos validados na carga (<code>validateSchedule</code>).{' '}
              <a className="text-link" href={meta2027.url} target="_blank" rel="noreferrer">PDF no site da CBF ↗</a>{' '}
              <code className="audit-hash">sha256 {meta2027.sha256}</code>
            </dd>
          </div>
          <div>
            <dt>Projeção publicada</dt>
            <dd>
              <code>public/projecoes-2027.json</code> (schema 2): {integer.format(SIMULATION_COUNT)} simulações, semente{' '}
              {SIMULATION_SEED}, gerada em {generatedAt.slice(0, 10).split('-').reverse().join('/')}, <code>inputHash</code>{' '}
              <code className="audit-hash">{inputHash}</code>. O app só adota o artefato com hash igual ao do pacote deste
              build; divergência ou falta cai no worker que recalcula a temporada 2027.
            </dd>
          </div>
          <div>
            <dt>Elencos e jogadores</dt>
            <dd>
              Elencos atuais dos {clubCount} clubes e estatísticas de jogadores vêm do FotMob (temporada 2026, Série A +
              Série B) — cobertura, hashes e limitações no cabeçalho de{' '}
              <Link className="text-link" to="/elencos">Jogadores &amp; Comparador</Link>. A temporada 2027 ainda não tem
              estatística publicada.
            </dd>
          </div>
          <div>
            <dt>Resultados 2027</dt>
            <dd>Nenhum. Não há resultado, placar, classificação real nem artilharia de 2027 no pacote.</dd>
          </div>
        </dl>
        <details className="clean-disclosure">
          <summary><InfoIcon className="inline-icon" /> O que ainda não existe em 2027</summary>
          <p className="projection-table-note">
            A tabela detalhada da CBF (datas confirmadas, horários e estádios) ainda não foi publicada; as datas da
            tabela básica são janelas. Sem jogos, não há classificação real, últimos jogos, mando de campo, turno ou
            sequências — a aba Tabelas mostra a projeção e a base 2026 explicitamente rotuladas.
          </p>
        </details>
        <p className="table-note">
          Metodologia e auditoria completas da temporada 2026 encerrada (backtests, xG, cortes e fontes):{' '}
          <Link className="text-link" to="/2026/metodologia">arquivo 2026 → Metodologia &amp; Auditoria</Link>.
        </p>
      </div>
    </section>
  )
}
