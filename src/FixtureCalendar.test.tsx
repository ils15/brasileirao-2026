import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { FixtureCalendar } from './FixtureCalendar'
import { currentClubs } from './projectionData'
import { historicalSeasons } from './historicalSeasons'
import { normalizeTeamId } from './clubIds'
import { twoRoundPendingFixtures } from './fixtureSamples'
import { seasonFacts } from './seasonFacts'
import {
  __h2hIndexBuilds,
  __resetH2hIndexForTests,
  getCurrentVenueStats,
  getHeadToHeadSummary,
  getHistoricalVenueStats,
} from './seasonStats'

describe('calendário e retrospecto por mando', () => {
  it('lista para o clube selecionado exatamente os fixtures usados na simulação', () => {
    render(<FixtureCalendar fixtures={twoRoundPendingFixtures} />)

    const calendar = screen.getByRole('region', { name: 'Calendário restante por clube' })
    expect(within(calendar).getByRole('heading', { name: 'Jogos de Flamengo' })).toBeInTheDocument()
    expect(within(calendar).getAllByRole('listitem').filter((item) => item.classList.contains('remaining-fixture'))).toHaveLength(
      twoRoundPendingFixtures.filter(({ home, away }) => home === 'flamengo' || away === 'flamengo').length,
    )
    expect(within(calendar).getByText(/2026 · em casa/)).toBeInTheDocument()
    expect(within(calendar).getByText(/2003–2025 · fora/)).toBeInTheDocument()
    expect(within(calendar).getByText(
      `Os confrontos abaixo fazem parte dos ${twoRoundPendingFixtures.length} jogos pendentes usados, um a um, na simulação.`,
    )).toBeInTheDocument()
    expect(within(calendar).getByText(/Sem índice de dificuldade/)).toBeInTheDocument()
  })

  it('rotula o histórico por mando com o período realmente agregado', () => {
    const years = historicalSeasons.map(({ year }) => year)
    const periodLabel = `${Math.min(...years)}–${Math.max(...years)}`
    const flamengo = getHistoricalVenueStats('flamengo')

    render(<FixtureCalendar />)
    const calendar = screen.getByRole('region', { name: 'Calendário restante por clube' })
    const homeCard = within(calendar).getByText(`${periodLabel} · em casa`).closest('article')
    const awayCard = within(calendar).getByText(`${periodLabel} · fora`).closest('article')

    expect(homeCard).not.toBeNull()
    expect(awayCard).not.toBeNull()
    // O número exibido é o agregado de todas as temporadas empacotadas...
    expect(homeCard!.textContent).toContain(`${flamengo.home.matches} · ${flamengo.home.wins}-${flamengo.home.draws}-${flamengo.home.losses}`)
    expect(awayCard!.textContent).toContain(`${flamengo.away.matches} · ${flamengo.away.wins}-${flamengo.away.draws}-${flamengo.away.losses}`)
    // ...portanto o período do rótulo precisa cobrir mais que o recorte recente 2021–2025.
    const recentHome = historicalSeasons
      .filter(({ year }) => year >= 2021)
      .reduce((total, season) => total + season.matches.filter(([home]) => normalizeTeamId(season.teamIds[home]!) === 'flamengo').length, 0)
    expect(flamengo.home.matches).toBeGreaterThan(recentHome)
  })

  it('atualiza calendário, mando e adversário por seleção acessível de clube', async () => {
    const user = userEvent.setup()
    render(<FixtureCalendar fixtures={twoRoundPendingFixtures} />)

    await user.selectOptions(screen.getByRole('combobox', { name: 'Clube para consultar calendário' }), 'palmeiras')

    const calendar = screen.getByRole('region', { name: 'Calendário restante por clube' })
    expect(within(calendar).getByRole('heading', { name: 'Jogos de Palmeiras' })).toBeInTheDocument()
    // Lista e rótulos derivados da amostra: cada pendente do Palmeiras precisa
    // aparecer com o adversário e o mando reais — nada de confronto fixo.
    const palmeirasFixtures = twoRoundPendingFixtures.filter(({ home, away }) => home === 'palmeiras' || away === 'palmeiras')
    const nameOf = (id: string): string => currentClubs.find((club) => club.id === id)!.club
    const items = within(calendar).getAllByRole('listitem').filter((item) => item.classList.contains('remaining-fixture'))
    expect(items).toHaveLength(palmeirasFixtures.length)
    expect(items.some((item) => item.textContent?.includes('jogo em casa'))).toBe(true)
    for (const fixture of palmeirasFixtures) {
      const atHome = fixture.home === 'palmeiras'
      const opponent = nameOf(atHome ? fixture.away : fixture.home)
      const item = items.find((entry) => entry.textContent?.includes(`Referência CBF ${fixture.cbfRef}`))
      expect(item).toBeDefined()
      expect(item!.textContent).toContain(`Adversário: ${opponent} · ${atHome ? 'jogo em casa' : 'jogo fora'}`)
    }
  })

  it('mostra retrospecto H2H histórico e de 2026 como contexto, sem chamá-lo de previsão', async () => {
    const user = userEvent.setup()
    render(<FixtureCalendar fixtures={twoRoundPendingFixtures} />)
    const calendar = screen.getByRole('region', { name: 'Calendário restante por clube' })
    const fixture = calendar.querySelector<HTMLElement>('.remaining-fixture')
    expect(fixture).not.toBeNull()
    // O primeiro jogo pendente da amostra muda quando o pacote muda: clube,
    // adversário e retrospecto saem dos fixtures injetados, não de um
    // confronto fixo.
    const first = twoRoundPendingFixtures.filter(({ home, away }) => home === 'flamengo' || away === 'flamengo')[0]!
    const nameOf = (id: string): string => currentClubs.find((club) => club.id === id)!.club
    const h2h = getHeadToHeadSummary(first.home, first.away)
    const fixtureView = within(fixture!)
    expect(fixtureView.getByText(/Retrospecto H2H · informativo; sem peso na projeção/)).toBeInTheDocument()
    // Chips compactos com ícone de mando (casa/fora)
    const miniGrid = fixtureView.getByLabelText(`Estatísticas H2H de ${nameOf(first.home)} contra ${nameOf(first.away)}`)
    expect(miniGrid.querySelectorAll('.h2h-mini')).toHaveLength(4)
    expect(miniGrid.textContent).toContain('2003–25 casa')
    expect(miniGrid.textContent).toContain('2026 fora')
    await user.click(fixtureView.getByText(/Placares do retrospecto/))
    const scores = fixtureView.getByRole('list', { name: `Placares H2H de ${nameOf(first.home)} e ${nameOf(first.away)}` })
    const firstMeeting = h2h.matches[0]!
    const firstScore = scores.querySelector('li')!
    expect(firstMeeting).toBeDefined()
    expect(firstScore.textContent).toContain(
      `${nameOf(firstMeeting.home)} ${firstMeeting.homeGoals}–${firstMeeting.awayGoals} ${nameOf(firstMeeting.away)}`,
    )
    expect(firstScore.querySelector('.meeting-badge')).not.toBeNull()
  })

  it('atualiza os números por mando ao trocar de clube sem reconstruir o índice', async () => {
    const user = userEvent.setup()
    __resetH2hIndexForTests()
    render(<FixtureCalendar fixtures={twoRoundPendingFixtures} />)
    const calendar = screen.getByRole('region', { name: 'Calendário restante por clube' })
    expect(__h2hIndexBuilds()).toBe(1)

    const flamengo = getCurrentVenueStats('flamengo')
    expect(within(calendar).getByText(/2026 · em casa/).closest('article')!.textContent)
      .toContain(`${flamengo.home.matches} · ${flamengo.home.wins}-${flamengo.home.draws}-${flamengo.home.losses}`)

    await user.selectOptions(screen.getByRole('combobox', { name: 'Clube para consultar calendário' }), 'palmeiras')

    const palmeiras = getCurrentVenueStats('palmeiras')
    expect(within(calendar).getByText(/2026 · em casa/).closest('article')!.textContent)
      .toContain(`${palmeiras.home.matches} · ${palmeiras.home.wins}-${palmeiras.home.draws}-${palmeiras.home.losses}`)
    expect(__h2hIndexBuilds()).toBe(1)
  })

  it('não altera os números nem reconstrói o índice ao abrir e fechar o retrospecto', async () => {
    const user = userEvent.setup()
    __resetH2hIndexForTests()
    render(<FixtureCalendar fixtures={twoRoundPendingFixtures} />)
    const calendar = screen.getByRole('region', { name: 'Calendário restante por clube' })
    const statsSnapshot = (): (string | null)[] =>
      Array.from(calendar.querySelectorAll('.venue-stats-card'), (card) => card.textContent)
    const before = statsSnapshot()
    expect(__h2hIndexBuilds()).toBe(1)

    const fixture = calendar.querySelector<HTMLElement>('.remaining-fixture')!
    const summary = within(fixture).getByText(/Placares do retrospecto/)
    await user.click(summary)
    await user.click(summary)

    expect(statsSnapshot()).toEqual(before)
    expect(__h2hIndexBuilds()).toBe(1)
  })

  it('declara o calendário concluído sem lista nem contagem de pendentes', () => {
    render(<FixtureCalendar fixtures={[]} />)

    const calendar = screen.getByRole('region', { name: 'Calendário restante por clube' })
    const status = within(calendar).getByRole('status')
    expect(status).toHaveTextContent('Temporada encerrada')
    expect(status).toHaveTextContent('Calendário concluído — nenhum jogo restante para este clube.')
    expect(status).toHaveTextContent(`Os ${seasonFacts.scheduledCount} jogos do calendário já foram disputados`)
    expect(calendar.querySelectorAll('.remaining-fixture')).toHaveLength(0)
    expect(within(calendar).queryByText(/pendentes ·/)).not.toBeInTheDocument()
    // O subtítulo com a contagem de jogos da simulação some junto com a lista.
    expect(within(calendar).queryByText(/Os confrontos abaixo/)).not.toBeInTheDocument()
    // O seletor de clube continua útil: os números por mando seguem disponíveis.
    expect(within(calendar).getByRole('combobox', { name: 'Clube para consultar calendário' })).toBeInTheDocument()
  })
})
