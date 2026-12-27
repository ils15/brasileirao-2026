import { useMemo, useState, type JSX } from 'react'
import { Crest } from './Crest'
import { HeatPitch, ShotsPitch } from './PitchMap'
import { EmptyState } from './EmptyState'
import {
  POSITION_GROUP_LABELS,
  POSITION_GROUP_SHORT,
  decodePlayerMap,
  filterShots,
  formatMetric,
  getPlayerById,
  mapOfPlayer,
  nationalityLabel,
  per90,
  statsOfPlayer,
} from './squadAnalytics'

/**
 * Ficha do jogador: identidade, estatísticas da temporada e mapas de calor e
 * chutes. Quando o jogador não tem registro na temporada (ou mapa), o estado
 * é explicado em texto — nunca um card vazio.
 */

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' })
const integerFormat = new Intl.NumberFormat('pt-BR')

function birthDateLabel(iso: string | null): string | null {
  if (!iso) return null
  const date = new Date(`${iso}T12:00:00Z`)
  return Number.isNaN(date.getTime()) ? null : dateFormat.format(date)
}

type ShotFilter = 'all' | 'inside' | 'outside'

const SHOT_FILTERS: { id: ShotFilter; label: string }[] = [
  { id: 'all', label: 'Todos os chutes' },
  { id: 'inside', label: 'Dentro da área' },
  { id: 'outside', label: 'Fora da área' },
]

const LEAGUE_LABELS = { A: 'Série A', B: 'Série B' } as const

export function PlayerCard({
  playerId,
  season,
  onCompare,
}: {
  playerId: number
  season: string
  onCompare: (playerId: number) => void
}): JSX.Element {
  const [shotFilter, setShotFilter] = useState<ShotFilter>('all')
  const ref = getPlayerById(playerId)
  const stats = useMemo(() => statsOfPlayer(playerId, season), [playerId, season])
  const decodedMap = useMemo(() => decodePlayerMap(mapOfPlayer(playerId, season)), [playerId, season])
  const visibleShots = useMemo(() => (decodedMap ? filterShots(decodedMap.shots, shotFilter) : []), [decodedMap, shotFilter])

  if (!ref) {
    return <EmptyState title="Jogador não encontrado" description="O identificador não pertence a nenhum elenco de 2027 no pacote." />
  }
  const { player, club } = ref
  const nationality = nationalityLabel(player.nationality)
  const birthDate = birthDateLabel(player.birthDate)
  const positionText = player.positionCodes ? player.positionCodes.split(',').join(', ') : POSITION_GROUP_LABELS[player.group]
  const filterLabel = SHOT_FILTERS.find((entry) => entry.id === shotFilter)?.label ?? 'Todos os chutes'

  return (
    <section className="player-card panel" aria-labelledby="ficha-titulo">
      <div className="player-card-head">
        <div className="player-card-identity">
          <Crest clubId={club.clubId} size="large" />
          <div>
            <p className="eyebrow eyebrow-dark">FICHA DO JOGADOR · TEMPORADA {season}</p>
            <h3 id="ficha-titulo">
              {player.name}
              {player.shirt !== null && <span className="player-shirt">#{player.shirt}</span>}
            </h3>
            <p className="player-subtitle">
              {club.name} · {POSITION_GROUP_SHORT[player.group]} · {positionText}
            </p>
          </div>
        </div>
        <button type="button" className="compare-open" onClick={() => onCompare(playerId)}>
          Comparar com outro jogador
        </button>
      </div>

      <dl className="player-facts">
        <div><dt>Idade</dt><dd>{player.age !== null ? `${player.age} anos` : '—'}</dd></div>
        <div><dt>Nacionalidade</dt><dd>{nationality ?? '—'}</dd></div>
        <div><dt>Altura</dt><dd>{player.heightCm !== null ? `${player.heightCm} cm` : '—'}</dd></div>
        <div><dt>Nascimento</dt><dd>{birthDate ?? '—'}</dd></div>
        <div><dt>Camisa</dt><dd>{player.shirt !== null ? `#${player.shirt}` : '—'}</dd></div>
        <div><dt>Grupo</dt><dd>{POSITION_GROUP_LABELS[player.group]}</dd></div>
      </dl>

      <div className="player-stats-block">
        <h4>Estatísticas {stats ? `· ${LEAGUE_LABELS[stats.league]} ${season}` : `· ${season}`}</h4>
        {stats ? (
          <>
            <dl className="player-stats-grid">
              <div><dt>Jogos</dt><dd>{formatMetric(stats.matches, 'int')}</dd></div>
              <div><dt>Minutos</dt><dd>{integerFormat.format(stats.minutes)}</dd></div>
              <div><dt>Gols</dt><dd>{formatMetric(stats.goals, 'int')}</dd></div>
              <div><dt>Assistências</dt><dd>{formatMetric(stats.assists, 'int')}</dd></div>
              <div><dt>xG</dt><dd>{formatMetric(stats.xG, 'dec1')}</dd></div>
              <div><dt>xA</dt><dd>{formatMetric(stats.xA, 'dec1')}</dd></div>
              <div><dt>Amarelos</dt><dd>{formatMetric(stats.yellow, 'int')}</dd></div>
              <div><dt>Vermelhos</dt><dd>{formatMetric(stats.red, 'int')}</dd></div>
            </dl>
            <dl className="player-stats-grid player-stats-grid--per90">
              <div><dt>Gols/90</dt><dd>{formatMetric(per90(stats.goals, stats.minutes), 'dec2')}</dd></div>
              <div><dt>Assistências/90</dt><dd>{formatMetric(per90(stats.assists, stats.minutes), 'dec2')}</dd></div>
              <div><dt>xG/90</dt><dd>{formatMetric(per90(stats.xG, stats.minutes), 'dec2')}</dd></div>
              <div><dt>xA/90</dt><dd>{formatMetric(per90(stats.xA, stats.minutes), 'dec2')}</dd></div>
            </dl>
            <p className="table-note">
              Fonte FotMob ({LEAGUE_LABELS[stats.league]} {season}). Clube na temporada: {stats.teamName}
              {stats.clubId && stats.clubId !== club.clubId && ' (hoje em outro clube da Série A 2027)'}.
            </p>
          </>
        ) : (
          <p className="table-note" role="note">
            Sem estatísticas de Série A ou Série B em {season} para este jogador — ele não entrou em campo nas duas ligas na temporada.
          </p>
        )}
      </div>

      <div className="player-maps-block">
        <h4>Mapas {decodedMap ? `· ${decodedMap.competition} ${season}` : `· ${season}`}</h4>
        {decodedMap ? (
          <>
            <div className="pitch-grid">
              <HeatPitch playerName={player.name} map={decodedMap} />
              <div className="pitch-figure-wrap">
                <div className="shot-filter" role="group" aria-label="Filtrar chutes por distância">
                  {SHOT_FILTERS.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      className={shotFilter === entry.id ? 'filter-button is-selected' : 'filter-button'}
                      aria-pressed={shotFilter === entry.id}
                      onClick={() => setShotFilter(entry.id)}
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>
                <ShotsPitch
                  playerName={player.name}
                  shots={visibleShots}
                  caption={`Mapa de chutes · ${filterLabel}`}
                />
              </div>
            </div>
            <details className="clean-disclosure">
              <summary>Como ler os mapas</summary>
              <p>
                O calor mostra onde o jogador registrou ações na temporada (grade 10×6 sobre o campo); quanto mais escuro o
                quadrante, mais ações. Os círculos são finalizações — o tamanho é proporcional ao xG do chute e a cor
                indica o desfecho (gol, no alvo, bloqueado ou para fora). O ataque segue para a direita. Mapas vêm do
                bloco <code>firstSeasonStats</code> da página do jogador no FotMob e cobrem a competição principal dele em {season}.
              </p>
            </details>
          </>
        ) : (
          <p className="table-note" role="note">
            Sem mapa de calor ou de chutes para {season}: a página do jogador no FotMob não traz dados profundos da temporada.
          </p>
        )}
      </div>
    </section>
  )
}
