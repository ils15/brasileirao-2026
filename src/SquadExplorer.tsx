import type { JSX } from 'react'
import {
  formatMetric,
  getClubById,
  groupSquadByPosition,
  listClubs,
  statsOfPlayer,
} from './squadAnalytics'

/**
 * Explorador de elencos: escolhe o clube (20 da Série A 2027) e lista o elenco
 * atual agrupado por posição, com os números da temporada selecionada.
 */

const clubsSorted = [...listClubs()].sort((left, right) => left.name.localeCompare(right.name, 'pt-BR'))

export function SquadExplorer({
  clubId,
  season,
  selectedPlayerId,
  onClubChange,
  onPlayerSelect,
}: {
  clubId: string
  season: string
  selectedPlayerId: number | null
  onClubChange: (clubId: string) => void
  onPlayerSelect: (playerId: number) => void
}): JSX.Element {
  const club = getClubById(clubId)
  if (!club) {
    return <p className="table-note" role="note">Clube não encontrado no pacote de elencos.</p>
  }
  const groups = groupSquadByPosition(club)
  const withStats = club.players.filter((player) => statsOfPlayer(player.id, season) !== null).length

  return (
    <div className="squad-explorer">
      <div className="elencos-controls">
        <label>
          Clube
          <select value={clubId} onChange={(event) => onClubChange(event.currentTarget.value)} aria-label="Clube do elenco">
            {clubsSorted.map((entry) => (
              <option key={entry.clubId} value={entry.clubId}>{entry.name}</option>
            ))}
          </select>
        </label>
        <p className="elencos-count" aria-live="polite">
          {club.players.length} jogadores no elenco atual · {withStats} com estatísticas em {season}
        </p>
      </div>

      <div className="table-scroll" role="region" aria-label={`Elenco do ${club.name}; role para rolagem horizontal em telas pequenas`} tabIndex={0}>
        <table className="squad-table">
          <caption className="sr-only">
            Elenco atual do {club.name} para a Série A 2027, agrupado por posição, com estatísticas de {season}
          </caption>
          <thead>
            <tr>
              <th scope="col" className="numeric">Camisa</th>
              <th scope="col">Jogador</th>
              <th scope="col">Posição</th>
              <th scope="col" className="numeric">Idade</th>
              <th scope="col" className="numeric">J</th>
              <th scope="col" className="numeric">Min</th>
              <th scope="col" className="numeric">G</th>
              <th scope="col" className="numeric">A</th>
              <th scope="col" className="numeric">CA</th>
              <th scope="col" className="numeric">CV</th>
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody key={group.group}>
              <tr className="squad-group-row">
                <th scope="colgroup" colSpan={10}>{group.label} ({group.players.length})</th>
              </tr>
              {group.players.map((player) => {
                const stats = statsOfPlayer(player.id, season)
                const selected = selectedPlayerId === player.id
                return (
                  <tr key={player.id} className={selected ? 'squad-row is-selected' : 'squad-row'}>
                    <td className="numeric">{player.shirt !== null ? player.shirt : '—'}</td>
                    <th scope="row" className="squad-player-cell">
                      <button
                        type="button"
                        className="squad-player-button"
                        aria-pressed={selected}
                        onClick={() => onPlayerSelect(player.id)}
                      >
                        {player.name}
                      </button>
                    </th>
                    <td>{player.positionCodes ?? '—'}</td>
                    <td className="numeric">{player.age !== null ? player.age : '—'}</td>
                    <td className="numeric">{stats ? formatMetric(stats.matches, 'int') : '—'}</td>
                    <td className="numeric">{stats ? formatMetric(stats.minutes, 'int') : '—'}</td>
                    <td className="numeric">{stats ? formatMetric(stats.goals, 'int') : '—'}</td>
                    <td className="numeric">{stats ? formatMetric(stats.assists, 'int') : '—'}</td>
                    <td className="numeric">{stats ? formatMetric(stats.yellow, 'int') : '—'}</td>
                    <td className="numeric">{stats ? formatMetric(stats.red, 'int') : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          ))}
        </table>
      </div>
      <p className="table-note">
        Elenco atual do FotMob na data de coleta; números de {season} somam Série A ou Série B (a liga que o jogador disputou).
        “—” significa que o jogador não entrou em campo nas duas ligas na temporada.
      </p>
    </div>
  )
}
