import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Archive2026 from './Archive2026'
import { renderWithRouter } from './test-utils'
import type { ReactElement } from 'react'

/** Renderiza o arquivo 2026 na rota `/2026` (override opcional de URL inicial). */
function renderArchive(
  ui: ReactElement,
  options?: { initialEntries?: string[] },
): ReturnType<typeof renderWithRouter> {
  return renderWithRouter(ui, { initialEntries: options?.initialEntries ?? ['/2026'] })
}
import { currentClubs } from './projectionData'
import { cutoffLabel, scorersCaptureLabel, scorersCaptureRelation, scorersCoverageNote, cbfArchiveProvenance, deriveFreshnessState, seasonFacts, sourceStripCopy, updateClock } from './seasonFacts'
import { scorers, SCORERS_SOURCE } from './data'
import { scorers2026 } from './scorers2026'
import { CURRENT_SEASON_SOURCE, currentSeasonResults } from './currentSeasonResults'
import { cbfOfficialSchedule } from './cbfOfficialSchedule'
import { HEAD_2026 } from './seasonHead'

/** Escapa um literal do pacote para uso em RegExp (o teste não crava o texto). */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Copy esperada da faixa de fonte, derivada do estado real do pacote. */
function expectedSourceCopy() {
  const daysSinceCutoff = updateClock.daysSinceCutoff
  return sourceStripCopy({
    freshness: deriveFreshnessState({ seasonState: seasonFacts.seasonState, daysSinceCutoff }),
    cutoffLabel,
    lastMatchLabel: seasonFacts.lastMatchLabel,
    playedCount: seasonFacts.playedCount,
    scheduledCount: seasonFacts.scheduledCount,
    daysSinceCutoff,
  })
}

/**
 * Conteúdo de aba lazy: o primeiro painel de Jogos paga o cold start do
 * backtest walk-forward dentro do chunk lazy (o mesmo motivo do testTimeout
 * de 30s no vite.config). No runner do CI o cold start levou ~11,8s, então
 * 10s era marginal; 20s dá margem para o módulo frio e continua abaixo do
 * testTimeout — se estourar aqui, a falha aponta a asserção com mensagem útil
 * em vez de virar timeout genérico do teste.
 */
const LAZY_TIMEOUT = 20_000

/**
 * Portão do chunk de Classificações: aberto por padrão, para as demais provas
 * carregarem a aba normalmente. O caso de `aria-busy` fecha o portão antes do
 * clique, o que prende o import dinâmico no `Suspense`, e o abre no `finally`.
 */
const classificacoesChunk = vi.hoisted(() => {
  const gate: { closed: boolean; release: (() => void) | null } = { closed: false, release: null }
  return {
    close(): void {
      gate.closed = true
    },
    open(): void {
      gate.closed = false
      gate.release?.()
      gate.release = null
    },
    async wait(): Promise<void> {
      if (!gate.closed) return
      await new Promise<void>((resolve) => { gate.release = () => resolve() })
    },
  }
})

vi.mock('./ClassificacoesTab', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./ClassificacoesTab')>()
  await classificacoesChunk.wait()
  return actual
})

describe('painel do Brasileirão 2026', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    window.history.replaceState(null, '', ' ')
  })

  it('aplica título e og:title do painel 2026 após o render', async () => {
    renderArchive(<Archive2026 />)

    await waitFor(() => expect(document.title).toBe(HEAD_2026.title))
    expect(document.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(HEAD_2026.title)
    expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(HEAD_2026.description)
  })

  it('permite selecionar e persistir o tema de exibição', async () => {
    const user = userEvent.setup()
    renderArchive(<Archive2026 />)

    const themeGroup = screen.getByRole('group', { name: 'Tema de exibição' })
    await user.click(within(themeGroup).getByRole('button', { name: 'Escuro' }))

    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    expect(window.localStorage.getItem('br2026-theme')).toBe('dark')
  })

  it('restaura o tema Sistema depois de salvar essa preferência e recarregar o app', async () => {
    const user = userEvent.setup()
    const view = renderArchive(<Archive2026 />)
    const themeGroup = screen.getByRole('group', { name: 'Tema de exibição' })

    await user.click(within(themeGroup).getByRole('button', { name: 'Escuro' }))
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')

    // `system` segue o esquema do SO; no jsdom (claro) o tema concreto é light.
    await user.click(within(themeGroup).getByRole('button', { name: 'Sistema' }))
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    expect(window.localStorage.getItem('br2026-theme')).toBe('system')

    view.unmount()
    renderArchive(<Archive2026 />)
    const restoredGroup = screen.getByRole('group', { name: 'Tema de exibição' })
    expect(within(restoredGroup).getByRole('button', { name: 'Sistema' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
  })

  it('organiza o painel em seis rotas acessíveis com links navegáveis por clique e teclado', async () => {
    const user = userEvent.setup()
    renderArchive(<Archive2026 />)

    const nav = screen.getByRole('navigation', { name: 'Navegação principal' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual([
      'Visão Geral', 'Classificações & Análises', 'Jogos & Confrontos', 'Elencos & Comparador', 'Projeções & Simulador', 'Metodologia & Auditoria',
    ])

    // Rota inicial: Visão Geral visível e marcada como página atual; as demais ocultas.
    expect(links[0]).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { name: /O Brasileirão 2026/ })).toBeVisible()
    expect(document.getElementById('painel-visao-geral')).toBeVisible()
    expect(document.getElementById('painel-classificacoes')!.hidden).toBe(true)
    expect(document.getElementById('painel-jogos')!.hidden).toBe(true)
    expect(document.getElementById('painel-elencos')!.hidden).toBe(true)
    expect(document.getElementById('painel-projecoes')!.hidden).toBe(true)
    expect(document.getElementById('painel-metodologia')!.hidden).toBe(true)

    // Clique no link troca a rota e o painel visível.
    await user.click(within(nav).getByRole('link', { name: 'Jogos & Confrontos' }))
    expect(document.getElementById('painel-jogos')).toBeVisible()
    expect(document.getElementById('painel-visao-geral')!.hidden).toBe(true)
    expect(await screen.findByRole('heading', { name: 'Próxima rodada' }, { timeout: LAZY_TIMEOUT })).toBeVisible()
    expect(within(nav).getByRole('link', { name: 'Jogos & Confrontos' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Visão Geral' })).not.toHaveAttribute('aria-current')

    // Teclado: links entram na ordem natural de tabulação; Enter ativa.
    const projecoesLink = within(nav).getByRole('link', { name: 'Projeções & Simulador' })
    projecoesLink.focus()
    await user.keyboard('{Enter}')
    expect(within(nav).getByRole('link', { name: 'Projeções & Simulador' })).toHaveAttribute('aria-current', 'page')
    expect(document.getElementById('painel-projecoes')).toBeVisible()
    expect(document.getElementById('painel-jogos')!.hidden).toBe(true)

    await user.click(within(nav).getByRole('link', { name: 'Metodologia & Auditoria' }))
    expect(within(nav).getByRole('link', { name: 'Metodologia & Auditoria' })).toHaveAttribute('aria-current', 'page')
    expect(document.getElementById('painel-metodologia')).toBeVisible()

    // Rota Elencos: o chunk lazy carrega e a seção declara o título próprio.
    await user.click(within(nav).getByRole('link', { name: 'Elencos & Comparador' }))
    expect(within(nav).getByRole('link', { name: 'Elencos & Comparador' })).toHaveAttribute('aria-current', 'page')
    expect(document.getElementById('painel-elencos')).toBeVisible()
    expect(document.getElementById('painel-metodologia')!.hidden).toBe(true)
    expect(await screen.findByRole('heading', { name: 'Elencos & Comparador' }, { timeout: LAZY_TIMEOUT })).toBeVisible()

    // A barra inferior (mobile) replica os mesmos destinos.
    const mobileNav = screen.getByRole('navigation', { name: 'Navegação inferior' })
    const mobileLinks = within(mobileNav).getAllByRole('link')
    expect(mobileLinks.map((link) => link.textContent)).toEqual([
      'Início', 'Tabelas', 'Jogos', 'Elencos', 'Projeções', 'Método',
    ])
    expect(within(mobileNav).getByRole('link', { name: 'Elencos' })).toHaveAttribute('aria-current', 'page')
  })

  it('mantém aria-busy na section enquanto o chunk lazy da rota não monta', async () => {
    const user = userEvent.setup()
    renderArchive(<Archive2026 />)

    const panel = document.getElementById('painel-classificacoes')!
    // Rota oculta não declara estado; só a ativa anuncia que está carregando.
    expect(panel).not.toHaveAttribute('aria-busy')

    classificacoesChunk.close()
    try {
      await user.click(within(screen.getByRole('navigation', { name: 'Navegação principal' })).getByRole('link', { name: 'Classificações & Análises' }))

      // O import dinâmico está preso: o painel mostra o fallback e continua ocupado.
      expect(panel).toHaveAttribute('aria-busy', 'true')
      expect(screen.getByRole('status')).toHaveTextContent('Carregando classificações')
      expect(panel).not.toHaveTextContent('ANÁLISES DA TABELA')
    } finally {
      classificacoesChunk.open()
    }

    // Quando o chunk monta, o marcador de prontidão libera o aria-busy.
    expect(await screen.findByRole('heading', { name: 'Classificações' }, { timeout: LAZY_TIMEOUT })).toBeVisible()
    await waitFor(() => expect(panel).toHaveAttribute('aria-busy', 'false'))
    expect(screen.queryByText('Carregando classificações…')).not.toBeInTheDocument()
  })

  it('mostra uma legenda única das quatro zonas acima da classificação, sem repetir chips por linha', () => {
    renderArchive(<Archive2026 />)

    const legend = screen.getByRole('group', { name: 'Legenda de zonas da classificação' })
    expect(legend).toHaveTextContent('Libertadores · 1º–6º')
    expect(legend).toHaveTextContent('Sul-Americana · 7º–12º')
    expect(legend).toHaveTextContent('Meio de tabela · 13º–16º')
    expect(legend).toHaveTextContent('Rebaixamento · 17º–20º')
    expect(legend.querySelectorAll('.zone-chip')).toHaveLength(4)
    expect(screen.getAllByRole('group', { name: 'Legenda de zonas da classificação' })).toHaveLength(1)

    const table = screen.getByRole('region', { name: /Tabela classificatória/ })
    // A legenda fica acima da tabela e nenhum chip de zona se repete por linha.
    expect(legend.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(table.querySelectorAll('tbody .sr-only')).toHaveLength(20)
    expect(within(table).queryAllByText('Libertadores · 1º–6º')).toHaveLength(0)

    const rows = within(table).getAllByRole('row').slice(1)
    // A zona de cada linha continua acessível mesmo sem o texto visível repetido.
    expect(rows[0]).toHaveAccessibleName(/Flamengo.*Libertadores · 1º–6º/)
    expect(rows[6]).toHaveAccessibleName(/Sul-Americana · 7º–12º/)
    expect(rows[12]).toHaveAccessibleName(/Meio de tabela · 13º–16º/)
    expect(rows[16]).toHaveAccessibleName(/Rebaixamento · 17º–20º/)
  })

  it('abre a rota correta a partir de âncoras legadas da versão anterior', async () => {
    // Cada âncora legada entra como URL inicial do MemoryRouter: o primeiro
    // render redireciona para a rota equivalente.
    const estatisticas = renderArchive(<Archive2026 />, { initialEntries: ['/#estatisticas'] })
    expect(await estatisticas.findByRole('heading', { name: 'Metodologia & Validação' }, { timeout: LAZY_TIMEOUT })).toBeVisible()
    expect(estatisticas.container.querySelector<HTMLElement>('#painel-visao-geral')!.hidden).toBe(true)
    estatisticas.unmount()

    const dados = renderArchive(<Archive2026 />, { initialEntries: ['/#dados'] })
    expect(await dados.findByRole('heading', { name: 'Metodologia & Validação' }, { timeout: LAZY_TIMEOUT })).toBeVisible()
    dados.unmount()

    const calendario = renderArchive(<Archive2026 />, { initialEntries: ['/#calendario'] })
    expect(await calendario.findByRole('heading', { name: 'Próxima rodada' }, { timeout: LAZY_TIMEOUT })).toBeVisible()
    calendario.unmount()

    // Âncora in-page da versão antiga: segue na Visão Geral, sem rota nova.
    const classificacao = renderArchive(<Archive2026 />, { initialEntries: ['/#classificacao'] })
    expect(classificacao.getByRole('heading', { name: /O Brasileirão 2026/ })).toBeVisible()
    expect(classificacao.container.querySelector<HTMLElement>('#painel-metodologia')!.hidden).toBe(true)
  })

  it('exibe as análises da rota Classificações e da rota Jogos', async () => {
    const user = userEvent.setup()
    renderArchive(<Archive2026 />)
    const nav = screen.getByRole('navigation', { name: 'Navegação principal' })

    await user.click(within(nav).getByRole('link', { name: 'Classificações & Análises' }))
    expect(await screen.findByRole('heading', { name: 'Classificações' }, { timeout: LAZY_TIMEOUT })).toBeVisible()
    expect(screen.getByRole('tablist', { name: 'Vistas da classificação' })).toBeInTheDocument()
    expect((await screen.findAllByText(/Libertadores · 1º–6º/, undefined, { timeout: LAZY_TIMEOUT })).length).toBeGreaterThan(0)
    expect((await screen.findAllByText('Sul-Americana · 7º–12º', undefined, { timeout: LAZY_TIMEOUT })).length).toBeGreaterThan(0)
    expect((await screen.findAllByText('Meio de tabela · 13º–16º', undefined, { timeout: LAZY_TIMEOUT })).length).toBeGreaterThan(0)
    expect((await screen.findAllByText('Rebaixamento · 17º–20º', undefined, { timeout: LAZY_TIMEOUT })).length).toBeGreaterThan(0)

    await user.click(within(nav).getByRole('link', { name: 'Jogos & Confrontos' }))
    expect(await screen.findByRole('heading', { name: 'Próxima rodada' }, { timeout: LAZY_TIMEOUT })).toBeVisible()
    expect(await screen.findByRole('heading', { name: /Confronto direto|Flamengo × Palmeiras/ }, { timeout: LAZY_TIMEOUT })).toBeVisible()
  })

  it('mostra KPIs executivos da temporada na visão geral', () => {
    renderArchive(<Archive2026 />)

    const kpis = screen.getByRole('region', { name: 'Indicadores da temporada' })
    expect(within(kpis).getByText(`Pontos do líder · ${currentClubs[0]!.club}`)).toBeInTheDocument()
    expect(within(kpis).getByText('Jogos disputados no corte')).toBeInTheDocument()
    expect(within(kpis).getByText('Vagas de Libertadores (1º–6º)')).toBeInTheDocument()
    // No estado terminal o card deixa de anunciar "0 jogos restantes" (leitura
    // alarmante) e passa a confirmar o encerramento com o total disputado.
    const remainingKpiLabel = seasonFacts.seasonState === 'complete'
      ? 'Temporada encerrada'
      : 'Jogos restantes · rodadas + adiados'
    expect(within(kpis).getByText(remainingKpiLabel)).toBeInTheDocument()
    if (seasonFacts.seasonState === 'complete') {
      const terminalKpi = within(kpis).getByText(remainingKpiLabel).closest('.kpi-card')
      expect(terminalKpi).not.toBeNull()
      expect(terminalKpi).toHaveTextContent(`${seasonFacts.playedCount}/${seasonFacts.scheduledCount}`)
    }
    const zoneLegend = screen.getByRole('group', { name: 'Legenda de zonas da classificação' })
    const scenarioNote = screen.getByText(/Linha da Libertadores: 1º–6º \(1º–4º direto; 5º–6º na pré\).*Sul-Americana 7º–12º/)
    expect(scenarioNote).toBeVisible()
    expect(zoneLegend).toHaveAttribute('aria-describedby', scenarioNote.id)
    expect(screen.getByText((_, element) => element?.classList.contains('leader-stat-caption') ?? false)).toHaveTextContent('Classificação derivada do pacote')
    // Prosa de proveniência derivada do metadata da fonte: sem contagem fixa.
    expect(screen.getByText(new RegExp(`classificação calculada dos resultados do pacote; ${escapeRegExp(cbfArchiveProvenance)}`, 'i'))).toBeInTheDocument()
    expect(screen.queryByText('Classificação oficial')).not.toBeInTheDocument()
  })

  it('ordena a classificação por pontos ao clicar no cabeçalho', async () => {
    const user = userEvent.setup()
    renderArchive(<Archive2026 />)

    await user.click(screen.getByRole('button', { name: /^Pts/ }))
    const table = screen.getByRole('region', { name: /Tabela classificatória/ })
    // Numéricas começam descendente: líder primeiro
    expect(within(table).getAllByRole('row')[1]!).toHaveTextContent(currentClubs[0]!.club)
    expect(within(table).getByRole('columnheader', { name: /Pts/ })).toHaveAttribute('aria-sort', 'descending')

    await user.click(screen.getByRole('button', { name: /^Pts/ }))
    // Segundo clique: ascendente (lanterna primeiro)
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent(currentClubs[currentClubs.length - 1]!.club)
    expect(within(table).getByRole('columnheader', { name: /Pts/ })).toHaveAttribute('aria-sort', 'ascending')
  })

  it('mostra os 20 clubes na ordem oficial, com pontos e jogos do snapshot', () => {
    renderArchive(<Archive2026 />)

    // A classificação da Visão Geral (outras abas também têm tabelas no DOM)
    const standingsTable = screen.getByRole('region', { name: /Tabela classificatória/ })
    const rows = within(standingsTable).getAllByRole('row')
    expect(rows).toHaveLength(21)
    const renderedStandings = rows.slice(1).map((row) => {
      const cells = row.querySelectorAll('th, td')
      return [
        cells[0]?.textContent?.trim(),
        row.querySelector('.club-cell-name')?.textContent?.trim(),
        cells[2]?.textContent?.trim(),
        cells[3]?.textContent?.trim(),
      ]
    })
    // Invariante: a tabela renderizada reflete o snapshot derivado dos dados
    expect(renderedStandings).toEqual(currentClubs.map((club) => [
      String(club.position).padStart(2, '0'),
      club.club,
      String(club.points),
      String(club.played),
    ]))
    const sourceSummary = screen.getByRole('region', { name: 'Fonte e horário dos dados' })
    expect(within(sourceSummary).getByText(expectedSourceCopy().cutoffLine)).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`Corte analítico dos resultados: ${cutoffLabel}`))).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`não uma classificação CBF oficial; ${escapeRegExp(cbfArchiveProvenance)}`))).toBeInTheDocument()
    expect(screen.queryByText(/snapshot CBF de 04\/11\/2026 às 13:00/)).not.toBeInTheDocument()
  })

  it('identifica o estado real do pacote em vez de cravar a copy de temporada em andamento', () => {
    renderArchive(<Archive2026 />)

    const sourceSummary = screen.getByRole('region', { name: 'Fonte e horário dos dados' })
    const daysSinceCutoff = updateClock.daysSinceCutoff
    const copy = sourceStripCopy({
      freshness: deriveFreshnessState({ seasonState: seasonFacts.seasonState, daysSinceCutoff }),
      cutoffLabel,
      lastMatchLabel: seasonFacts.lastMatchLabel,
      playedCount: seasonFacts.playedCount,
      scheduledCount: seasonFacts.scheduledCount,
      daysSinceCutoff,
    })

    expect(within(sourceSummary).getByText(copy.badge)).toBeInTheDocument()
    expect(within(sourceSummary).getByText(copy.headline)).toBeInTheDocument()
    expect(within(sourceSummary).getByText(copy.cutoffLine)).toBeInTheDocument()
    expect(within(sourceSummary).getByText(copy.freshnessLabel)).toBeInTheDocument()
    expect(within(sourceSummary).getByText(copy.freshnessValue)).toBeInTheDocument()
    expect(within(sourceSummary).getByText(copy.nextLabel)).toBeInTheDocument()
    expect(within(sourceSummary).getByText(copy.nextValue)).toBeInTheDocument()

    // O pacote terminal da worktree (380/0) não pode anunciar próxima coleta
    // nem sugerir cobertura na data de geração do pacote.
    if (seasonFacts.seasonState === 'complete') {
      const cutoffDay = cutoffLabel.split(' · ')[0]!
      expect(within(sourceSummary).getByText(/Pacote gerado em/)).toBeInTheDocument()
      expect(within(sourceSummary).queryByText(new RegExp(`até ${escapeRegExp(cutoffDay)}`))).not.toBeInTheDocument()
      expect(within(sourceSummary).queryByText(/2 horas/)).not.toBeInTheDocument()
    }
  })

  it('distingue o corte analítico da captura sem cobertura temporal comprovada da artilharia', () => {
    renderArchive(<Archive2026 />)

    const sourceSummary = screen.getByRole('region', { name: 'Fonte e horário dos dados' })
    expect(within(sourceSummary).getByText(expectedSourceCopy().cutoffLine)).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`captura ${scorersCaptureLabel} · ${scorersCaptureRelation}; ${scorersCoverageNote}`))).toBeInTheDocument()
  })

  it('pesquisa a classificação pelo nome do clube', async () => {
    const user = userEvent.setup()
    renderArchive(<Archive2026 />)

    await user.type(screen.getByRole('searchbox', { name: 'Buscar clube na classificação' }), 'vasco')

    expect(screen.getByRole('row', { name: /Vasco da Gama SAF/ })).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /Flamengo/ })).not.toBeInTheDocument()
    expect(screen.getByText('1 clube encontrado')).toBeInTheDocument()
  })

  it('filtra a lista de clubes por zona de rebaixamento', async () => {
    const user = userEvent.setup()
    renderArchive(<Archive2026 />)

    await user.click(screen.getByRole('button', { name: 'Série B' }))

    const clubList = screen.getByRole('list', { name: 'Clubes filtrados por zona' })
    // Invariante: sempre os quatro últimos do snapshot
    const relegated = currentClubs.filter((club) => club.position >= 17)
    expect(within(clubList).getAllByRole('listitem')).toHaveLength(4)
    for (const club of relegated) {
      expect(within(clubList).getByText(club.club)).toBeInTheDocument()
    }
    expect(within(clubList).queryByText(currentClubs[0]!.club)).not.toBeInTheDocument()
  })

  it('artilharia derivada da fonte: primeira página ordenada, empates preservados e fonte declarada', () => {
    renderArchive(<Archive2026 />)

    const topScorers = screen.getByRole('list', { name: 'Artilharia' })
    // Ordenação estrita por gols descendente nos itens renderizados
    const goalCounts = [...topScorers.querySelectorAll('.goal-count strong')].map((element) => Number(element.textContent))
    expect(goalCounts.length).toBe(20)
    expect([...topScorers.querySelectorAll('.scorer-info strong')].map((element) => element.textContent)).toEqual(
      scorers.slice(0, 20).map((scorer) => scorer.name),
    )
    for (let index = 1; index < goalCounts.length; index += 1) {
      expect(goalCounts[index - 1]).toBeGreaterThanOrEqual(goalCounts[index]!)
    }
    // Líder na 1ª posição com o máximo do dataset
    expect(within(topScorers).getAllByText('1º')[0]).toBeInTheDocument()
    // Empates derivados: o primeiro grupo de gols repetidos exibe a MESMA
    // posição para todos os seus membros (sem exclusão ordinal)
    const firstTie = scorers.findIndex((scorer, index) => index > 0 && scorer.goals === scorers[index - 1]!.goals)
    if (firstTie > 0) {
      const tiedGoals = scorers[firstTie]!.goals
      const tiedCount = scorers.filter((scorer) => scorer.goals === tiedGoals).length
      const tiedPosition = scorers[firstTie]!.position
      expect(within(topScorers).getAllByText(tiedPosition)).toHaveLength(tiedCount)
    }
    const scorersPanel = screen.getByRole('region', { name: 'Artilharia' })
    expect(within(scorersPanel).getByText(new RegExp(escapeRegExp(SCORERS_SOURCE.name)))).toBeInTheDocument()
    expect(within(scorersPanel).getByText(new RegExp(scorersCoverageNote))).toBeInTheDocument()
  })

  it('separa classificação derivada, artilharia pós-corte e data programada do registro do evento', async () => {
    const user = userEvent.setup()
    renderArchive(<Archive2026 />)

    expect(screen.getByText(/Classificação calculada dos resultados do pacote/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Classificação oficial/ })).not.toBeInTheDocument()
    expect(screen.getByText(/não representa a artilharia no corte/)).toBeInTheDocument()

    await user.click(within(screen.getByRole('navigation', { name: 'Navegação principal' })).getByRole('link', { name: 'Jogos & Confrontos' }))
    expect(await screen.findByRole('columnheader', { name: 'Data/hora na fonte' }, { timeout: LAZY_TIMEOUT })).toBeInTheDocument()
    // A nota visível mantém só o que o painel mostra; o detalhe fica no disclosure.
    expect(await screen.findByText(/Todos os .* resultados até o corte analítico/, undefined, { timeout: LAZY_TIMEOUT })).toBeVisible()
    const eventDateDetails = screen.getByText('Fuso, programação CBF e referência de cada linha').closest('details')!
    expect(eventDateDetails).not.toHaveAttribute('open')
    // Ref, rodada e kickoff da nota vêm do pacote: nada de data fixa.
    const cbfFixture = cbfOfficialSchedule.find(([, , home, away]) => home === 'chapecoense' && away === 'mirassol')!
    const espnRecord = currentSeasonResults.find((match) => match.home === 'chapecoense' && match.away === 'mirassol')!
    expect(eventDateDetails.textContent).toContain(`REF ${cbfFixture[0]}`)
    expect(eventDateDetails.textContent).toContain(`rodada ${cbfFixture[1]}`)
    expect(eventDateDetails.textContent).toContain(espnRecord.kickoff)
    expect(eventDateDetails.textContent).toContain('não confirma o kickoff oficial')

    const tiebreakNote = screen.getByText(/O desempate simulado \(não é classificação oficial\)/)
    expect(tiebreakNote.textContent).toContain('nem aplicação integral do Art. 15')

    await user.click(within(screen.getByRole('navigation', { name: 'Navegação principal' })).getByRole('link', { name: 'Metodologia & Auditoria' }))
    expect(await screen.findByRole('heading', { name: 'CBF (HTML de classificação arquivado)' }, { timeout: LAZY_TIMEOUT })).toBeInTheDocument()
    expect(await screen.findByText(new RegExp(`Exibe ${escapeRegExp(CURRENT_SEASON_SOURCE.cbfStandings.displayedTimestamp)} \\(fuso e significado não declarados\\)`), undefined, { timeout: LAZY_TIMEOUT })).toBeInTheDocument()
  })

  it('pagina todos os atletas sem alterar ordem, posições ou perder/duplicar atletas', async () => {
    const user = userEvent.setup()
    renderArchive(<Archive2026 />)

    const scorersPanel = screen.getByRole('region', { name: 'Artilharia' })
    const scorerList = within(scorersPanel).getByRole('list', { name: 'Artilharia' })
    const pagination = within(scorersPanel).getByRole('navigation', { name: 'Paginação da artilharia' })
    const next = within(scorersPanel).getByRole('button', { name: 'Próxima página da artilharia' })
    const previous = within(scorersPanel).getByRole('button', { name: 'Página anterior da artilharia' })
    // Tamanho da página vem da própria UI (primeira página renderizada) e o
    // total vem do pacote: nada de cravar contagem que muda a cada coleta.
    const perPage = scorerList.querySelectorAll('.scorer-item').length
    const pageCount = Math.ceil(scorers.length / perPage)
    const renderedScorers = (): Array<{ name: string; club: string; position: string; goals: number }> =>
      [...scorerList.querySelectorAll('.scorer-item')].map((item) => ({
        name: item.querySelector('.scorer-info strong')?.textContent ?? '',
        club: item.querySelector('.scorer-info small')?.textContent ?? '',
        position: item.querySelector('.scorer-rank')?.textContent ?? '',
        goals: Number(item.querySelector('.goal-count strong')?.textContent),
      }))
    const renderedIdentities: string[] = []

    expect(scorers2026.length).toBeGreaterThan(0)
    expect(scorers).toHaveLength(scorers2026.length)
    expect(perPage).toBeGreaterThanOrEqual(5)
    expect(pageCount).toBeGreaterThan(1)
    expect(pagination).toHaveTextContent(`1–${Math.min(perPage, scorers.length)} de ${scorers.length}`)
    expect(pagination).toHaveTextContent(`Página 1 de ${pageCount}`)
    expect(pagination.querySelector('[aria-live="polite"]')).toHaveAttribute('aria-atomic', 'true')
    expect(previous).toBeDisabled()

    for (let page = 0; page < pageCount; page += 1) {
      const start = page * perPage
      const end = Math.min(start + perPage, scorers.length)
      const expectedPage = scorers.slice(start, end)

      expect(pagination).toHaveTextContent(`${start + 1}–${end} de ${scorers.length}`)
      expect(pagination).toHaveTextContent(`Página ${page + 1} de ${pageCount}`)
      expect(renderedScorers()).toEqual(expectedPage.map(({ name, club, position, goals }) => ({ name, club, position, goals })))
      renderedIdentities.push(...renderedScorers().map(({ name, club }) => `${name}\u0000${club}`))

      if (page < pageCount - 1) {
        if (page === 0) {
          next.focus()
          await user.keyboard('{Enter}')
        } else {
          await user.click(next)
        }
        expect(previous).toBeEnabled()
      }
    }

    const lastPageStart = (pageCount - 1) * perPage
    expect(pagination).toHaveTextContent(`${lastPageStart + 1}–${scorers.length} de ${scorers.length}`)
    expect(pagination).toHaveTextContent(`Página ${pageCount} de ${pageCount}`)
    expect(scorerList.querySelectorAll('.scorer-item')).toHaveLength(scorers.length - lastPageStart)
    expect(next).toBeDisabled()
    expect(renderedIdentities).toEqual(scorers.map(({ name, club }) => `${name}\u0000${club}`))
    expect(new Set(renderedIdentities).size).toBe(scorers.length)

    previous.focus()
    await user.keyboard('{Enter}')
    const previousPageStart = (pageCount - 2) * perPage
    expect(pagination).toHaveTextContent(`${previousPageStart + 1}–${previousPageStart + perPage} de ${scorers.length}`)
    expect(pagination).toHaveTextContent(`Página ${pageCount - 1} de ${pageCount}`)
    expect(next).toBeEnabled()
  })

  it('integra o link do Painel 2027 à barra alinhada e condensa o header ao rolar', () => {
    const { container } = renderArchive(<Archive2026 />)

    const switchLink = screen.getByRole('link', { name: 'Painel 2027' })
    expect(switchLink).toHaveAttribute('href', '/')
    expect(switchLink.closest('.season-switch-bar')).not.toBeNull()
    expect(switchLink.closest('.season-switch-bar')?.closest('main')).not.toBeNull()
    expect(screen.getByText(/Arquivo histórico · Temporada 2026 encerrada/)).toBeInTheDocument()
    expect(container.querySelector('.leader-watermark')).toBeNull()

    const header = container.querySelector('.site-header')!
    expect(header).not.toBeNull()
    expect(header.classList.contains('is-condensed')).toBe(false)
    Object.defineProperty(window, 'scrollY', { value: 100, configurable: true })
    try {
      fireEvent.scroll(window)
      expect(header.classList.contains('is-condensed')).toBe(true)
    } finally {
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
      fireEvent.scroll(window)
    }
  })

  it('identifica as fontes oficiais e a conferência secundária', () => {
    renderArchive(<Archive2026 />)

    for (const cbfLink of screen.getAllByRole('link', { name: /CBF/ })) {
      expect(cbfLink).toHaveAttribute(
        'href',
        'https://www.cbf.com.br/futebol-brasileiro/tabelas/campeonato-brasileiro/serie-a/2026',
      )
    }
    expect(screen.getByRole('link', { name: /ESPN · Consulta externa/ })).toHaveAttribute(
      'href',
      'https://www.espn.com.br/futebol/estatisticas/_/liga/BRA.1/vista/gols',
    )
  })
})
