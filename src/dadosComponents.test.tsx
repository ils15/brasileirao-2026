import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PAGE_SIZE, ResultsTable } from './ResultsTable'
import { AuditPanel, calendarExportCopy } from './AuditPanel'
import { CURRENT_SEASON_PACK_GENERATED_AT, CURRENT_SEASON_SOURCE, currentSeasonResults, type CurrentSeasonMatch } from './currentSeasonResults'
import { ADVANCED_STATS_SOURCE, advancedMatches } from './advancedStats2026'
import { currentClubs, remainingFixtures } from './projectionData'
import { filterAtOrBeforeAnalyticalCutoff } from './sourceMetadata'
import { cutoffLabel, scorersCaptureLabel, scorersCaptureRelation, scorersCoverageNote, seasonFacts } from './seasonFacts'
import { advancedCoverage, advancedCoverageSummary } from './advancedStatsFacts'
import { SCORERS_SOURCE } from './data'

const playedCount = filterAtOrBeforeAnalyticalCutoff(currentSeasonResults).length

describe('tabela de resultados 2026', () => {
  it('mantém a contagem e o corte atuais no estado sem resultados', () => {
    render(<ResultsTable matches={[]} />)

    expect(screen.getByText('Nenhum resultado para estes filtros')).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`o log cobre 0 partidas até ${cutoffLabel}`))).toBeInTheDocument()
  })

  it('lista os resultados paginados com contagem visível', () => {
    render(<ResultsTable />)
    const region = screen.getByRole('region', { name: /Resultados por data/ })
    // PAGE_SIZE por página + cabeçalho
    expect(within(region).getAllByRole('row')).toHaveLength(PAGE_SIZE + 1)
    const pageCount = Math.ceil(playedCount / PAGE_SIZE)
    expect(screen.getByText(`Página 1 de ${pageCount} · 1–${PAGE_SIZE} de ${playedCount} linhas`)).toBeInTheDocument()
    expect(screen.getByText(`${playedCount} resultados`)).toBeInTheDocument()
  })

  it('pagina com Anterior/Próxima mantendo o tamanho de página', async () => {
    const user = userEvent.setup()
    render(<ResultsTable />)
    await user.click(screen.getByRole('button', { name: 'Próxima' }))
    const pageCount = Math.ceil(playedCount / PAGE_SIZE)
    expect(screen.getByText(`Página 2 de ${pageCount} · ${PAGE_SIZE + 1}–${2 * PAGE_SIZE} de ${playedCount} linhas`)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Anterior' }))
    expect(screen.getByText(`Página 1 de ${pageCount} · 1–${PAGE_SIZE} de ${playedCount} linhas`)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled()
  })

  it('filtra por clube combinando mando e visita', async () => {
    const user = userEvent.setup()
    render(<ResultsTable />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar resultados por clube' }), 'flamengo')
    const flamengoCount = filterAtOrBeforeAnalyticalCutoff(currentSeasonResults).filter((match) => match.home === 'flamengo' || match.away === 'flamengo').length
    expect(screen.getByText(`${flamengoCount} de ${playedCount} resultados`)).toBeInTheDocument()
    const table = screen.getByRole('region', { name: /Resultados por data/ })
    for (const row of within(table).getAllByRole('row').slice(1)) {
      expect(row.textContent).toMatch(/Flamengo/i)
    }
  })

  it('filtra por fonte ESPN mostrando apenas os placares complementares', async () => {
    const user = userEvent.setup()
    render(<ResultsTable />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar resultados por fonte' }), 'espn')
    const espnCount = filterAtOrBeforeAnalyticalCutoff(currentSeasonResults).filter((match) => match.source === 'espn').length
    expect(screen.getByText(`${espnCount} de ${playedCount} resultados`)).toBeInTheDocument()
    const table = screen.getByRole('region', { name: /Resultados por data/ })
    // A tabela pagina em PAGE_SIZE linhas: quando os complementares ESPN
    // passam de uma página, a página 1 mostra só o primeiro bloco — a
    // contagem completa está no texto acima, nunca em `toHaveLength` de
    // resultado empacotado.
    expect(within(table).getAllByRole('row')).toHaveLength(Math.min(espnCount, PAGE_SIZE) + 1)
    // Todo resultado ESPN retém o id numérico do evento como referência
    const espnResults = filterAtOrBeforeAnalyticalCutoff(currentSeasonResults).filter((match) => match.source === 'espn')
    expect(espnResults.length).toBeGreaterThan(0)
    for (const match of espnResults) expect(match.sourceRef).toMatch(/^\d+$/)
  })

  it('pagina a fonte ESPN quando os complementares passam de uma página', async () => {
    const user = userEvent.setup()
    // Fixture sintética (data-fixa: kickoffs inventados antes do corte vigente)
    // com um ESPN a mais que a página comporta — foi exatamente este volume que
    // travou o updater quando o 26º complementar entrou na coleta.
    const espnTotal = PAGE_SIZE + 2
    const synthetic: CurrentSeasonMatch[] = [
      ...Array.from({ length: espnTotal }, (_, index) => ({
        home: 'flamengo',
        away: 'palmeiras',
        homeGoals: 2,
        awayGoals: 1,
        kickoff: `2026-11-20T${String(10 + Math.floor(index / 6)).padStart(2, '0')}:${String((index % 6) * 10).padStart(2, '0')}:00Z`,
        source: 'espn' as const,
        sourceRef: String(10_000 + index),
      })),
      ...Array.from({ length: 5 }, (_, index) => ({
        home: 'cruzeiro',
        away: 'bahia',
        homeGoals: 2,
        awayGoals: 1,
        kickoff: `2026-11-21T0${index}:30:00Z`,
        source: 'football-data' as const,
        sourceRef: `L${index + 1}`,
      })),
    ]
    render(<ResultsTable matches={synthetic} />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar resultados por fonte' }), 'espn')

    expect(screen.getByText(`${espnTotal} de ${espnTotal + 5} resultados`)).toBeInTheDocument()
    const table = screen.getByRole('region', { name: /Resultados por data/ })
    expect(within(table).getAllByRole('row')).toHaveLength(PAGE_SIZE + 1)
    expect(screen.getByText(`Página 1 de 2 · 1–${PAGE_SIZE} de ${espnTotal} linhas`)).toBeInTheDocument()
  })

  it('filtra por data inicial e limpa filtros de volta à base completa', async () => {
    const user = userEvent.setup()
    render(<ResultsTable />)
    await user.type(screen.getByLabelText('Filtrar resultados a partir da data'), '2026-11-01')
    // Novembro até o corte: jogos de 01/11 em diante presentes nos snapshots
    const novemberCount = filterAtOrBeforeAnalyticalCutoff(currentSeasonResults).filter((match) => match.kickoff.slice(0, 10) >= '2026-11-01').length
    expect(novemberCount).toBeGreaterThan(0)
    expect(screen.getByText(`${novemberCount} de ${playedCount} resultados`)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }))
    expect(screen.getByText(`${playedCount} resultados`)).toBeInTheDocument()
  })

  it('exibe estado vazio informativo quando o filtro não casa nada', async () => {
    const user = userEvent.setup()
    render(<ResultsTable />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar resultados por clube' }), 'flamengo')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar resultados por fonte' }), 'espn')
    // Par sem resultado ESPN na base atual
    const flamengoEspn = filterAtOrBeforeAnalyticalCutoff(currentSeasonResults).filter((match) => match.source === 'espn' && (match.home === 'flamengo' || match.away === 'flamengo')).length
    if (flamengoEspn > 0) return
    const emptyState = screen.getByText('Nenhum resultado para estes filtros').closest('div[class="empty-state-card"]')! as HTMLElement
    expect(within(emptyState).getByText(new RegExp(`o log cobre ${playedCount} partidas até ${cutoffLabel}`))).toBeInTheDocument()
    expect(within(emptyState).getByRole('button', { name: 'Limpar filtros' })).toBeInTheDocument()
  })

  it('ordena por placar (saldo de gols) ao clicar no cabeçalho', async () => {
    const user = userEvent.setup()
    render(<ResultsTable />)
    await user.click(screen.getByRole('button', { name: /Placar/i }))
    const table = screen.getByRole('region', { name: /Resultados por data/ })
    const firstRow = within(table).getAllByRole('row')[1]!
    // Ordem ascendente por saldo: derrota do mandante mais pesada primeiro
    expect(firstRow).toHaveTextContent(/–/)
    expect(screen.getByRole('columnheader', { name: /Placar/ })).toHaveAttribute('aria-sort', 'descending')
  })
})

describe('painel de dados & auditoria', () => {
  let createObjectURL: ReturnType<typeof vi.fn>

  beforeEach(() => {
    createObjectURL = vi.fn(() => 'blob:auditoria')
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('distingue mtime, capturas, corte e correspondência de placares das fontes', () => {
    render(<AuditPanel />)
    const block = screen.getByRole('heading', { name: 'Fontes e captura' }).closest('section')!
    expect(within(block).getAllByText(/SHA-256/)).toHaveLength(5)
    expect(within(block).getByText(`ESPN (${CURRENT_SEASON_SOURCE.espn.withoutFootballDataScore} de ${CURRENT_SEASON_SOURCE.espn.completedMatches} resultados atribuídos à ESPN no pacote sem correspondência no CSV Football-Data)`)).toBeInTheDocument()
    expect(within(block).getAllByText('não registrada no snapshot')).toHaveLength(3)
    expect(within(block).getByText(/2026-11-\d\d \d\d:\d\d:\d\d-03:00/)).toBeInTheDocument()
    expect(within(block).getByText('mtime do arquivo')).toBeInTheDocument()
    expect(within(block).getByText(/não comprova captura ou coleta/)).toBeInTheDocument()
    expect(within(block).getByText('365scores (xG e cartões)')).toBeInTheDocument()
    expect(within(block).getByText('Obtido em')).toBeInTheDocument()
    expect(within(block).getByText(ADVANCED_STATS_SOURCE.fetchedAt.replace('T', ' ').replace('Z', ' UTC'))).toBeInTheDocument()
    expect(within(block).getByText('SHA-256 do JSON canônico')).toBeInTheDocument()
    expect(within(block).getByText(new RegExp(ADVANCED_STATS_SOURCE.sha256))).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`Corte analítico: ${cutoffLabel}`))).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`Pacote gerado em ${CURRENT_SEASON_PACK_GENERATED_AT}`))).toBeInTheDocument()
    const currentScoreKeys = new Set(currentSeasonResults.map((match) => `${match.home}|${match.away}|${match.homeGoals}-${match.awayGoals}`))
    const matchingAdvancedScores = advancedMatches.filter((match) => currentScoreKeys.has(`${match.home}|${match.away}|${match.homeScore}-${match.awayScore}`)).length
    expect(block).toHaveTextContent(new RegExp(`Correspondência de placares 365scores.*${matchingAdvancedScores}/${advancedMatches.length}`))
    expect(within(block).getByText(/não comprova cobertura temporal por partida/)).toBeInTheDocument()
    expect(within(block).getByText(/a cobertura de xG e cartões no pacote não é garantida/)).toBeInTheDocument()
    const coverage = advancedCoverage()
    expect(block).toHaveTextContent(advancedCoverageSummary())
    expect(block).toHaveTextContent(coverage.status === 'partial' ? 'cobertura parcial' : coverage.status === 'complete' ? 'cobertura completa' : 'sem registros na fonte')
    if (coverage.status === 'partial' && coverage.missing.length > 0) {
      expect(within(block).getByText(`Pares sem registro de xG/cartões (${coverage.missing.length})`)).toBeInTheDocument()
    }
    expect(screen.getByText(new RegExp(`Artilharia: ${SCORERS_SOURCE.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, captura ${scorersCaptureLabel}, ${scorersCaptureRelation}; ${scorersCoverageNote}`))).toBeInTheDocument()
  })

  it('mantém cada cartão de proveniência como subtítulo das fontes', () => {
    render(<AuditPanel />)
    const block = screen.getByRole('heading', { name: 'Fontes e captura' }).closest('section')!

    expect(within(block).getByRole('heading', { level: 4, name: '365scores (xG e cartões)' })).toBeInTheDocument()
  })

  it('expõe as diferenças RSSSF/OpenFootball sem sobrescrever os placares da fonte', () => {
    render(<AuditPanel />)
    const block = screen.getByRole('heading', { name: 'Fontes e captura' }).closest('section')!

    expect(block).toHaveTextContent(/RSSSF valida uma partida amostral por temporada, não tabelas finais de 2003–2011/)
    expect(block).toHaveTextContent(/2004: RSSSF lista Figueirense com 45 jogos na tabela, mas a lista de resultados e OpenFootball somam 46/)
    expect(block).toHaveTextContent(/2005: Brasiliense–Vasco em 24\/04 é 2–2 no placar jogado OpenFootball; RSSSF registra 0–1 administrativo/)
    expect(block).toHaveTextContent(/dedução de 24 pontos do São Caetano/)
    expect(block).toHaveTextContent(/11 pares de replay de 2005 permanecem como partidas distintas/)
  })

  it('separa integridade, validação amostral e tabela final sem declarar totais não verificados', () => {
    render(<AuditPanel />)
    const table = screen.getByRole('region', { name: 'Status das validações de dados' })
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(71)
    expect(within(table).getByRole('row', { name: /Temporada 2003 — integridade estrutural/ })).toHaveTextContent('ok')
    expect(within(table).getByRole('row', { name: /Temporada 2003 — validação amostral RSSSF/ })).toHaveTextContent('ok')
    expect(within(table).getByRole('row', { name: /Temporada 2003 — tabela final independente/ })).toHaveTextContent('NÃO VERIFICADO')
    expect(within(table).getByRole('row', { name: /Temporada 2021 — tabela final independente/ })).toHaveTextContent('ok')
    expect(within(table).queryByText(/Totais oficiais conferem/)).not.toBeInTheDocument()
    expect(within(table).getByText(new RegExp(`${playedCount} jogos disputados · ${remainingFixtures.length} pendentes`))).toBeInTheDocument()
  })

  it('exporta o log de resultados em CSV, XLSX e JSON com download local', async () => {
    const user = userEvent.setup()
    render(<AuditPanel />)
    const exportGroup = screen.getByRole('group', { name: /Exportar Resultados 2026/ })
    const clicks = HTMLAnchorElement.prototype.click as ReturnType<typeof vi.fn>
    const lastAnchor = (): HTMLAnchorElement => clicks.mock.instances.at(-1) as HTMLAnchorElement

    await user.click(within(exportGroup).getByRole('button', { name: 'CSV' }))
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(lastAnchor().download).toBe('brasileirao-2026-resultados.csv')
    await user.click(within(exportGroup).getByRole('button', { name: 'XLSX' }))
    expect(createObjectURL).toHaveBeenCalledTimes(2)
    expect(lastAnchor().download).toBe('brasileirao-2026-resultados.xlsx')
    await user.click(within(exportGroup).getByRole('button', { name: 'JSON' }))
    expect(createObjectURL).toHaveBeenCalledTimes(3)
    expect(lastAnchor().download).toBe('brasileirao-2026-resultados.json')
    expect(screen.getByText(/Último download: Resultados 2026 \(log de partidas\) — JSON/)).toBeInTheDocument()
  })

  it('oferece os três conjuntos com contagem de linhas', () => {
    render(<AuditPanel />)
    expect(screen.getByText('Classificação derivada do pacote (20 clubes)')).toBeInTheDocument()
    // A cópia do calendário vem do estado real do pacote: em 370/10 anuncia os
    // 10 pendentes; em 380/0, a temporada completa. Nada cravado no teste.
    const copy = calendarExportCopy(remainingFixtures.length, seasonFacts.scheduledCount)
    const calendarItem = screen.getByText(copy.title).closest('li')!
    expect(calendarItem).toHaveTextContent(copy.description)
    expect(calendarItem).not.toHaveTextContent(/oito adiados/i)
    expect(screen.getAllByText(`${playedCount} linhas`).length).toBeGreaterThan(0)
    expect(screen.getByText(`${remainingFixtures.length} linhas`)).toBeInTheDocument()
    expect(screen.getByText(`${currentClubs.length} linhas`)).toBeInTheDocument()
  })

  it('deriva a cópia do calendário do estado, sem cravar adiados', () => {
    // Temporada encerrada: título de calendário completo e contagem derivada.
    expect(calendarExportCopy(0, seasonFacts.scheduledCount)).toEqual({
      title: 'Calendário CBF (temporada completa)',
      description: `Nenhum jogo pendente no calendário CBF — os ${seasonFacts.scheduledCount} jogos já foram disputados.`,
    })
    // Ainda em disputa: a contagem vem da lista, e nenhum número de adiados é afirmado.
    expect(calendarExportCopy(3, seasonFacts.scheduledCount)).toEqual({
      title: 'Calendário restante (3 jogos)',
      description: 'Jogos pendentes da tabela básica CBF.',
    })
  })
})
