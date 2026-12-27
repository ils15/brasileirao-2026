import type { JSX } from 'react'
import {
  HEAT_COLS,
  HEAT_ROWS,
  formatMetric,
  summarizeShots,
  zoneDescription,
  type DecodedPlayerMap,
  type DecodedShot,
} from './squadAnalytics'

/**
 * Campinho SVG (105×68 m) para os mapas do jogador: calor por zonas de
 * atividade e chutes com tamanho por xG. Ataque sempre para a direita.
 * Coordenadas do FotMob: x 0–100 comprimento (gol adversário em x=100),
 * y 0–100 largura (y=0 no topo do desenho).
 */

const WIDTH = 105
const HEIGHT = 68
const CELL_W = 100 / HEAT_COLS
const CELL_H = 100 / HEAT_ROWS

function PitchLines(): JSX.Element {
  return (
    <g aria-hidden="true">
      <rect className="pitch-bg" x={0} y={0} width={WIDTH} height={HEIGHT} />
      <rect className="pitch-line" x={1} y={1} width={WIDTH - 2} height={HEIGHT - 2} />
      <line className="pitch-line" x1={WIDTH / 2} y1={1} x2={WIDTH / 2} y2={HEIGHT - 1} />
      <circle className="pitch-line" cx={WIDTH / 2} cy={HEIGHT / 2} r={9.15} />
      <circle className="pitch-dot" cx={WIDTH / 2} cy={HEIGHT / 2} r={0.7} />
      {/* Grande área e pequena área dos dois lados */}
      <rect className="pitch-line" x={1} y={HEIGHT / 2 - 20.15} width={16.5} height={40.3} />
      <rect className="pitch-line" x={WIDTH - 17.5} y={HEIGHT / 2 - 20.15} width={16.5} height={40.3} />
      <rect className="pitch-line" x={1} y={HEIGHT / 2 - 9.16} width={5.5} height={18.32} />
      <rect className="pitch-line" x={WIDTH - 6.5} y={HEIGHT / 2 - 9.16} width={5.5} height={18.32} />
      <circle className="pitch-dot" cx={12} cy={HEIGHT / 2} r={0.6} />
      <circle className="pitch-dot" cx={WIDTH - 12} cy={HEIGHT / 2} r={0.6} />
      {/* Gol adversário à direita */}
      <rect className="pitch-goal" x={WIDTH - 1} y={HEIGHT / 2 - 3.66} width={2} height={7.32} />
      <rect className="pitch-goal" x={-1} y={HEIGHT / 2 - 3.66} width={2} height={7.32} />
    </g>
  )
}

export function HeatPitch({ playerName, map }: { playerName: string; map: DecodedPlayerMap | null }): JSX.Element {
  if (!map || map.heatPoints === 0 || map.maxCell === 0) {
    return (
      <figure className="pitch-figure">
        <figcaption className="pitch-caption">Mapa de calor · zonas de atividade · ataque →</figcaption>
        <p className="pitch-empty" role="note">Sem pontos de mapa de calor registrados para {playerName} nesta temporada.</p>
      </figure>
    )
  }
  const dominantText = zoneDescription(map.dominant)
  const ariaLabel = `Mapa de calor de ${playerName}: ${map.heatPoints} pontos registrados (${map.competition}); maior concentração em ${dominantText ?? 'zona não identificada'}.`
  return (
    <figure className="pitch-figure">
      <figcaption className="pitch-caption">Mapa de calor · zonas de atividade · ataque →</figcaption>
      <div className="pitch-frame">
        <svg className="pitch-svg" viewBox={`-2 -2 ${WIDTH + 4} ${HEIGHT + 4}`} role="img" aria-label={ariaLabel}>
          <PitchLines />
          <g aria-hidden="true">
            {map.cells.map((count, index) => {
              if (count <= 0) return null
              const col = index % HEAT_COLS
              const row = Math.floor(index / HEAT_COLS)
              const intensity = count / map.maxCell
              return (
                <rect
                  key={index}
                  className="heat-cell"
                  x={col * CELL_W}
                  y={row * CELL_H}
                  width={CELL_W}
                  height={CELL_H}
                  style={{ fillOpacity: 0.18 + 0.74 * intensity }}
                />
              )
            })}
          </g>
        </svg>
      </div>
      <div className="map-legend" aria-hidden="true">
        <span className="map-legend-title">Intensidade</span>
        <span className="map-legend-item"><i className="heat-swatch heat-swatch--low" />menos</span>
        <span className="map-legend-item"><i className="heat-swatch heat-swatch--mid" />média</span>
        <span className="map-legend-item"><i className="heat-swatch heat-swatch--high" />mais</span>
      </div>
      <p className="pitch-note">
        {map.heatPoints.toLocaleString('pt-BR')} pontos · maior concentração em {dominantText ?? 'zona central'}. Ataque para a direita.
      </p>
    </figure>
  )
}

export function ShotsPitch({ playerName, shots, caption }: { playerName: string; shots: readonly DecodedShot[]; caption?: string }): JSX.Element {
  const summary = summarizeShots(shots)
  const label = caption ?? 'Mapa de chutes · ataque →'
  if (shots.length === 0) {
    return (
      <figure className="pitch-figure">
        <figcaption className="pitch-caption">{label}</figcaption>
        <p className="pitch-empty" role="note">Nenhum chute registrado para {playerName} neste recorte.</p>
      </figure>
    )
  }
  const ariaLabel = `${label} de ${playerName}: ${summary.total} finalizações, ${summary.goals} gols, ${summary.onTarget} no alvo, ${summary.blocked} bloqueadas, ${summary.outsideBox} de fora da área, ${summary.headers} de cabeça, xG somado ${formatMetric(summary.xG, 'dec1')}.`
  return (
    <figure className="pitch-figure">
      <figcaption className="pitch-caption">{label}</figcaption>
      <div className="pitch-frame">
        <svg className="pitch-svg" viewBox={`-6 -6 ${WIDTH + 12} ${HEIGHT + 12}`} role="img" aria-label={ariaLabel}>
          <PitchLines />
          <g aria-hidden="true">
            {shots.map((shot, index) => (
              <circle
                key={index}
                className={`shot-dot shot-dot--${shot.outcome}`}
                cx={shot.x * (WIDTH / 100)}
                cy={shot.y * (HEIGHT / 100)}
                r={0.9 + Math.min(shot.xG, 1) * 4.6}
              />
            ))}
          </g>
        </svg>
      </div>
      <ul className="map-legend" aria-label={`Legenda de ${label.toLowerCase()}`}>
        <li className="map-legend-item"><i className="shot-swatch shot-swatch--goal" />Gols {summary.goals}</li>
        <li className="map-legend-item"><i className="shot-swatch shot-swatch--saved" />Defesas {summary.saved}</li>
        <li className="map-legend-item"><i className="shot-swatch shot-swatch--blocked" />Bloqueados {summary.blocked}</li>
        <li className="map-legend-item"><i className="shot-swatch shot-swatch--miss" />Para fora {summary.total - summary.onTarget - summary.blocked}</li>
      </ul>
      <p className="pitch-note">
        {summary.total} chutes · {summary.outsideBox} de fora da área · {summary.headers} de cabeça · círculo proporcional ao xG. Ataque para a direita.
      </p>
    </figure>
  )
}
