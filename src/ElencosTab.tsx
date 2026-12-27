import { useEffect, useRef, type JSX, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { InfoIcon } from './icons'
import { PlayerCard } from './PlayerCard'
import { PlayerComparator } from './PlayerComparator'
import { SquadExplorer } from './SquadExplorer'
import { PLAYER_MAPS_SOURCE } from './playerMaps2027'
import { SQUADS_SOURCE } from './squads2027'
import {
  POSITION_GROUP_ORDER,
  availableSeasons,
  defaultComparisonPair,
  getClubById,
  getPlayerById,
  latestSeason,
  listClubs,
} from './squadAnalytics'

/**
 * Aba Elencos & Comparador — carregada sob demanda (React.lazy). Toda a
 * interação vive na URL (`/elencos?clube=…&jogador=…#`; `?vista=comparador&a=…&b=…`),
 * com temporada selecionável quando o pacote tiver mais de uma (2026 e, depois,
 * 2027). Os dados são estáticos: nenhuma chamada de rede em runtime.
 */

type ViewId = 'elencos' | 'comparador'

const VIEWS: { id: ViewId; label: string }[] = [
  { id: 'elencos', label: 'Elencos e ficha' },
  { id: 'comparador', label: 'Comparador mano a mano' },
]
const VIEW_IDS: ViewId[] = VIEWS.map((view) => view.id)

const collectedDateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' })
const integerFormat = new Intl.NumberFormat('pt-BR')

function collectedDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : collectedDateFormat.format(date)
}

export function ElencosTab(): JSX.Element {
  const [searchParams, setSearchParams] = useSearchParams()
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const seasons = availableSeasons()
  const fallbackSeason = latestSeason()

  const vistaParam = searchParams.get('vista')
  const activeView: ViewId = vistaParam !== null && VIEW_IDS.includes(vistaParam as ViewId) ? (vistaParam as ViewId) : 'elencos'

  const temporadaParam = searchParams.get('temporada')
  const season = temporadaParam !== null && seasons.includes(temporadaParam) ? temporadaParam : fallbackSeason

  const clubes = listClubs()
  const clubeParam = searchParams.get('clube')
  const clubId = clubeParam !== null && getClubById(clubeParam) ? clubeParam : clubes[0]?.clubId ?? ''

  const jogadorParam = Number(searchParams.get('jogador'))
  const jogadorRef = Number.isFinite(jogadorParam) ? getPlayerById(jogadorParam) : undefined
  const selectedPlayerId = jogadorRef && jogadorRef.club.clubId === clubId ? jogadorRef.player.id : null

  const defaults = defaultComparisonPair(season)
  const aParam = Number(searchParams.get('a'))
  const bParam = Number(searchParams.get('b'))
  const playerAId = Number.isFinite(aParam) && getPlayerById(aParam) ? aParam : defaults?.[0] ?? 0
  const playerBId = Number.isFinite(bParam) && getPlayerById(bParam) ? bParam : defaults?.[1] ?? 0

  const updateParams = (mutate: (next: URLSearchParams) => void): void => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      mutate(next)
      return next
    }, { replace: true })
  }

  const setView = (view: ViewId): void => {
    updateParams((next) => {
      if (view === 'elencos') next.delete('vista')
      else next.set('vista', view)
    })
  }

  const openComparatorWith = (playerId: number): void => {
    updateParams((next) => {
      next.set('vista', 'comparador')
      next.set('a', String(playerId))
    })
  }

  const setClub = (nextClubId: string): void => {
    updateParams((next) => {
      if (nextClubId === clubes[0]?.clubId) next.delete('clube')
      else next.set('clube', nextClubId)
      next.delete('jogador')
    })
  }

  const setPlayer = (playerId: number): void => {
    updateParams((next) => {
      next.delete('vista')
      next.set('jogador', String(playerId))
      if (clubId === clubes[0]?.clubId) next.delete('clube')
      else next.set('clube', clubId)
    })
  }

  const setPick = (side: 'a' | 'b', playerId: number): void => {
    updateParams((next) => {
      next.set('vista', 'comparador')
      next.set(side, String(playerId))
    })
  }

  const setSeason = (nextSeason: string): void => {
    updateParams((next) => {
      if (nextSeason === fallbackSeason) next.delete('temporada')
      else next.set('temporada', nextSeason)
    })
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    const lastIndex = VIEWS.length - 1
    const nextIndex = event.key === 'ArrowRight'
      ? (index + 1) % VIEWS.length
      : event.key === 'ArrowLeft'
        ? (index - 1 + VIEWS.length) % VIEWS.length
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? lastIndex
            : -1
    if (nextIndex < 0) return
    event.preventDefault()
    setView(VIEWS[nextIndex]!.id)
    tabRefs.current[nextIndex]?.focus()
  }

  const mapCoverage = PLAYER_MAPS_SOURCE.coverage as Record<string, { players: number; shots: number }>
  const statsCoverage = SQUADS_SOURCE.coverage as Record<string, { playersWithStats: number }>
  const seasonStatsCount = statsCoverage[season]?.playersWithStats ?? 0
  const seasonMapsCount = mapCoverage[season]?.players ?? 0

  // Ao escolher um jogador na lista (que fica abaixo da ficha), sobe até a
  // ficha para o detalhe e os mapas não ficarem fora da tela.
  const previousPlayer = useRef<number | null>(selectedPlayerId)
  useEffect(() => {
    if (selectedPlayerId === previousPlayer.current) return
    previousPlayer.current = selectedPlayerId
    if (selectedPlayerId === null || activeView !== 'elencos') return
    const target = document.getElementById('ficha-jogador')
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [selectedPlayerId, activeView])

  return (
    <section className="elencos-section panel" aria-labelledby="elencos-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow eyebrow-dark">ELENCOS · SÉRIE A 2027</p>
          <h2 id="elencos-title">Elencos &amp; Comparador</h2>
        </div>
        <span className="section-index">02 <span>/ ELENCOS</span></span>
      </div>

      <p className="elencos-lead">
        Elenco atual dos 20 clubes da Série A 2027, estatísticas de jogadores por temporada, ficha com mapa de calor e mapa de
        chutes (campinho) e comparador mano a mano entre dois jogadores.
      </p>
      <p className="elencos-meta">
        <strong>Fonte: {SQUADS_SOURCE.name}</strong> · coleta em {collectedDate(SQUADS_SOURCE.collectedAt)} · {SQUADS_SOURCE.clubs} clubes ·{' '}
        {integerFormat.format(SQUADS_SOURCE.players)} jogadores · {seasonStatsCount} com estatísticas em {season} ·{' '}
        {seasonMapsCount} com mapas ({integerFormat.format(mapCoverage[season]?.shots ?? 0)} chutes)
      </p>

      <div className="elencos-season">
        {seasons.length > 1 ? (
          <label>
            Temporada
            <select value={season} onChange={(event) => setSeason(event.currentTarget.value)} aria-label="Temporada das estatísticas">
              {seasons.map((entry) => (
                <option key={entry} value={entry}>{entry}</option>
              ))}
            </select>
          </label>
        ) : (
          <span className="elencos-season-chip">Temporada {season} · Série A + Série B</span>
        )}
        <p className="elencos-season-note">
          Estatísticas do ano anterior (2026) e do ano atual (2027) quando houver: o FotMob alimenta a nova temporada e o
          seletor aparece assim que ela existir. Em 2026, clubes que estavam na Série B usam a estatística da Série B.
        </p>
      </div>

      <div className="subtabs" role="tablist" aria-label="Vistas de elencos e comparador">
        {VIEWS.map((view, index) => (
          <button
            key={view.id}
            ref={(element) => { tabRefs.current[index] = element }}
            id={`elencos-vista-${view.id}`}
            className={activeView === view.id ? 'subtab is-selected' : 'subtab'}
            role="tab"
            type="button"
            aria-selected={activeView === view.id}
            aria-controls={`elencos-painel-${view.id}`}
            tabIndex={activeView === view.id ? 0 : -1}
            onClick={() => setView(view.id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
          >
            {view.label}
          </button>
        ))}
      </div>

      <div key={activeView} id={`elencos-painel-${activeView}`} role="tabpanel" aria-labelledby={`elencos-vista-${activeView}`}>
        {activeView === 'elencos' && (
          <>
            {selectedPlayerId !== null ? (
              <div id="ficha-jogador">
                <PlayerCard key={`${selectedPlayerId}-${season}`} playerId={selectedPlayerId} season={season} onCompare={openComparatorWith} />
              </div>
            ) : (
              <p className="table-note" role="note">
                Selecione um jogador na lista para abrir a ficha, os mapas de calor e de chutes e o atalho de comparação.
              </p>
            )}
            <SquadExplorer
              clubId={clubId}
              season={season}
              selectedPlayerId={selectedPlayerId}
              onClubChange={setClub}
              onPlayerSelect={setPlayer}
            />
          </>
        )}
        {activeView === 'comparador' && (
          <PlayerComparator season={season} playerAId={playerAId} playerBId={playerBId} onPick={setPick} />
        )}
      </div>

      <details className="clean-disclosure">
        <summary><InfoIcon className="inline-icon" /> Como os elencos e as estatísticas são coletados</summary>
        <p>
          Elencos: página de cada clube no FotMob (bloco <code>__NEXT_DATA__</code>), com posição, camisa, idade, nacionalidade
          e altura. Estatísticas: arquivos públicos de estatística por liga e temporada do FotMob (Série A 2026 e Série B 2026)
          — jogos, minutos, gols, assistências, cartões, xG e xA. Mapas: <code>firstSeasonStats.heatmap</code> e{' '}
          <code>firstSeasonStats.shotmap</code> da página de cada jogador, agregados em grade 10×6 e coordenadas normalizadas
          (0–100). {POSITION_GROUP_ORDER.length} grupos de posição (goleiros, defensores, meio-campistas, atacantes) seguem
          o elenco do FotMob; o técnico não entra. O pacote é estático e versionado com SHA-256: nada é buscado em runtime.
        </p>
      </details>
    </section>
  )
}
