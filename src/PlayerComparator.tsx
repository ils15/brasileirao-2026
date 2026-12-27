import { useMemo, type JSX } from 'react'
import { EmptyState } from './EmptyState'
import { HeatPitch, ShotsPitch } from './PitchMap'
import {
  POSITION_GROUP_SHORT,
  buildComparison,
  comparisonSummary,
  decodePlayerMap,
  formatMetric,
  getPlayerById,
  listClubs,
  mapOfPlayer,
  statsOfPlayer,
  type ComparisonMetric,
} from './squadAnalytics'

/**
 * Comparador mano a mano entre dois jogadores da Série A 2027: barras dos
 * totais e por 90 minutos na temporada escolhida, mais os mapas de calor e de
 * chutes lado a lado.
 */

const clubsSorted = [...listClubs()].sort((left, right) => left.name.localeCompare(right.name, 'pt-BR'))

function PlayerPicker({
  side,
  label,
  value,
  onChange,
}: {
  side: 'a' | 'b'
  label: string
  value: number
  onChange: (playerId: number) => void
}): JSX.Element {
  return (
    <label className={`elencos-controls-picker elencos-controls-picker--${side}`}>
      {label}
      <select value={String(value)} onChange={(event) => onChange(Number(event.currentTarget.value))} aria-label={label}>
        {clubsSorted.map((club) => (
          <optgroup key={club.clubId} label={club.name}>
            {club.players.map((player) => (
              <option key={player.id} value={String(player.id)}>
                {player.shirt !== null ? `#${player.shirt} ` : ''}{player.name} ({POSITION_GROUP_SHORT[player.group]})
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  )
}

function leaderText(leader: ComparisonMetric['leader']): string {
  if (leader === 'a') return 'A'
  if (leader === 'b') return 'B'
  if (leader === 'empate') return 'Empate'
  return '—'
}

function MetricRows({
  title,
  rows,
}: {
  title: string
  rows: ComparisonMetric[]
}): JSX.Element {
  return (
    <tbody>
      <tr className="squad-group-row">
        <th scope="colgroup" colSpan={4}>{title}</th>
      </tr>
      {rows.map((row) => (
        <tr key={row.id} className="cmp-row">
          <th scope="row" className="cmp-metric">
            {row.label}
            {row.hint && <small>{row.hint}</small>}
            {row.higherIsBetter === false && <small>Menos é melhor</small>}
          </th>
          <td className={`cmp-cell cmp-cell--a${row.leader === 'a' ? ' is-leader' : ''}`}>
            <span className="cmp-value">{formatMetric(row.a, row.format)}</span>
            <span className="cmp-bar" aria-hidden="true"><i style={{ width: `${Math.round(row.aShare * 100)}%` }} /></span>
            {row.leader === 'a' && <span className="cmp-tag">lidera</span>}
          </td>
          <td className={`cmp-cell cmp-cell--b${row.leader === 'b' ? ' is-leader' : ''}`}>
            <span className="cmp-value">{formatMetric(row.b, row.format)}</span>
            <span className="cmp-bar" aria-hidden="true"><i style={{ width: `${Math.round(row.bShare * 100)}%` }} /></span>
            {row.leader === 'b' && <span className="cmp-tag">lidera</span>}
          </td>
          <td className="cmp-leader">{leaderText(row.leader)}</td>
        </tr>
      ))}
    </tbody>
  )
}

export function PlayerComparator({
  season,
  playerAId,
  playerBId,
  onPick,
}: {
  season: string
  playerAId: number
  playerBId: number
  onPick: (side: 'a' | 'b', playerId: number) => void
}): JSX.Element {
  const refA = getPlayerById(playerAId)
  const refB = getPlayerById(playerBId)
  const statsA = statsOfPlayer(playerAId, season)
  const statsB = statsOfPlayer(playerBId, season)
  const rows = useMemo(() => buildComparison(playerAId, playerBId, season), [playerAId, playerBId, season])
  const summary = useMemo(() => comparisonSummary(rows), [rows])
  const mapA = useMemo(() => decodePlayerMap(mapOfPlayer(playerAId, season)), [playerAId, season])
  const mapB = useMemo(() => decodePlayerMap(mapOfPlayer(playerBId, season)), [playerBId, season])

  if (!refA || !refB) {
    return <EmptyState title="Jogador não encontrado" description="Escolha dois jogadores dos elencos de 2027 para comparar." />
  }
  const nameA = refA.player.name
  const nameB = refB.player.name
  const totalRows = rows.filter((row) => row.group === 'total')
  const per90Rows = rows.filter((row) => row.group === 'per90')

  return (
    <div className="comparator">
      <div className="elencos-controls elencos-controls--compare">
        <PlayerPicker side="a" label="Jogador A" value={playerAId} onChange={(id) => onPick('a', id)} />
        <PlayerPicker side="b" label="Jogador B" value={playerBId} onChange={(id) => onPick('b', id)} />
      </div>

      <div className="cmp-heads" aria-hidden="true">
        <div className="cmp-head cmp-head--a">
          <strong>{nameA}</strong>
          <span>{refA.club.name} · {statsA ? `Série ${statsA.league} ${season}` : `sem estatística em ${season}`}</span>
        </div>
        <div className="cmp-head cmp-head--b">
          <strong>{nameB}</strong>
          <span>{refB.club.name} · {statsB ? `Série ${statsB.league} ${season}` : `sem estatística em ${season}`}</span>
        </div>
      </div>

      <p className="comparison-summary" role="status">
        {summary.decided > 0
          ? `${nameA} lidera ${summary.a} de ${summary.decided} métricas com vantagem; ${nameB} lidera ${summary.b}; ${summary.ties === 0 ? 'sem empates' : summary.ties === 1 ? '1 empate' : `${summary.ties} empates`}. Minutos por jogo é neutro e não entra na contagem.`
          : `Sem estatísticas de ${season} para os dois jogadores: as barras ficam vazias e os mapas aparecem quando houver registro.`}
        {!statsA && statsB && ` ${nameA} não tem estatística em ${season}.`}
        {statsA && !statsB && ` ${nameB} não tem estatística em ${season}.`}
      </p>

      <p className="cmp-scroll-hint">Role a tabela para o lado para ver o jogador B e a coluna Vantagem.</p>
      <div className="table-scroll" role="region" aria-label={`Comparador mano a mano entre ${nameA} e ${nameB}; role para rolagem horizontal em telas pequenas`} tabIndex={0}>
        <table className="cmp-table">
          <caption className="sr-only">
            Comparador mano a mano entre {nameA} e {nameB} na temporada {season} — totais e por 90 minutos
          </caption>
          <thead>
            <tr>
              <th scope="col">Métrica</th>
              <th scope="col">A · {nameA}</th>
              <th scope="col">B · {nameB}</th>
              <th scope="col">Vantagem</th>
            </tr>
          </thead>
          <MetricRows title={`Totais · temporada ${season}`} rows={totalRows} />
          <MetricRows title="Por 90 minutos" rows={per90Rows} />
        </table>
      </div>

      <div className="cmp-maps">
        <div className="cmp-map-column">
          <h3>{nameA}</h3>
          {mapA ? (
            <>
              <HeatPitch playerName={nameA} map={mapA} />
              <ShotsPitch playerName={nameA} shots={mapA.shots} caption={`Mapa de chutes · ${mapA.competition} ${season}`} />
            </>
          ) : (
            <p className="table-note" role="note">Sem mapas de {season} para {nameA}.</p>
          )}
        </div>
        <div className="cmp-map-column">
          <h3>{nameB}</h3>
          {mapB ? (
            <>
              <HeatPitch playerName={nameB} map={mapB} />
              <ShotsPitch playerName={nameB} shots={mapB.shots} caption={`Mapa de chutes · ${mapB.competition} ${season}`} />
            </>
          ) : (
            <p className="table-note" role="note">Sem mapas de {season} para {nameB}.</p>
          )}
        </div>
      </div>
    </div>
  )
}
