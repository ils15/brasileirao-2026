import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { renderWithRouter } from './test-utils'
import { HEAD_2027 } from './seasonHead'
import { clubs2027, fixtures2027, meta2027 } from './serieA2027'
import { projection2027Promoted } from './projection2027Meta'
import { runProjection2027Raw } from './projection2027'
import { computeProjection2027InputHash, projection2027GeneratedAt } from './projection2027InputHash'
import { ANALYTICAL_CUTOFF_UTC } from './sourceMetadata'
import { scenarioCountsFrom, type RawProjectionResult } from './projectionDerived'

const LAZY_TIMEOUT = 20_000
const CLUB_COUNT = Object.keys(clubs2027).length

const RAW: RawProjectionResult = runProjection2027Raw({ simulations: 16, seed: 2027, backtestSimulations: 4 })

function snapshotDocument(inputHash: string = computeProjection2027InputHash()): Record<string, unknown> {
  return {
    schemaVersion: 2,
    generatedAt: projection2027GeneratedAt(),
    simulations: RAW.simulations,
    seed: RAW.seed,
    backtestSimulations: 4,
    analyticalCutoffUtc: ANALYTICAL_CUTOFF_UTC,
    inputHash,
    model: {
      leagueAverageGoals: RAW.leagueAverageGoals,
      trainingGoalAverages: RAW.trainingGoalAverages,
    },
    clubs: RAW.clubs.map((club) => ({
      id: club.id,
      club: club.club,
      currentPosition: club.currentPosition,
      currentPoints: club.currentPoints,
      positionCounts: [...club.positionCounts],
      scenarioCounts: scenarioCountsFrom(club.positionCounts),
      pointsStats: { ...club.pointsStats },
    })),
    pointsByPosition: RAW.pointsByPosition.map(({ points, positionCounts }) => ({
      points,
      positionCounts: [...positionCounts],
    })),
    pointCurve: {
      simulationCount: RAW.pointCurve.simulationCount,
      points: [...RAW.pointCurve.points],
      masks: RAW.pointCurve.masks.map((masks) => [...masks]),
      counts: RAW.pointCurve.counts.map((counts) => [...counts]),
    },
    backtest: RAW.backtest,
    featureBacktest: RAW.featureBacktest,
  }
}

function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response
}

describe('raiz do Painel Brasileirão (temporada 2027)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(snapshotDocument())))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('aplica o head 2027 e abre com a hero "O Brasileirão 2027 em números." e KPIs da pré-temporada', async () => {
    renderWithRouter(<App />, { initialEntries: ['/'] })

    await waitFor(() => expect(document.title).toBe(HEAD_2027.title))
    expect(document.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(HEAD_2027.title)
    expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(HEAD_2027.description)

    expect(screen.getByRole('heading', { level: 1, name: /O Brasileirão 2027\s*em números\./ })).toBeVisible()
    expect(screen.getByText('Pré-temporada: nenhum resultado atribuído')).toBeInTheDocument()

    const kpis = screen.getByRole('region', { name: 'Indicadores da temporada' })
    expect(within(kpis).getByText('Clubes na Série A 2027')).toBeInTheDocument()
    expect(within(kpis).getByText(String(CLUB_COUNT))).toBeInTheDocument()
    expect(within(kpis).getByText('Jogos na tabela básica CBF 2027')).toBeInTheDocument()
    expect(within(kpis).getByText(`/${fixtures2027.length}`)).toBeInTheDocument()
    expect(within(kpis).getByText('Vagas de Libertadores (1º–6º)')).toBeInTheDocument()
    expect(within(kpis).getByText('Jogos disputados em 2027 · pré-temporada')).toBeInTheDocument()

    // A fonte 2027 e o link do arquivo 2026 ficam visíveis já na abertura.
    const sourceStrip = screen.getByRole('region', { name: 'Fonte e horário dos dados' })
    expect(within(sourceStrip).getByText('TABELA BÁSICA CBF 2027')).toBeInTheDocument()
    expect(within(sourceStrip).getByText(new RegExp(`Calendário 2027: ${CLUB_COUNT} clubes · ${fixtures2027.length} jogos`))).toBeInTheDocument()
    expect(within(sourceStrip).getByRole('link', { name: /CBF/ })).toHaveAttribute('href', meta2027.url)

    const header = screen.getByRole('banner')
    expect(within(header).getByText('PAINEL BRASILEIRÃO')).toBeInTheDocument()
    expect(within(header).getByText(/TEMPORADA 2027/)).toBeInTheDocument()
    const switchLink = screen.getByRole('link', { name: 'Arquivo 2026' })
    expect(switchLink).toHaveAttribute('href', '/2026')
  })

  it('navega pelas seis abas 2027 no header e na barra inferior', async () => {
    const user = userEvent.setup()
    renderWithRouter(<App />, { initialEntries: ['/'] })

    const nav = screen.getByRole('navigation', { name: 'Navegação principal' })
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Visão Geral', 'Tabelas & Análises', 'Jogos & Calendário', 'Jogadores & Comparador', 'Projeções & Cenários', 'Metodologia & Auditoria',
    ])
    expect(within(nav).getByRole('link', { name: 'Visão Geral' })).toHaveAttribute('aria-current', 'page')

    const mobileNav = screen.getByRole('navigation', { name: 'Navegação inferior' })
    expect(within(mobileNav).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Início', 'Tabelas', 'Jogos', 'Jogadores', 'Projeções', 'Método',
    ])
    expect(within(mobileNav).getByRole('link', { name: 'Início' })).toHaveAttribute('aria-current', 'page')

    await user.click(within(nav).getByRole('link', { name: 'Jogos & Calendário' }))
    expect(await screen.findByRole('heading', { name: 'Jogos & Calendário' }, { timeout: LAZY_TIMEOUT })).toBeVisible()
    expect(within(nav).getByRole('link', { name: 'Jogos & Calendário' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { name: 'Rodada 1' })).toBeVisible()

    await user.click(within(nav).getByRole('link', { name: 'Metodologia & Auditoria' }))
    expect(await screen.findByRole('heading', { name: 'Metodologia & Auditoria' }, { timeout: LAZY_TIMEOUT })).toBeVisible()

    await user.click(within(nav).getByRole('link', { name: 'Jogadores & Comparador' }))
    expect(await screen.findByRole('heading', { name: 'Elencos & Comparador' }, { timeout: LAZY_TIMEOUT })).toBeVisible()
    expect(within(nav).getByRole('link', { name: 'Jogadores & Comparador' })).toHaveAttribute('aria-current', 'page')
  })

  it('mostra a tabela projetada 2027 e a rotula como projeção, nunca como classificação real', async () => {
    const user = userEvent.setup()
    renderWithRouter(<App />, { initialEntries: ['/'] })

    const region = await screen.findByRole('region', { name: /Tabela projetada 2027 por pontos esperados/ }, { timeout: LAZY_TIMEOUT })
    const rows = within(region).getAllByRole('row')
    expect(rows).toHaveLength(CLUB_COUNT + 1)
    expect(screen.getByText(/nenhum resultado foi disputado, então não existe classificação real/)).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Legenda de zonas da tabela projetada 2027' })).toBeInTheDocument()
    expect(within(region).getAllByText('Promovido')).toHaveLength(projection2027Promoted().length)

    // Filtro de clubes promovidos na seção de clubes.
    await user.click(screen.getByRole('button', { name: 'Promovidos (sem 2026 na Série A)' }))
    const clubList = screen.getByRole('list', { name: 'Clubes da Série A 2027 filtrados' })
    expect(within(clubList).getAllByRole('listitem')).toHaveLength(projection2027Promoted().length)
  })

  it('aba Tabelas explicita o estado "sem jogos ainda" e mostra a base 2026 separada', async () => {
    const user = userEvent.setup()
    renderWithRouter(<App />, { initialEntries: ['/'] })

    await user.click(within(screen.getByRole('navigation', { name: 'Navegação principal' })).getByRole('link', { name: 'Tabelas & Análises' }))
    expect(await screen.findByRole('heading', { name: 'Tabelas & Análises' }, { timeout: LAZY_TIMEOUT })).toBeVisible()
    expect(screen.getByText('Sem jogos em 2027 ainda')).toBeInTheDocument()

    const projected = await screen.findByRole('region', { name: /Tabela projetada 2027 por pontos esperados/ }, { timeout: LAZY_TIMEOUT })
    expect(within(projected).getAllByRole('row')).toHaveLength(CLUB_COUNT + 1)

    expect(screen.getByRole('heading', { name: 'Classificação final 2026' })).toBeVisible()
    const base = screen.getByRole('region', { name: /Classificação final 2026 \(base do modelo\)/ })
    expect(within(base).getAllByRole('row')).toHaveLength(CLUB_COUNT + 1)
    expect(within(base).getByRole('rowheader', { name: /Flamengo/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /arquivo 2026 → Metodologia/ })).toHaveAttribute('href', '/2026/metodologia')
  })

  it('aba Projeções 2027 publica a proveniência do artefato e troca o cenário sem re-simular', async () => {
    const user = userEvent.setup()
    renderWithRouter(<App />, { initialEntries: ['/projecoes'] })

    expect(await screen.findByRole('heading', { name: 'Projeções 2027 · pré-temporada' }, { timeout: LAZY_TIMEOUT })).toBeVisible()
    expect(await screen.findByText((_, element) =>
      element?.tagName === 'SPAN' && element.textContent?.includes('Números publicados pelo pipeline') === true,
    )).toBeInTheDocument()
    expect(screen.getByText(/Janela provisória:/, { selector: 'strong' })).toBeInTheDocument()

    const zones = (): string => document.querySelector('.br27-proj-zones')!.textContent ?? ''
    expect(zones()).toContain('Libertadores 1º–6º')
    await user.selectOptions(screen.getByLabelText(/Linha da Libertadores/), '8')
    expect(zones()).toContain('Libertadores 1º–8º')
  })

  it('aba Metodologia 2027 audita pacote, promovidos e aponta a metodologia 2026 no arquivo', async () => {
    renderWithRouter(<App />, { initialEntries: ['/metodologia'] })

    expect(await screen.findByRole('heading', { name: 'Metodologia & Auditoria' }, { timeout: LAZY_TIMEOUT })).toBeVisible()
    expect(screen.getByText(/Zero jogos disputados em 2027/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Clubes sem 2026 na Série A' })).toBeVisible()
    const promotedTable = screen.getByRole('region', { name: /Promovidos 2027 e prior do modelo/ })
    expect(within(promotedTable).getAllByRole('row')).toHaveLength(projection2027Promoted().length + 1)
    expect(screen.getAllByText(new RegExp(meta2027.sha256)).length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: /arquivo 2026 → Metodologia/ })).toHaveAttribute('href', '/2026/metodologia')
  })

  it('link "Arquivo 2026" abre o painel 2026 histórico e "Painel 2027" volta à temporada corrente', async () => {
    const user = userEvent.setup()
    renderWithRouter(<App />, { initialEntries: ['/'] })

    await user.click(screen.getByRole('link', { name: 'Arquivo 2026' }))
    expect(await screen.findByRole('heading', { name: /O Brasileirão 2026/ })).toBeVisible()
    expect(screen.getByText(/Arquivo histórico · Temporada 2026 encerrada/)).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Painel 2027' }))
    expect(await screen.findByRole('heading', { level: 1, name: /O Brasileirão 2027/ })).toBeVisible()
  })

  it('âncora legada (#estatisticas) redireciona para a rota equivalente no arquivo 2026', async () => {
    const view = renderWithRouter(<App />, { initialEntries: ['/#estatisticas'] })
    expect(await screen.findByRole('heading', { name: 'Metodologia & Validação' }, { timeout: LAZY_TIMEOUT })).toBeVisible()
    await waitFor(() => expect(view.container.querySelector<HTMLElement>('#painel-metodologia')!.hidden).toBe(false))
  })
})
