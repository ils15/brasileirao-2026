import { useMemo, type JSX } from 'react'
import { AsyncStatus, SIMULATIONS_LOADING, SIMULATIONS_UNAVAILABLE } from './AsyncStatus'
import { ClubMark2027 } from './ClubMark2027'
import { ZoneLegend } from './ZoneLegend'
import { getZoneLabel } from './data'
import { useProjection2027 } from './Projection2027Context'
import { sortClubs, zoneSummary } from './Projection2027Section'
import { resolveLibertadoresZones, type LibertadoresZones } from './projectionConfig'
import type { Projection2027Club } from './projection2027Derived'
import { EmptyState } from './EmptyState'
import { clubInitials } from './clubs2027View'

/**
 * Tabela de "classificação" da pré-temporada 2027: os 20 clubes ordenados por
 * pontos esperados da projeção, com as mesmas faixas de zona da tabela 2026.
 * Não é classificação real — nenhum jogo de 2027 foi disputado; a ordem é a
 * projeção (base 2026 + histórico 2012–2025).
 */

const percent = new Intl.NumberFormat('pt-BR', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})
const points = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function zoneClass(position: number, zones: LibertadoresZones): string {
  if (position <= zones.libertadoresTo) return 'qualification'
  if (position <= zones.sudamericanaTo) return 'sudamericana'
  if (position >= 17) return 'relegation'
  return 'middle'
}

/** Rótulo acessível da zona na linha (útil para leitor de tela). */
function zoneLabelFor(position: number, zones: LibertadoresZones): string {
  return getZoneLabel(position, zones)
}

function ProbabilityCell({ value, kind }: { value: Projection2027Club['titleInterval']; kind: string }): JSX.Element {
  return (
    <td
      className="numeric"
      title={`IC 95%: ${percent.format(value.lower95)}–${percent.format(value.upper95)}`}
    >
      {percent.format(value.probability)}
      <span className="sr-only">
        {` (${kind}; IC 95% de ${percent.format(value.lower95)} a ${percent.format(value.upper95)})`}
      </span>
    </td>
  )
}

export function Projection2027Standings({ caption = 'Tabela projetada 2027 por pontos esperados' }: { caption?: string }): JSX.Element {
  const { result, status, scenario, retry } = useProjection2027()
  const zones = result?.libertadoresZones ?? resolveLibertadoresZones(scenario)
  const rows = useMemo(() => (result ? sortClubs(result.clubs) : []), [result])
  const { text: zonesText } = zoneSummary(scenario)

  if (result === null) {
    if (status === 'error') {
      return (
        <AsyncStatus
          phase="error"
          message={`${SIMULATIONS_UNAVAILABLE} A tabela projetada não pôde ser calculada; nenhum número foi estimado à mão.`}
          onRetry={retry}
        />
      )
    }
    return <AsyncStatus phase="loading" message={SIMULATIONS_LOADING} />
  }

  if (rows.length === 0) {
    return (
      <EmptyState
        title="Nenhum clube na projeção 2027"
        description="O artefato da projeção não trouxe clubes; use Tentar novamente em Projeções para recalcular no navegador."
      />
    )
  }

  return (
    <>
      <ZoneLegend
        ariaLabel="Legenda de zonas da tabela projetada 2027"
        describedBy="projected-zone-legend-note"
        zones={zones}
      />
      <p className="zone-legend-note" id="projected-zone-legend-note" role="note">
        Cenário G-{zones.libertadoresTo}: {zonesText}. A ordem é a projeção de pontos esperados; cada linha ocupa uma
        única faixa (Libertadores, Sul-Americana, meio de tabela e rebaixamento somam 100%; o título está dentro da
        Libertadores).
      </p>
      <p className="table-scroll-hint">Deslize a tabela para o lado para ver as probabilidades →</p>
      <div
        className="table-scroll"
        role="region"
        aria-label={`${caption}; role para rolagem horizontal em telas pequenas`}
        tabIndex={0}
      >
        <table className="projected-standings-table">
          <caption className="sr-only">
            {caption} — projeção Monte Carlo da Série A 2027, não é classificação real
          </caption>
          <thead>
            <tr>
              <th scope="col">Pos</th>
              <th scope="col">Clube</th>
              <th scope="col" className="numeric">Pts esp.</th>
              <th scope="col" className="numeric">Título</th>
              <th scope="col" className="numeric">Libertadores <span className="sr-only">(1º–{zones.libertadoresTo}º)</span></th>
              <th scope="col" className="numeric">Sul-Americana</th>
              <th scope="col" className="numeric">Rebaixamento</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((club, index) => {
              const position = index + 1
              return (
                <tr className={`standing-row standing-row--${zoneClass(position, zones)}`} key={club.id}>
                  <td className="position-cell"><span>{String(position).padStart(2, '0')}</span></td>
                  <th scope="row" className="club-cell">
                    <ClubMark2027 clubId={club.id} initials={clubInitials(club.club)} />
                    <span className="club-cell-name">{club.club}</span>
                    {club.promoted && (
                      <span className="official-pos-badge" title="Clube sem 2026 na Série A (promovido ou retorno)">
                        Promovido
                      </span>
                    )}
                    <span className="sr-only">Zona: {zoneLabelFor(position, zones)}</span>
                  </th>
                  <td className="numeric points-cell">{points.format(club.expectedPoints)}</td>
                  <ProbabilityCell value={club.titleInterval} kind="Título" />
                  <ProbabilityCell value={club.libertadoresInterval} kind={`Libertadores 1º–${zones.libertadoresTo}º`} />
                  <ProbabilityCell value={club.sudamericanaInterval} kind="Sul-Americana" />
                  <ProbabilityCell value={club.relegationInterval} kind="Rebaixamento" />
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
