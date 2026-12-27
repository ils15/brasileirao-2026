import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { ElencosTab } from './ElencosTab'
import {
  allPlayers,
  defaultComparisonPair,
  getPlayerById,
  latestSeason,
  listClubs,
  mapOfPlayer,
  statsOfPlayer,
} from './squadAnalytics'

const season = latestSeason()
const clubsByName = [...listClubs()].sort((left, right) => left.name.localeCompare(right.name, 'pt-BR'))

function renderTab(initialEntry = '/elencos') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/elencos" element={<ElencosTab />} />
      </Routes>
    </MemoryRouter>,
  )
}

function sampleWithStatsAndMap() {
  const club = clubsByName[0]!
  const player = club.players.find((entry) => {
    const map = mapOfPlayer(entry.id, season)
    return statsOfPlayer(entry.id, season) !== null && map !== null && map.shots.length > 0
  })!
  return { club, player }
}

describe('ElencosTab — elenco por clube e ficha do jogador', () => {
  it('abre no primeiro clube, lista o elenco e mostra a ficha com mapas ao escolher um jogador', async () => {
    const user = userEvent.setup()
    const { club, player } = sampleWithStatsAndMap()
    renderTab()

    expect(screen.getByRole('heading', { name: 'Elencos & Comparador' })).toBeVisible()
    expect(screen.getByText(new RegExp(`Temporada ${season}`))).toBeVisible()

    const clubSelect = screen.getByRole('combobox', { name: 'Clube do elenco' })
    expect(clubSelect).toHaveValue(club.clubId)
    expect(screen.getByRole('table', { name: new RegExp(`Elenco atual do ${club.name}`) })).toBeVisible()
    expect(screen.getByText(/Selecione um jogador na lista/)).toBeVisible()

    await user.click(screen.getByRole('button', { name: player.name }))
    expect(screen.getByRole('heading', { name: new RegExp(player.name) })).toBeVisible()
    expect(screen.getByText('Gols')).toBeVisible()
    expect(screen.getByText('Assistências')).toBeVisible()
    expect(screen.getByRole('img', { name: new RegExp(`Mapa de calor de ${player.name}`) })).toBeVisible()
    expect(screen.getByRole('img', { name: new RegExp(`Mapa de chutes.*de ${player.name}`) })).toBeVisible()
    expect(screen.getByRole('button', { name: player.name })).toHaveAttribute('aria-pressed', 'true')

    // Filtro de distância do mapa de chutes troca o recorte sem perder o SVG.
    const filterGroup = screen.getByRole('group', { name: 'Filtrar chutes por distância' })
    await user.click(within(filterGroup).getByRole('button', { name: 'Fora da área' }))
    expect(within(filterGroup).getByRole('button', { name: 'Fora da área' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Mapa de chutes · Fora da área')).toBeVisible()
  })

  it('troca o clube pelo seletor e explica quando o jogador não tem estatística na temporada', async () => {
    const user = userEvent.setup()
    const target = clubsByName
      .map((club) => ({ club, player: club.players.find((entry) => statsOfPlayer(entry.id, season) === null) }))
      .find((entry) => entry.player)!
    renderTab()

    await user.selectOptions(screen.getByRole('combobox', { name: 'Clube do elenco' }), target.club.clubId)
    expect(screen.getByRole('table', { name: new RegExp(`Elenco atual do ${target.club.name}`) })).toBeVisible()

    await user.click(screen.getByRole('button', { name: target.player!.name }))
    expect(screen.getByText(/Sem estatísticas de Série A ou Série B/)).toBeVisible()
    expect(screen.getByText(/Sem mapa de calor ou de chutes/)).toBeVisible()
  })
})

describe('ElencosTab — comparador mano a mano', () => {
  it('usa os dois maiores goleadores como dupla padrão e permite trocar o jogador B', async () => {
    const user = userEvent.setup()
    const pair = defaultComparisonPair(season)!
    renderTab('/elencos?vista=comparador')

    const pickerA = screen.getByRole('combobox', { name: 'Jogador A' })
    const pickerB = screen.getByRole('combobox', { name: 'Jogador B' })
    expect(pickerA).toHaveValue(String(pair[0]))
    expect(pickerB).toHaveValue(String(pair[1]))

    const nameA = getPlayerById(pair[0])!.player.name
    const nameB = getPlayerById(pair[1])!.player.name
    expect(screen.getByRole('status')).toHaveTextContent(nameA)
    expect(screen.getByRole('status')).toHaveTextContent(nameB)

    // Tabela de barras: totais e por 90 minutos com coluna de vantagem textual.
    const table = screen.getByRole('table', { name: new RegExp(`Comparador mano a mano entre ${nameA} e ${nameB}`) })
    expect(within(table).getByText('Totais · temporada ' + season)).toBeVisible()
    expect(within(table).getByText('Por 90 minutos')).toBeVisible()
    expect(within(table).getByText('Gols por 90 min')).toBeVisible()
    expect(within(table).getByText('Minutos por jogo')).toBeVisible()
    const advantageCells = within(table).getAllByRole('cell')
    expect(advantageCells.length).toBeGreaterThan(0)

    // Mapas dos dois jogadores aparecem lado a lado.
    expect(screen.getByRole('img', { name: new RegExp(`Mapa de calor de ${nameA}`) })).toBeVisible()
    expect(screen.getByRole('img', { name: new RegExp(`Mapa de calor de ${nameB}`) })).toBeVisible()

    // Trocar o jogador B muda o cabeçalho e o resumo.
    const other = allPlayers().find(({ player }) => player.id !== pair[0] && player.id !== pair[1] && statsOfPlayer(player.id, season) !== null)!
    await user.selectOptions(pickerB, String(other.player.id))
    expect(pickerB).toHaveValue(String(other.player.id))
    expect(screen.getByRole('status')).toHaveTextContent(other.player.name)
  })

  it('respeita deep link ?vista=comparador&a=…&b=… e as setas do teclado nas sub-abas', async () => {
    const user = userEvent.setup()
    const withStats = allPlayers().filter(({ player }) => statsOfPlayer(player.id, season) !== null).slice(0, 2)
    const [refA, refB] = withStats
    renderTab(`/elencos?vista=comparador&a=${refA!.player.id}&b=${refB!.player.id}`)

    expect(screen.getByRole('combobox', { name: 'Jogador A' })).toHaveValue(String(refA!.player.id))
    expect(screen.getByRole('combobox', { name: 'Jogador B' })).toHaveValue(String(refB!.player.id))
    expect(screen.getByRole('heading', { name: new RegExp(refA!.player.name) })).toBeVisible()

    const tabElencos = screen.getByRole('tab', { name: 'Elencos e ficha' })
    const tabComparador = screen.getByRole('tab', { name: 'Comparador mano a mano' })
    expect(tabComparador).toHaveAttribute('aria-selected', 'true')
    tabComparador.focus()
    await user.keyboard('{ArrowRight}')
    expect(tabElencos).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('combobox', { name: 'Clube do elenco' })).toBeVisible()
  })
})
