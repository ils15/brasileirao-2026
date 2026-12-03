import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BrowserRouter, MemoryRouter } from 'react-router-dom'
import type { ReactElement } from 'react'
import snapshotJson from '../public/projecoes.json?raw'
import { ProjectionPanel } from './ProjectionSection'
import { deriveProjectionResult, runProjection, runProjectionRaw } from './projection'
import { densePendingFixtures } from './fixtureSamples'
import { resolveLibertadoresZones, scenarioFromKey } from './projectionConfig'
import { EXPECTED_SIMULATION_COUNT } from './ProjectionContext'
import { parseProjectionsSnapshot } from './projectionsSnapshot'
import { seasonFacts } from './seasonFacts'

const percentFormat = new Intl.NumberFormat('pt-BR', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** ProjectionPanel consome `useSearchParams` (?vista=): todo render precisa de router. */
function renderWithRouter(ui: ReactElement): ReturnType<typeof render> {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

/**
 * Menor chave de cenário que produz a linha G-n — a mesma busca canônica que o
 * componente usa no dropdown, para o teste não cravar o bitmask.
 */
function scenarioKeyForLine(line: number): number {
  for (let key = 0; key < 16; key += 1) {
    if (resolveLibertadoresZones(scenarioFromKey(key)).libertadoresTo === line) return key
  }
  throw new Error(`Nenhum cenário produz a linha G-${line}`)
}

/** Soma crua de `positionCounts` numa faixa fechada de posições (1º–20º). */
function countInRange(positions: readonly number[], from: number, to: number): number {
  let total = 0
  for (let position = from; position <= to; position += 1) total += positions[position] ?? 0
  return total
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('painel de projeções', () => {
  // O primeiro teste do arquivo paga o cold start dos backtests cacheados
  // (5 temporadas × 5.000 simulações); runners de CI mais lentos passam de 5s.
  it('apresenta probabilidades por clube, distribuições de pontuação exata e as limitações do modelo', { timeout: 30_000 }, async () => {
    const user = userEvent.setup()
    const result = runProjection({ simulations: 8, seed: 123 })
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    expect(screen.getByRole('heading', { name: 'O que ainda pode acontecer' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Projeção concluída')
    // Guia de leitura e duas tabelas com perguntas claras
    expect(screen.getByText(/Em que zona o clube pode terminar\?/)).toBeInTheDocument()
    expect(screen.getByText(/Quantos pontos o clube deve fazer\?/)).toBeInTheDocument()
    const scenarioNote = screen.getByText('Cenário ativo:').closest('p')!
    expect(scenarioNote).toHaveTextContent(/Libertadores 1º–6º \(1º–4º direto; 5º–6º na pré\).*6 vagas pela tabela/i)
    const regulationNote = screen.getByText('Regulamento:').closest('p')!
    expect(regulationNote).toHaveTextContent(/Art\. 7.*seis clubes seguintes que não estejam na Libertadores \(7º–12º neste cenário\)/i)
    expect(regulationNote).toHaveTextContent(/redistribuição depende das regras aplicáveis e da sobreposição de classificados/i)
    expect(screen.getByText(/Sul-Americana 7º–12º: seis melhores não classificados à Libertadores/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'REC CBF 2026 (Art. 7)' }).getAttribute('href')).toContain('REC_Brasileiro_SA_rie_A_2026')
    const zones = screen.getByRole('region', { name: /Zonas possíveis por clube/ })
    expect(within(zones).getByRole('row', { name: /Flamengo/ })).toBeInTheDocument()
    expect(within(zones).getAllByRole('row')).toHaveLength(21)
    // Barra empilhada de 5 zonas por linha
    expect(within(zones).getAllByRole('img', { name: /Cenários de/ })).toHaveLength(20)
    const firstClubBar = within(zones).getByRole('img', { name: /Cenários de Flamengo/ })
    expect(firstClubBar).toHaveAccessibleName(/Campeão .*Libertadores direto 2º–4º .*Libertadores pré 5º–6º/)
    const barLegend = screen.getByRole('group', { name: 'Legenda das barras de zonas' })
    expect(within(barLegend).getByText('Libertadores direto 2º–4º')).toBeVisible()
    expect(within(barLegend).getByText('Libertadores pré 5º–6º')).toBeVisible()
    const pointsTable = screen.getByRole('region', { name: /Pontos finais projetados por clube/ })
    expect(within(pointsTable).getAllByRole('row')).toHaveLength(21)
    expect(screen.getByText(/Não são odds nem recomendação de apostas/)).toBeInTheDocument()
    // Sub-abas: Por clube ativa; Por pontuação montado mas oculto
    expect(screen.getByRole('tab', { name: 'Por clube' })).toHaveAttribute('aria-selected', 'true')
    expect(document.getElementById('analise-por-pontuacao')!.hidden).toBe(true)

    await user.click(screen.getByRole('tab', { name: 'Por pontuação' }))
    expect(document.getElementById('analise-por-pontuacao')!.hidden).toBe(false)
    expect(document.getElementById('analise-por-clube')!.hidden).toBe(true)
    // Gráfico discreto de pontuação exata foi removido; o painel mágico é a única leitura por pontuação
    expect(screen.queryByText(/Pontuação exata dado resultado final/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Gráfico discreto/)).not.toBeInTheDocument()

    // Pontuação mágica: linhas do destino + tabela de rebaixamento por pontuação
    expect(screen.getByRole('heading', { name: /A pontuação mágica: quantos pontos bastam\?/ })).toBeInTheDocument()
    expect(screen.getByText(/Sem Série B é o mais provável/)).toBeInTheDocument()
    expect(screen.getByText(/Sem Série B praticamente garantido/)).toBeInTheDocument()
    expect(screen.getByText(/rebaixado para a Série B praticamente garantido/i)).toBeInTheDocument()
    // Seletor de destino: trocar para Título muda os KPIs
    expect(screen.getByRole('group', { name: 'Destino para a pontuação mágica' })).toBeInTheDocument()
    const magicTable = screen.getByRole('region', { name: /Chance de ser rebaixado para a Série B por pontuação exata/ })
    // Toda linha tem barra, inclusive nos extremos; o percentual aparece uma
    // vez por faixa e o IC, nas faixas de um ponto, só é omitido quando repete
    // o último IC exibido.
    const dataRows = within(magicTable).getAllByRole('row').slice(1)
    expect(dataRows.length).toBeGreaterThan(0)
    for (const row of dataRows) {
      expect(row.querySelector('.magic-bar')).not.toBeNull()
    }
    // Sem selos por linha: nenhum destino é rotulado como saturado ou
    // “impossível”; a barra e o rótulo acessível continuam em todas as linhas.
    expect(within(magicTable).queryAllByText('impossível')).toHaveLength(0)
    expect(within(magicTable).queryAllByText('Rebaixado para a Série B')).toHaveLength(0)
    // A tabela exibe SOMENTE a estatística do destino selecionado
    expect(within(magicTable).getByRole('columnheader', { name: /Chance de ser rebaixado para a Série B/ })).toBeInTheDocument()
    expect(within(magicTable).queryByRole('columnheader', { name: /^Título/ })).not.toBeInTheDocument()
  })

  it('com zero jogos pendentes anuncia a temporada encerrada e mantém a curva finita', { timeout: 30_000 }, async () => {
    const user = userEvent.setup()
    // Estado terminal injetado explicitamente: este teste não depende de o
    // pacote estar 370/10 ou 380/0. O que se prova é a leitura da UI com
    // `seasonFinished` e uma curva sem NaN/lista vazia.
    const result = runProjection({ simulations: 8, seed: 123 })
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} seasonFinished />)

    expect(screen.getByText(/Temporada encerrada — as probabilidades refletem o resultado final\./)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'O que ainda pode acontecer' })).toBeInTheDocument()
    // A meta não destaca "0 jogos restantes": no estado terminal ela lê o
    // calendário completo.
    const meta = screen.getByLabelText('Parâmetros da projeção')
    expect(meta).toHaveTextContent(`${seasonFacts.scheduledCount} jogos disputados`)
    expect(meta).not.toHaveTextContent('0 jogos restantes')

    await user.click(screen.getByRole('tab', { name: 'Por pontuação' }))
    const table = screen.getByRole('region', { name: /Chance de ser rebaixado para a Série B por pontuação exata/ })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      const bar = row.querySelector('[role="img"]')
      expect(bar).not.toBeNull()
      expect(bar!.getAttribute('aria-label')).not.toContain('NaN')
    }
    expect(document.body.textContent).not.toContain('NaN')
  })

  it('colapsa pontuações consecutivas de mesmo valor exibido em uma faixa com uma barra', { timeout: 30_000 }, async () => {
    const user = userEvent.setup()
    // A curva precisa de jogos pendentes para ter faixas parciais: a amostra
    // injetada isola o comportamento de renderização do estado do pacote.
    const result = runProjection({ simulations: 8, seed: 123, fixtures: densePendingFixtures })
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} seasonFinished={false} />)

    await user.click(screen.getByRole('tab', { name: 'Por pontuação' }))

    const valueOf = (row: HTMLElement): HTMLElement => row.querySelector<HTMLElement>('td.games-cell')!
    const pointsOf = (row: HTMLElement): string => row.querySelector('th')?.textContent ?? ''

    // Rebaixamento: pontuações consecutivas com o mesmo valor exibido colapsam
    // numa faixa só. O rótulo vem da própria tabela — os pontos mudam a cada
    // rodada, então nada de cravar "22–27" aqui.
    const relegationTable = screen.getByRole('region', { name: /Chance de ser rebaixado para a Série B por pontuação exata/ })
    const relegationRows = within(relegationTable).getAllByRole('row').slice(1)
    const rowData = relegationRows.map((row) => {
      const label = pointsOf(row)
      const [from, to = from] = label.split('–')
      return { row, label, from: Number(from), to: Number(to), value: valueOf(row).textContent?.trim() ?? '' }
    })
    // Faixas em ordem crescente e sem sobreposição: uma pontuação pertence a
    // exatamente uma linha (colapsada ou isolada).
    for (let index = 1; index < rowData.length; index += 1) {
      expect(rowData[index]!.from).toBeGreaterThan(rowData[index - 1]!.to)
    }
    // Uma barra por faixa, com o intervalo no nome acessível.
    for (const row of relegationRows) expect(row.querySelectorAll('.magic-bar')).toHaveLength(1)
    // 100,00% colapsa numa faixa (ou num ponto só, se ainda não houver duas
    // pontuações certas) e é anunciado com o próprio intervalo.
    const certain = rowData.filter(({ value }) => value === '100,00%')
    expect(certain.length).toBeGreaterThan(0)
    for (const { row, label, from, to } of certain) {
      expect(label.includes('–')).toBe(to > from)
      // Faixa colapsada não exibe IC (pode variar entre os pontos); ponto
      // isolado exibe IC 95% (ou declara que não há intervalo).
      const interval = to > from
        ? 'intervalo de confiança não exibido porque pode variar entre os pontos'
        : '(?:IC 95% \\d{1,3},\\d{2}%–\\d{1,3},\\d{2}%|intervalo de confiança não exibido porque pode variar entre os pontos)'
      const prefix = to > from ? `De ${from} a ${to}` : `Com ${from}`
      expect(row.querySelector('.magic-bar')).toHaveAccessibleName(
        new RegExp(`^${prefix} pontos: 100,00% de rebaixado para a Série B; ${interval}(?:; amostra baixa)?$`),
      )
    }
    // Faixas colapsadas existem nos dois extremos (100% e valores parciais).
    expect(rowData.some(({ from, to }) => to > from)).toBe(true)
    // Valores que mudam continuam visíveis fora da faixa certa.
    const partial = rowData.filter(({ value }) => /^\d{1,3},\d{2}%$/.test(value) && value !== '100,00%' && value !== '0,00%')
    expect(partial.length).toBeGreaterThan(0)
    for (const { row, value } of partial) {
      expect(within(row).getByText(value)).toBeVisible()
    }

    // Libertadores: pontos sem nenhum sucesso no destino mostram a ausência
    // em texto e formam uma única faixa contígua.
    await user.click(within(screen.getByRole('group', { name: 'Destino para a pontuação mágica' })).getByRole('button', { name: 'Libertadores' }))
    const libertadoresTable = screen.getByRole('region', { name: /Chance de ser classificado para a Libertadores por pontuação exata/ })
    const libertadoresRows = within(libertadoresTable).getAllByRole('row').slice(1)
    const zeroObservationRows = libertadoresRows.filter((row) => valueOf(row).textContent === 'nenhuma vaga na Libertadores')
    expect(zeroObservationRows.length).toBeGreaterThan(0)
    for (const row of zeroObservationRows) {
      expect(row.querySelector('.cell-ci')).toBeNull()
      expect(row.querySelector('.magic-bar--empty')).not.toBeNull()
      expect(row.querySelector('.magic-bar')).toHaveAccessibleName(/^(Com \d+ pontos|De \d+ a \d+ pontos): nenhuma vaga na Libertadores nas simulações(; (de [\d.]+ a [\d.]+ simulações por pontuação|\d+ simulações desta pontuação|\d+ simulações nesta faixa))?$/)
    }
    expect(libertadoresRows.filter((row) => valueOf(row).textContent === '100,00%').length).toBeGreaterThan(0)
    // Invariantes do IC, todas derivadas do DOM — nenhum literal do pacote:
    // formato, `from <= to`, presença só em faixa de 1 ponto com observação,
    // ausência em faixa de 2+ pontos e nenhuma repetição do IC imediatamente
    // anterior visível.
    const intervalFromName = (row: HTMLElement): string | null => {
      const isRange = (row.querySelector('th')?.textContent ?? '').includes('–')
      const observed = /^\d{1,3},\d{2}%$/.test(valueOf(row).textContent ?? '')
      if (isRange || !observed) return null
      const name = within(row).getByRole('img').getAttribute('aria-label') ?? ''
      const match = name.match(/(IC 95% \d{1,3},\d{2}%–\d{1,3},\d{2}%)(?:; amostra baixa)?$/)
      expect(match).not.toBeNull()
      return match![1]!
    }

    // O IC exibido é exatamente o do nome acessível de cada ponto único com
    // observação, descartando repetições do último exibido.
    const expectedIntervals: string[] = []
    for (const row of libertadoresRows) {
      const interval = intervalFromName(row)
      if (!interval) continue
      if (expectedIntervals[expectedIntervals.length - 1] !== interval) expectedIntervals.push(interval)
    }
    const shownIntervals = libertadoresRows
      .map((row) => row.querySelector('.cell-ci'))
      .filter((cell): cell is Element => cell !== null)
    expect(shownIntervals.map((cell) => cell.textContent)).toEqual(expectedIntervals)

    for (const cell of shownIntervals) {
      expect(cell.textContent).toMatch(/^IC 95% \d{1,3},\d{2}%–\d{1,3},\d{2}%$/)
      const [, from, to] = cell.textContent!.match(/(\d{1,3},\d{2})%–(\d{1,3},\d{2})%/)!
      expect(Number(from!.replace(',', '.'))).toBeLessThanOrEqual(Number(to!.replace(',', '.')))
    }
    for (const row of libertadoresRows) {
      expect(row.querySelector('.magic-bar')).not.toBeNull()
    }
    // Faixa de 2+ pontos não exibe IC; com observação, anuncia o próprio
    // intervalo no nome acessível.
    const rangeRows = libertadoresRows.filter((row) =>
      (row.querySelector('th')?.textContent ?? '').includes('–')
      && /^\d{1,3},\d{2}%$/.test(valueOf(row).textContent ?? ''))
    for (const row of rangeRows) {
      expect(row.querySelector('.cell-ci')).toBeNull()
      expect(row.querySelector('.magic-bar')).toHaveAccessibleName(/^De \d+ a \d+ pontos: .*intervalo de confiança não exibido porque pode variar entre os pontos/)
    }
  })

  it('expõe o resumo completo só no nome acessível da barra, sem duplicar o texto visível', { timeout: 30_000 }, async () => {
    const user = userEvent.setup()
    const result = runProjection({ simulations: 8, seed: 123, fixtures: densePendingFixtures })
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} seasonFinished={false} />)

    await user.click(screen.getByRole('tab', { name: 'Por pontuação' }))

    const table = screen.getByRole('region', { name: /Chance de ser rebaixado para a Série B por pontuação exata/ })
    const rows = within(table).getAllByRole('row').slice(1)
    const valueOf = (row: HTMLElement): HTMLElement => row.querySelector<HTMLElement>('td.games-cell')!

    // Toda linha tem um único nome completo na barra; o texto visível é decorativo.
    for (const row of rows) {
      const bar = within(row).getByRole('img')
      const withoutObservations = (valueOf(row).textContent ?? '') === 'nenhum rebaixamento'
      if (withoutObservations) {
        expect(bar).toHaveAccessibleName(/^(Com \d+ pontos|De \d+ a \d+ pontos): nenhum rebaixamento nas simulações(; (de [\d.]+ a [\d.]+ simulações por pontuação|\d+ simulações desta pontuação|\d+ simulações nesta faixa))?$/)
        expect(row.querySelector('.cell-ci')).toBeNull()
        expect(row.querySelector('.magic-bar--empty')).not.toBeNull()
      } else {
        const isRange = (row.querySelector('th')?.textContent ?? '').includes('–')
        expect(bar).toHaveAccessibleName(isRange
          ? /^De \d+ a \d+ pontos: \d{1,3},\d{2}% de rebaixado para a Série B; intervalo de confiança não exibido porque pode variar entre os pontos/
          : /^Com \d+ pontos: \d{1,3},\d{2}% de rebaixado para a Série B; IC 95% /)
        if (isRange) expect(row.querySelector('.cell-ci')).toBeNull()
        expect(valueOf(row).querySelector('span')).toHaveAttribute('aria-hidden', 'true')
      }
      for (const interval of row.querySelectorAll('.cell-ci')) {
        expect(interval).toHaveAttribute('aria-hidden', 'true')
      }
    }

    // Linha visível: valor e IC aparecem no td, mas só a barra os anuncia.
    const visibleRow = rows.find((row) => row.querySelector('.cell-ci'))!
    expect(visibleRow.querySelector('.cell-ci')).toHaveTextContent(/^IC 95% /)
    expect(within(visibleRow).getByRole('img')).toHaveAccessibleName(/IC 95% /)
    expect(valueOf(visibleRow)).not.toHaveAttribute('title')

    // Faixa: o cabeçalho mostra o intervalo e a barra anuncia o intervalo no nome.
    const rangeRow = rows.find((row) => (row.querySelector('th')?.textContent ?? '').includes('–'))!
    expect(rangeRow).toBeDefined()
    expect(valueOf(rangeRow).textContent).toMatch(/^\d{1,3},\d{2}%$/)
    expect(rangeRow.querySelector('.magic-bar')).toHaveAccessibleName(/^De \d+ a \d+ pontos: .*intervalo de confiança não exibido porque pode variar entre os pontos/)
    expect(rangeRow.querySelector('.cell-ci')).toBeNull()
    expect(valueOf(rangeRow)).not.toHaveAttribute('title')
  })

  it('exibe mediana, percentis, IC 95%, badge de variação e exporta a tabela de projeções', { timeout: 30_000 }, async () => {
    const user = userEvent.setup()
    const createObjectURL = vi.fn(() => 'blob:projecoes')
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const result = runProjection({ simulations: 8, seed: 123, fixtures: densePendingFixtures })
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} seasonFinished={false} />)

    const zones = screen.getByRole('region', { name: /Zonas possíveis por clube/ })
    const points = screen.getByRole('region', { name: /Pontos finais projetados por clube/ })
    expect(screen.getByText(/n = 8 simulações · IC 95% Wilson/)).toBeInTheDocument()
    expect(within(points).getByRole('columnheader', { name: /^Mediana/ })).toBeInTheDocument()
    expect(within(points).getByRole('columnheader', { name: /Δ vs hoje/ })).toBeInTheDocument()

    // Clube com chance intermediária exibe IC; chance 0%/100% não exibe intervalo
    // Chance estritamente entre 0 e 1 é o caso em que o IC é exibido (rebaixamento sempre tem intermediários)
    const withInterval = result.clubProbabilities.find((club) => club.relegation > 0 && club.relegation < 1)!
    const withIntervalRow = within(zones).getByRole('row', { name: new RegExp(withInterval.club) })
    expect(withIntervalRow.textContent).toContain(`IC ${percentFormat.format(withInterval.relegationInterval.lower95)}–${percentFormat.format(withInterval.relegationInterval.upper95)}`)
    const certainClub = result.clubProbabilities.find((club) => club.title === 0 || club.title === 1)
    if (certainClub) {
      const certainRow = within(zones).getByRole('row', { name: new RegExp(certainClub.club) })
      expect(certainRow.querySelector('.probability-cell--zero')).not.toBeNull()
    }
    expect(within(zones).getByRole('img', { name: /Cenários de Flamengo/ })).toBeInTheDocument()

    const flamengo = result.clubProbabilities.find(({ club }) => club === 'Flamengo')!
    const flamengoPointsRow = within(points).getByRole('row', { name: /Flamengo/ })
    expect(flamengoPointsRow).toHaveTextContent(String(flamengo.pointsStats.median))
    const flamengoCells = flamengoPointsRow.querySelectorAll('th, td')
    expect(flamengoCells[4]).toHaveTextContent(String(flamengo.pointsStats.p25))
    expect(flamengoCells[5]).toHaveTextContent(String(flamengo.pointsStats.p75))
    expect(flamengoPointsRow).toHaveTextContent(String(flamengo.currentPoints))
    // Badge de variação: valor absoluto + percentual em todas as linhas
    expect(within(points).getAllByText(/ pts \(/)).toHaveLength(20)

    await user.click(screen.getByRole('button', { name: /Exportar projeções do cenário G-6 em CSV/ }))
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect((click.mock.instances.at(-1) as HTMLAnchorElement).download).toMatch(/^projecoes-g6-\d{8}-\d{4}\.csv$/)

    // Ordenação por título troca o estado do cabeçalho
    const titleHeaderButton = within(zones).getByRole('button', { name: /^Título/ })
    await user.click(titleHeaderButton)
    expect(within(zones).getByRole('columnheader', { name: /^Título/ })).toHaveAttribute('aria-sort', 'descending')
    await user.click(titleHeaderButton)
    expect(within(zones).getByRole('columnheader', { name: /^Título/ })).toHaveAttribute('aria-sort', 'ascending')
  })

  it('alinha cada valor projetado com seu cabeçalho sem descartar pontos presentes', { timeout: 30_000 }, () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    const points = screen.getByRole('region', { name: /Pontos finais projetados por clube/ })
    const headerCount = within(points).getAllByRole('columnheader').length
    const rows = within(points).getAllByRole('row').slice(1)
    expect(headerCount).toBe(8)
    expect(rows).toHaveLength(result.clubProbabilities.length)

    for (const club of result.clubProbabilities) {
      const row = within(points).getByRole('row', { name: new RegExp(club.club) })
      const cells = [...row.querySelectorAll('th, td')]
      expect(cells).toHaveLength(headerCount)
      expect(cells[0]).toHaveTextContent(String(club.currentPosition).padStart(2, '0'))
      expect(cells[1]).toHaveTextContent(club.club)
      expect(cells[2]).toHaveTextContent(String(club.currentPoints))
      expect(cells[3]).toHaveTextContent(String(club.pointsStats.median))
      expect(cells[4]).toHaveTextContent(String(club.pointsStats.p25))
      expect(cells[5]).toHaveTextContent(String(club.pointsStats.p75))
      expect(cells[6]).toHaveTextContent(String(club.pointsStats.p90))
      expect(cells[7]).toHaveTextContent(/pts \(/)
      expect(cells.every((cell) => cell.textContent?.trim())).toBe(true)
    }
  })

  it('exibe Sul-Americana como probabilidade exclusiva de 7º–12º com IC do mesmo conjunto', async () => {
    const user = userEvent.setup()
    const result = runProjection({ simulations: 8, seed: 123 })
    result.simulations = 100
    result.pointCurve = {
      simulationCount: 100,
      inclusiveLibertadores: [],
      rows: [
        { points: 50, outcome: 'title', successes: 10, denominator: 100, probability: 0.1, lower95: 0.08, upper95: 0.12, clusterCount: 100, lowSample: false },
        { points: 50, outcome: 'libertadores', successes: 20, denominator: 100, probability: 0.2, lower95: 0.16, upper95: 0.24, clusterCount: 100, lowSample: false },
        { points: 50, outcome: 'sudamericana', successes: 60, denominator: 100, probability: 0.6, lower95: 0.56, upper95: 0.64, clusterCount: 100, lowSample: false },
        { points: 50, outcome: 'middle', successes: 0, denominator: 100, probability: 0, lower95: 0, upper95: 0, clusterCount: 100, lowSample: false },
        { points: 50, outcome: 'relegation', successes: 10, denominator: 100, probability: 0.1, lower95: 0.06, upper95: 0.14, clusterCount: 100, lowSample: false },
      ],
    }
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    await user.click(screen.getByRole('tab', { name: 'Por pontuação' }))
    await user.click(screen.getByRole('button', { name: 'Sul-Americana' }))

    const table = screen.getByRole('region', { name: /Chance de ser classificado para a Sul-Americana/ })
    const row = within(table).getByRole('row', { name: /50/ })
    expect(row).toHaveTextContent('60,00%')
    expect(row).toHaveTextContent('IC 95% 56,00%–64,00%')
    expect(screen.getByText(/Faixa Sul-Americana \(7º–12º: 60,00%\)/)).toBeInTheDocument()
    expect(screen.getByText((_, element) => element?.classList.contains('magic-chart-caption') ?? false)).toHaveTextContent(/Sul-Americana.*7º–12º/)
  })

  it('usa para Libertadores inclusiva o IC cluster-robusto agregado por simulação', async () => {
    const user = userEvent.setup()
    const result = runProjection({ simulations: 8, seed: 123 })
    const probability = 3 / 8
    const upper95 = probability + 1.96 * Math.sqrt(11 / 192)
    result.pointCurve = {
      simulationCount: 4,
      inclusiveLibertadores: [{
        points: 50, successes: 3, denominator: 8, probability, lower95: 0, upper95,
        clusterCount: 4, lowSample: true,
      }],
      rows: [
        { points: 50, outcome: 'title', successes: 1, denominator: 8, probability: 1 / 8, lower95: 0.02, upper95: 0.3, clusterCount: 4, lowSample: true },
        { points: 50, outcome: 'libertadores', successes: 2, denominator: 8, probability: 2 / 8, lower95: 0.1, upper95: 0.4, clusterCount: 4, lowSample: true },
        { points: 50, outcome: 'sudamericana', successes: 3, denominator: 8, probability: 3 / 8, lower95: 0.1, upper95: 0.6, clusterCount: 4, lowSample: true },
        { points: 50, outcome: 'middle', successes: 1, denominator: 8, probability: 1 / 8, lower95: 0.02, upper95: 0.3, clusterCount: 4, lowSample: true },
        { points: 50, outcome: 'relegation', successes: 1, denominator: 8, probability: 1 / 8, lower95: 0.02, upper95: 0.3, clusterCount: 4, lowSample: true },
      ],
    }
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    await user.click(screen.getByRole('tab', { name: 'Por pontuação' }))
    await user.click(screen.getByRole('button', { name: 'Libertadores' }))

    const table = screen.getByRole('region', { name: /Chance de ser classificado para a Libertadores por pontuação exata/ })
    const row = within(table).getByRole('row', { name: /50/ })
    expect(row).toHaveTextContent('37,50%')
    expect(row).toHaveTextContent(`IC 95% ${percentFormat.format(0)}–${percentFormat.format(upper95)}`)
    expect(row).toHaveTextContent('amostra baixa')
  })

  it('mostra “nenhum título” quando não houve sucesso do destino e mantém percentual e IC nas linhas observadas', async () => {
    const user = userEvent.setup()
    const result = runProjection({ simulations: 8, seed: 123 })
    result.pointCurve = {
      simulationCount: 100,
      inclusiveLibertadores: [
        // build() agrega o ponto sempre que há simulações, mesmo com zero
        // sucessos inclusivos: 100 observações, nenhuma vaga na Libertadores.
        { points: 50, successes: 0, denominator: 100, probability: 0, lower95: 0, upper95: 0.037, clusterCount: 100, lowSample: false },
        { points: 51, successes: 30, denominator: 100, probability: 0.3, lower95: 0.22, upper95: 0.39, clusterCount: 100, lowSample: false },
      ],
      rows: [
        // Ponto 50 tem 100 observações, mas nenhuma de título: build() não
        // emite linha de destino com zero sucessos.
        { points: 50, outcome: 'sudamericana', successes: 100, denominator: 100, probability: 1, lower95: 0.97, upper95: 1, clusterCount: 100, lowSample: false },
        { points: 51, outcome: 'title', successes: 30, denominator: 100, probability: 0.3, lower95: 0.22, upper95: 0.39, clusterCount: 100, lowSample: false },
        { points: 52, outcome: 'title', successes: 100, denominator: 100, probability: 1, lower95: 0.97, upper95: 1, clusterCount: 100, lowSample: false },
      ],
    }
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    await user.click(screen.getByRole('tab', { name: 'Por pontuação' }))
    await user.click(screen.getByRole('button', { name: 'Campeão' }))

    const titleTable = screen.getByRole('region', { name: /Chance de ser campeão por pontuação exata/ })
    const titleRows = within(titleTable).getAllByRole('row').slice(1)
    const rowFor = (points: string): HTMLElement => titleRows.find((row) => row.querySelector('th')?.textContent === points)!

    const withoutObservations = rowFor('50')
    expect(withoutObservations).toHaveTextContent('nenhum título')
    expect(withoutObservations).not.toHaveTextContent('0 de 100 observações')
    expect(withoutObservations).not.toHaveTextContent('0,00%')
    expect(withoutObservations.querySelector('.cell-ci')).toBeNull()
    expect(withoutObservations.querySelector('.magic-bar-fill')).toBeNull()
    expect(withoutObservations.querySelector('.magic-bar--empty')).not.toBeNull()
    expect(within(withoutObservations).getByRole('img'))
      .toHaveAccessibleName('Com 50 pontos: nenhum título nas simulações; 100 simulações desta pontuação')

    // Primeira linha com observação depois do bloco vazio volta a exibir valor.
    const observed = rowFor('51')
    expect(observed).toHaveTextContent('30,00%')
    expect(observed).toHaveTextContent(`IC 95% ${percentFormat.format(0.22)}–${percentFormat.format(0.39)}`)
    expect(observed.querySelector('.magic-bar-fill')).not.toBeNull()

    const full = rowFor('52')
    expect(full).toHaveTextContent('100,00%')
    expect(full).toHaveTextContent(`IC 95% ${percentFormat.format(0.97)}–${percentFormat.format(1)}`)

    // Libertadores inclusiva: 0 sucessos com denominador 100 é ausência de
    // observação do destino, não ausência de simulações.
    await user.click(screen.getByRole('button', { name: 'Libertadores' }))
    const libertadoresTable = screen.getByRole('region', { name: /Chance de ser classificado para a Libertadores por pontuação exata/ })
    const libertadoresRows = within(libertadoresTable).getAllByRole('row').slice(1)
    const libertadoresRowFor = (points: string): HTMLElement => libertadoresRows.find((row) => row.querySelector('th')?.textContent === points)!

    const inclusiveZero = libertadoresRowFor('50')
    expect(inclusiveZero).toHaveTextContent('nenhuma vaga na Libertadores')
    expect(inclusiveZero.querySelector('.cell-ci')).toBeNull()
    expect(inclusiveZero.querySelector('.magic-bar-fill')).toBeNull()
    expect(within(inclusiveZero).getByRole('img'))
      .toHaveAccessibleName('Com 50 pontos: nenhuma vaga na Libertadores nas simulações; 100 simulações desta pontuação')

    const inclusiveObserved = libertadoresRowFor('51')
    expect(inclusiveObserved).toHaveTextContent('30,00%')
    expect(inclusiveObserved).toHaveTextContent(`IC 95% ${percentFormat.format(0.22)}–${percentFormat.format(0.39)}`)
  })

  it('decide a estimativa pela contagem de sucessos, não pelo texto percentual formatado', async () => {
    const user = userEvent.setup()
    const result = runProjection({ simulations: 8, seed: 123 })
    // Denominador grande o bastante para que 1 sucesso formate “0,00%”.
    const bigDenominator = 381_699
    expect(percentFormat.format(1 / bigDenominator)).toBe('0,00%')
    result.pointCurve = {
      simulationCount: bigDenominator,
      inclusiveLibertadores: [],
      rows: [
        // 1 sucesso em 381.699 formata “0,00%”, mas a linha TEM observação:
        // deve exibir percentual + IC, não “nenhuma na Sul-Americana”.
        {
          points: 42, outcome: 'sudamericana', successes: 1, denominator: bigDenominator,
          probability: 1 / bigDenominator, lower95: 0, upper95: 0.000009, clusterCount: 1, lowSample: false,
        },
        // Zero sucessos no mesmo denominador: ausência de observação do destino.
        {
          points: 43, outcome: 'sudamericana', successes: 0, denominator: bigDenominator,
          probability: 0, lower95: 0, upper95: 0, clusterCount: 0, lowSample: false,
        },
      ],
    }
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    await user.click(screen.getByRole('tab', { name: 'Por pontuação' }))
    await user.click(screen.getByRole('button', { name: 'Sul-Americana' }))

    const table = screen.getByRole('region', { name: /Chance de ser classificado para a Sul-Americana por pontuação exata/ })
    const rows = within(table).getAllByRole('row').slice(1)
    const rowFor = (points: string): HTMLElement => rows.find((row) => row.querySelector('th')?.textContent === points)!

    const singleSuccess = rowFor('42')
    expect(singleSuccess).not.toHaveTextContent('nenhuma na Sul-Americana')
    expect(singleSuccess.querySelector('td.games-cell')).toHaveTextContent('0,00%')
    expect(singleSuccess.querySelector('.magic-bar-fill')).not.toBeNull()
    expect(singleSuccess.querySelector('.cell-ci')!.textContent).toMatch(/^IC 95% /)
    expect(singleSuccess.querySelector('.magic-bar')).toHaveAccessibleName(/0,00% de classificado para a Sul-Americana; IC 95% /)

    const zeroSuccess = rowFor('43')
    expect(zeroSuccess).toHaveTextContent('nenhuma na Sul-Americana')
    expect(zeroSuccess.querySelector('td.games-cell')!.textContent).not.toMatch(/%/)
    expect(zeroSuccess.querySelector('.magic-bar-fill')).toBeNull()
    expect(zeroSuccess.querySelector('.magic-bar')).toHaveAccessibleName(
      'Com 43 pontos: nenhuma na Sul-Americana nas simulações; 381.699 simulações desta pontuação',
    )
  })

  it('agrupa faixas pelo texto percentual idêntico com brutos, ICs e denominadores diferentes, e separa o valor vizinho diferente', async () => {
    const user = userEvent.setup()
    const result = runProjection({ simulations: 8, seed: 123 })
    result.pointCurve = {
      simulationCount: 200_000,
      inclusiveLibertadores: [],
      rows: [
        // 0,1 e 0,10002 são brutos diferentes que formatam "10,00%": devem
        // agrupar. Uma comparação pelo valor bruto deixaria duas linhas.
        { points: 50, outcome: 'relegation' as const, successes: 1_000, denominator: 10_000, probability: 0.1, lower95: 0.09, upper95: 0.11, clusterCount: 10_000, lowSample: false },
        { points: 51, outcome: 'relegation' as const, successes: 20_004, denominator: 200_000, probability: 0.10002, lower95: 0.094, upper95: 0.106, clusterCount: 200_000, lowSample: true },
        // 11,00% é um valor diferente: não entra na faixa 50–51.
        { points: 52, outcome: 'relegation' as const, successes: 1_100, denominator: 10_000, probability: 0.11, lower95: 0.1, upper95: 0.12, clusterCount: 10_000, lowSample: false },
      ],
    }
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    await user.click(screen.getByRole('tab', { name: 'Por pontuação' }))
    const table = screen.getByRole('region', { name: /Chance de ser rebaixado para a Série B por pontuação exata/ })

    // Os dois pontos exibem "10,00%" apesar de K/N, ICs e valores brutos
    // distintos: viram 50–51, sem IC porque o intervalo varia por pontuação.
    const rangeRow = within(table).getByRole('row', { name: /50–51/ })
    expect(rangeRow).toHaveTextContent('10,00%')
    expect(rangeRow.querySelector('.cell-ci')).toBeNull()
    expect(rangeRow.querySelector('.magic-bar')).toHaveAccessibleName(
      'De 50 a 51 pontos: 10,00% de rebaixado para a Série B; intervalo de confiança não exibido porque pode variar entre os pontos; amostra baixa',
    )
    expect(within(table).queryByRole('row', { name: /50 pontos/ })).not.toBeInTheDocument()
    // 52 muda o valor exibido e permanece separado, com IC de faixa de 1 ponto.
    const changedRow = within(table).getByRole('row', { name: /^52/ })
    expect(changedRow).toHaveTextContent('11,00%')
    expect(changedRow.querySelector('.cell-ci')).toHaveTextContent('IC 95% 10,00%–12,00%')
    expect(within(table).queryByRole('row', { name: /50–52/ })).not.toBeInTheDocument()
    expect(screen.getByText(/Faixas agrupam pontos com o mesmo valor exibido/)).toBeVisible()
    expect(screen.getByText(/o percentual aparece uma vez por faixa/)).toBeVisible()
    // As regras detalhadas de IC e de faixa sem observação vivem no disclosure, recolhido por padrão.
    const groupingRules = screen.getByText(/Por que o IC some em algumas faixas/).closest('details')!
    expect(groupingRules).not.toHaveAttribute('open')
    expect(groupingRules).toHaveTextContent(/nas faixas de um ponto, o IC só é omitido quando repete o último IC exibido/)
    expect(groupingRules).toHaveTextContent(/IC 95% é omitido em faixas com mais de um ponto/)
  })

  it('mostra 21–37 como uma única faixa de 100,00% e começa a tabela no primeiro 100%', async () => {
    const user = userEvent.setup()
    const result = runProjection({ simulations: 8, seed: 123 })
    result.pointCurve = {
      simulationCount: 8,
      inclusiveLibertadores: [],
      rows: [
        // Pontuação menor com barra incompleta (87,50%): fica fora da tabela.
        { points: 20, outcome: 'relegation' as const, successes: 7, denominator: 8, probability: 0.875, lower95: 0.6, upper95: 1, clusterCount: 8, lowSample: false },
        // 21–37 exibem 100,00%; o IC interno varia e a faixa não exibe IC.
        ...Array.from({ length: 17 }, (_, index) => ({
          points: 21 + index,
          outcome: 'relegation' as const,
          successes: 8,
          denominator: 8,
          probability: 1,
          lower95: index % 2 === 0 ? 0.97 : 0.9998,
          upper95: 1,
          clusterCount: 8,
          lowSample: false,
        })),
        { points: 38, outcome: 'relegation' as const, successes: 9_999, denominator: 10_000, probability: 0.9999, lower95: 0.9997, upper95: 1, clusterCount: 10_000, lowSample: false },
        { points: 39, outcome: 'relegation' as const, successes: 5_000, denominator: 10_000, probability: 0.5, lower95: 0.4, upper95: 0.6, clusterCount: 10_000, lowSample: false },
      ],
    }
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)
    await user.click(screen.getByRole('tab', { name: 'Por pontuação' }))

    const table = screen.getByRole('region', { name: /Chance de ser rebaixado para a Série B por pontuação exata/ })
    const rows = within(table).getAllByRole('row').slice(1)
    const pointsOf = (row: HTMLElement): string => row.querySelector('th')?.textContent ?? ''

    expect(table).toHaveAccessibleName(/tabela começa na primeira pontuação com 100,00% de rebaixamento e valores menores não são exibidos/)
    expect(screen.getByText(/valores menores não são exibidos/)).toBeVisible()
    expect(rows.map(pointsOf)).toEqual(['21–37', '38', '39'])
    const block = rows[0]!
    expect(block).toHaveTextContent('100,00%')
    // Faixa de 2+ pontos: sem IC, nem visível nem no nome acessível.
    expect(block.querySelector('.cell-ci')).toBeNull()
    expect(block.querySelector('.magic-bar')).toHaveAccessibleName(
      'De 21 a 37 pontos: 100,00% de rebaixado para a Série B; intervalo de confiança não exibido porque pode variar entre os pontos',
    )
    // O grupo seguinte é uma faixa de 1 ponto e mantém o IC normal.
    expect(rows[1]).toHaveTextContent('99,99%')
    expect(rows[1]!.querySelector('.cell-ci')).toHaveTextContent('IC 95% 99,97%–100,00%')
    expect(rows[1]!.querySelector('.magic-bar')).toHaveAccessibleName(
      'Com 38 pontos: 99,99% de rebaixado para a Série B; IC 95% 99,97%–100,00%',
    )
    expect(rows[2]).toHaveTextContent('50,00%')
    expect(rows[2]!.querySelector('.cell-ci')).toHaveTextContent('IC 95% 40,00%–60,00%')
    // Nenhuma linha isolada de 21 a 37.
    expect(rows.some((row) => ['20', '21', '22', '37'].includes(pointsOf(row)))).toBe(false)
  })

  it('funde faixas contíguas sem sucesso do destino em uma única linha mesmo com N variável', async () => {
    const user = userEvent.setup()
    const result = runProjection({ simulations: 8, seed: 123 })
    result.pointCurve = {
      simulationCount: 405_031,
      inclusiveLibertadores: [],
      rows: [
        // 47 tem 11 rebaixamentos em 405.031: formata 0,00%, mas TEM
        // observação, então mantém linha própria com IC legítimo.
        { points: 47, outcome: 'relegation' as const, successes: 11, denominator: 405_031, probability: 11 / 405_031, lower95: 0, upper95: 0.00009, clusterCount: 405_031, lowSample: false },
        // 48–88 não têm nenhum rebaixamento observado; o N varia por
        // pontuação e ainda assim o bloco é uma única faixa.
        ...Array.from({ length: 41 }, (_, index) => 48 + index).map((points) => ({
          points,
          outcome: 'relegation' as const,
          successes: 0,
          denominator: points === 48 ? 12_345 : points === 88 ? 393_729 : 200_000,
          probability: 0,
          lower95: 0,
          upper95: 0,
          clusterCount: 0,
          lowSample: false,
        })),
      ],
    }
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    await user.click(screen.getByRole('tab', { name: 'Por pontuação' }))

    const table = screen.getByRole('region', { name: /Chance de ser rebaixado para a Série B por pontuação exata/ })
    const rows = within(table).getAllByRole('row').slice(1)
    const pointsOf = (row: HTMLElement): string => row.querySelector('th')?.textContent ?? ''

    expect(rows.map(pointsOf)).toEqual(['47', '48–88'])

    // 0,00% com 1+ sucessos observados não entra no bloco de zero.
    const observed = rows[0]!
    expect(observed).toHaveTextContent('0,00%')
    expect(observed).not.toHaveTextContent('nenhum rebaixamento')
    expect(observed.querySelector('.magic-bar-fill')).not.toBeNull()
    expect(observed.querySelector('.cell-ci')).toHaveTextContent(/^IC 95% /)

    const emptyRange = rows[1]!
    expect(emptyRange).toHaveTextContent('nenhum rebaixamento')
    expect(emptyRange.querySelector('td.games-cell')).not.toHaveTextContent('%')
    expect(emptyRange.querySelector('.magic-bar--empty')).not.toBeNull()
    expect(emptyRange.querySelector('.magic-bar-fill')).toBeNull()
    expect(emptyRange.querySelector('.cell-ci')).toBeNull()
    expect(emptyRange.querySelector('.magic-bar')).toHaveAccessibleName(
      'De 48 a 88 pontos: nenhum rebaixamento nas simulações; de 12.345 a 393.729 simulações por pontuação',
    )
    // Um mutante que volte a exigir o mesmo N separaria 48 e 87–88.
    expect(rows.some((row) => pointsOf(row) === '48')).toBe(false)
  })

  it('quebra o bloco de zero em pontuações com observação e atravessa lacunas sem exigir N igual', async () => {
    const user = userEvent.setup()
    const result = runProjection({ simulations: 8, seed: 123 })
    const zeroTitle = (points: number, denominator: number) => ({
      points, outcome: 'title' as const, successes: 0, denominator,
      probability: 0, lower95: 0, upper95: 0, clusterCount: 0, lowSample: false,
    })
    result.pointCurve = {
      simulationCount: 500_000,
      inclusiveLibertadores: [],
      rows: [
        // N diferente (100 vs 200) e lacuna em 51: os pontos 48–50 e 52–53
        // continuam sendo o mesmo bloco sem observação.
        zeroTitle(48, 100),
        zeroTitle(49, 200),
        zeroTitle(50, 200),
        zeroTitle(52, 300),
        zeroTitle(53, 400),
        // 1 sucesso formata 0,00%, mas é observação: fecha o bloco de zero.
        { points: 54, outcome: 'title' as const, successes: 1, denominator: 500_000, probability: 1 / 500_000, lower95: 0, upper95: 0.00001, clusterCount: 500_000, lowSample: false },
        // Lacuna em 55: depois de uma linha observada, começa outro bloco.
        zeroTitle(56, 500),
      ],
    }
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    await user.click(screen.getByRole('tab', { name: 'Por pontuação' }))
    await user.click(screen.getByRole('button', { name: 'Campeão' }))

    const table = screen.getByRole('region', { name: /Chance de ser campeão por pontuação exata/ })
    const rows = within(table).getAllByRole('row').slice(1)
    const pointsOf = (row: HTMLElement): string => row.querySelector('th')?.textContent ?? ''
    expect(rows.map(pointsOf)).toEqual(['48–53', '54', '56'])

    const emptyRange = rows[0]!
    expect(emptyRange).toHaveTextContent('nenhum título')
    expect(emptyRange.querySelector('.magic-bar--empty')).not.toBeNull()
    expect(emptyRange.querySelector('.cell-ci')).toBeNull()
    expect(emptyRange.querySelector('.magic-bar')).toHaveAccessibleName(
      'De 48 a 53 pontos: nenhum título nas simulações; de 100 a 400 simulações por pontuação',
    )
    const observed = rows[1]!
    expect(observed).toHaveTextContent('0,00%')
    expect(observed).not.toHaveTextContent('nenhum título')
    expect(observed.querySelector('.cell-ci')).toHaveTextContent(/^IC 95% /)
    const gapRow = rows[2]!
    expect(gapRow).toHaveTextContent('nenhum título')
    expect(gapRow.querySelector('.magic-bar')).toHaveAccessibleName(
      'Com 56 pontos: nenhum título nas simulações; 500 simulações desta pontuação',
    )
    // Um mutante que exija N idêntico separaria 52 e 53 (N 300 vs 400).
    expect(rows.some((row) => pointsOf(row) === '48')).toBe(false)
  })

  it('particiona as barras em categorias exclusivas cuja soma não excede 100%', { timeout: 30_000 }, () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    const firstClub = result.clubProbabilities[0]!
    result.clubProbabilities = [
      { ...firstClub, title: 0.1, libertadores: 0.4, libertadoresDirect: 0.3, sudamericana: 0.2, relegation: 0.1 },
      ...result.clubProbabilities.slice(1),
    ]
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    const bar = screen.getByRole('img', { name: new RegExp(`Cenários de ${firstClub.club}`) })
    const widths = [...bar.querySelectorAll('.zone-bar-segment')].map((segment) => Number.parseFloat((segment as HTMLElement).style.width))
    const zones = screen.getByRole('region', { name: /Zonas possíveis por clube/ })
    const row = within(zones).getByRole('row', { name: new RegExp(firstClub.club) })
    const displayedChances = [...row.querySelectorAll('.probability-cell strong')].map((cell) => cell.textContent)
    expect(widths).toHaveLength(5)
    expect(widths[0]).toBeCloseTo(10)
    expect(widths[1]).toBeCloseTo(30)
    expect(widths[2]).toBeCloseTo(20)
    expect(widths[3]).toBeCloseTo(30)
    expect(widths[4]).toBeCloseTo(10)
    expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(100)
    // A faixa da Libertadores segue um único segmento, com o miolo dividido
    // entre vaga direta (2º–4º) e preliminar (5º–6º).
    const nestedWidths = [...bar.querySelectorAll('.zone-bar-segment--split .zone-bar-sub')]
      .map((segment) => Number.parseFloat((segment as HTMLElement).style.width))
    expect(nestedWidths).toHaveLength(2)
    expect(nestedWidths[0]).toBeCloseTo((20 / 30) * 100)
    expect(nestedWidths[1]).toBeCloseTo(100 - (20 / 30) * 100)
    expect(displayedChances).toEqual([
      percentFormat.format(0.1),
      percentFormat.format(0.4),
      percentFormat.format(0.3),
      percentFormat.format(0.2),
      percentFormat.format(0.1),
    ])
  })

  it('informa quando as simulações ainda estão em processamento', () => {
    renderWithRouter(
      <ProjectionPanel result={null} status="loading" onRetry={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent('Carregando simulações')
  })

  it('anuncia o número de simulações do resultado, não a constante de produção', { timeout: 30_000 }, () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    const meta = document.querySelector('.projection-meta')
    expect(meta).toHaveTextContent('8 simulações')
    expect(meta).not.toHaveTextContent('500.000')
  })

  it('mostra o orçamento esperado do ambiente antes do primeiro resultado', () => {
    renderWithRouter(
      <ProjectionPanel result={null} status="loading" onRetry={vi.fn()} />)
    expect(document.querySelector('.projection-meta')).toHaveTextContent(`${EXPECTED_SIMULATION_COUNT.toLocaleString('pt-BR')} simulações`)
  })

  it('expõe o seletor de cenário e aplica as devoluções marcadas', { timeout: 30_000 }, async () => {
    const user = userEvent.setup()
    const result = runProjection({ simulations: 8, seed: 123 })
    const onScenarioChange = vi.fn()
    const scenario = scenarioFromKey(1)
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} scenario={scenario} onScenarioChange={onScenarioChange} />)

    const line = screen.getByRole('combobox', { name: 'Linha da Libertadores' })
    expect(line).toHaveValue('auto')
    expect(within(line).getByRole('option', { name: 'Automático (G-6)' })).toBeInTheDocument()

    const flags = screen.getByRole('group', { name: 'Vagas devolvidas à tabela' })
    const copaChampion = within(flags).getByRole('checkbox', { name: /Campeão da Copa do Brasil devolve a vaga/ })
    const libertadoresChampion = within(flags).getByRole('checkbox', { name: /Campeão da Libertadores devolve a vaga/ })
    expect(copaChampion).toBeChecked()
    expect(libertadoresChampion).not.toBeChecked()

    await user.click(libertadoresChampion)
    expect(onScenarioChange).toHaveBeenCalledWith({ ...scenario, libertadoresCampeaoDevolvido: true })
  })

  it('converte o dropdown no cenário canônico: G-9 liga as quatro devoluções', { timeout: 30_000 }, async () => {
    const user = userEvent.setup()
    const result = runProjection({ simulations: 8, seed: 123 })
    const onScenarioChange = vi.fn()
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} scenario={scenarioFromKey(1)} onScenarioChange={onScenarioChange} />)

    await user.selectOptions(screen.getByRole('combobox', { name: 'Linha da Libertadores' }), '9')
    expect(onScenarioChange).toHaveBeenCalledWith({
      copaDoBrasilCampeaoDevolvido: true,
      copaDoBrasilViceDevolvido: true,
      libertadoresCampeaoDevolvido: true,
      sudamericanaCampeaoDevolvido: true,
    })
  })

  it('mostra no resumo as faixas de G-6 e G-9', { timeout: 30_000 }, () => {
    const g6 = runProjection({ simulations: 8, seed: 123, scenario: scenarioFromKey(1) })
    const { unmount } = renderWithRouter(
      <ProjectionPanel result={g6} status="ready" onRetry={vi.fn()} scenario={scenarioFromKey(1)} onScenarioChange={vi.fn()} />)
    expect(screen.getByText(/Libertadores 1º–6º \(4 diretas \+ 2 na pré\) · Sul-Americana 7º–12º/)).toHaveAttribute('aria-live', 'polite')
    unmount()

    const g9 = runProjection({ simulations: 8, seed: 123, scenario: scenarioFromKey(15) })
    renderWithRouter(
      <ProjectionPanel result={g9} status="ready" onRetry={vi.fn()} scenario={scenarioFromKey(15)} onScenarioChange={vi.fn()} />)
    expect(screen.getByText(/Libertadores 1º–9º \(6 diretas \+ 3 na pré\) · Sul-Americana 10º–15º/)).toHaveAttribute('aria-live', 'polite')
    const line = screen.getByRole('combobox', { name: 'Linha da Libertadores' })
    expect(within(line).getByRole('option', { name: 'Automático (G-9)' })).toBeInTheDocument()
  })

  it('exibe a coluna Libertadores (grupos) com a probabilidade direta', { timeout: 30_000 }, () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    const zones = screen.getByRole('region', { name: /Zonas possíveis por clube/ })
    expect(within(zones).getByRole('columnheader', { name: /Libertadores \(grupos\)/ })).toBeInTheDocument()
    const club = result.clubProbabilities.find((entry) => entry.club === 'Flamengo')!
    const row = within(zones).getByRole('row', { name: /Flamengo/ })
    const chances = [...row.querySelectorAll('.probability-cell strong')].map((cell) => cell.textContent)
    expect(chances[2]).toBe(percentFormat.format(club.libertadoresDirect))
  })

  it('declara faixa e convenção em cada coluna de zona, seguindo o cenário', { timeout: 30_000 }, () => {
    const g6Scenario = scenarioFromKey(scenarioKeyForLine(6))
    const g6 = runProjection({ simulations: 8, seed: 123, scenario: g6Scenario })
    const { unmount } = renderWithRouter(
      <ProjectionPanel result={g6} status="ready" onRetry={vi.fn()} scenario={g6Scenario} onScenarioChange={vi.fn()} />,
    )
    const g6Zones = screen.getByRole('region', { name: /Zonas possíveis por clube/ })
    // As três primeiras são acumuladas (contêm as seguintes); as duas últimas
    // são faixas exclusivas. Sem a faixa explícita, “0,00% de Sul-Americana”
    // é lido como erro em vez de “nunca terminou naquela faixa”.
    expect(within(g6Zones).getByRole('columnheader', { name: /^Título · 1º \(acumulada\)/ })).toBeInTheDocument()
    expect(within(g6Zones).getByRole('columnheader', { name: /^LIBERTADORES · 1º–6º¹ \(acumulada\)/ })).toBeInTheDocument()
    expect(within(g6Zones).getByRole('columnheader', { name: /^Libertadores \(grupos\) · 1º–4º \(acumulada\)/ })).toBeInTheDocument()
    expect(within(g6Zones).getByRole('columnheader', { name: /^Sul-Americana · 7º–12º² \(faixa\)/ })).toBeInTheDocument()
    expect(within(g6Zones).getByRole('columnheader', { name: /^Rebaixamento · 17º–20º \(faixa\)/ })).toBeInTheDocument()
    unmount()

    // G-9 desloca a linha: nada do G-6 pode ficar cravado no cabeçalho.
    const g9Scenario = scenarioFromKey(scenarioKeyForLine(9))
    const g9 = runProjection({ simulations: 8, seed: 123, scenario: g9Scenario })
    renderWithRouter(
      <ProjectionPanel result={g9} status="ready" onRetry={vi.fn()} scenario={g9Scenario} onScenarioChange={vi.fn()} />)
    const g9Zones = screen.getByRole('region', { name: /Zonas possíveis por clube/ })
    expect(within(g9Zones).getByRole('columnheader', { name: /^LIBERTADORES · 1º–9º¹ \(acumulada\)/ })).toBeInTheDocument()
    expect(within(g9Zones).getByRole('columnheader', { name: /^Libertadores \(grupos\) · 1º–6º \(acumulada\)/ })).toBeInTheDocument()
    expect(within(g9Zones).getByRole('columnheader', { name: /^Sul-Americana · 10º–15º² \(faixa\)/ })).toBeInTheDocument()
    expect(within(g9Zones).queryByRole('columnheader', { name: /Sul-Americana · 7º–12º/ })).not.toBeInTheDocument()
  })

  it('explica na nota de rodapé que as faixas são exclusivas e que título e grupos são subconjuntos', { timeout: 30_000 }, () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    const footnote = screen.getByText(/Cada clube termina em uma única posição/).closest('p')!
    expect(footnote).toHaveTextContent(/mutuamente exclusivas com a da Libertadores/i)
    expect(footnote).toHaveTextContent(/subconjuntos da coluna Libertadores/i)
    expect(footnote).toHaveTextContent(/meio de tabela \+ rebaixamento = 100%/i)
  })

  it('deriva as faixas do histograma de posições, sem sobreposição, em G-5 a G-9', { timeout: 30_000 }, () => {
    // Os dois caminhos de dados entregam o mesmo bruto: o worker recalculado
    // nesta máquina e o artefato publicado que o contexto adota sem recalcular.
    const workerRaw = runProjectionRaw({ simulations: 8, seed: 123 })
    const snapshotRaw = parseProjectionsSnapshot(JSON.parse(snapshotJson))
    expect(snapshotRaw).not.toBeNull()

    for (const [source, raw] of [['worker', workerRaw], ['snapshot', snapshotRaw!]] as const) {
      for (const line of [5, 6, 7, 8, 9]) {
        const scenario = scenarioFromKey(scenarioKeyForLine(line))
        const result = deriveProjectionResult(raw, scenario)
        const zones = result.libertadoresZones
        expect(zones.libertadoresTo, source).toBe(line)
        const simulations = result.simulations

        for (const club of result.clubProbabilities) {
          const positions = club.positionCounts
          // Base da partição: cada simulação termina em exatamente uma posição.
          expect(countInRange(positions, 1, 20), `${source} ${club.club}`).toBe(simulations)

          // As faixas saem do histograma bruto e da fronteira do cenário ativo,
          // não das probabilidades já derivadas — a soma não é verdadeira por
          // construção, e sim porque as posições não se repetem.
          const libertadoresCount = countInRange(positions, 1, zones.libertadoresTo)
          const directCount = countInRange(positions, 1, zones.directTo)
          const sudamericanaCount = countInRange(positions, zones.sudamericanaFrom, zones.sudamericanaTo)
          const relegationCount = countInRange(positions, 17, 20)
          const libertadores = libertadoresCount / simulations
          const direct = directCount / simulations
          const sudamericana = sudamericanaCount / simulations
          const relegation = relegationCount / simulations
          const middle = (simulations - (libertadoresCount + sudamericanaCount + relegationCount)) / simulations

          expect(libertadores + sudamericana + middle + relegation, `${source} ${club.club}`).toBeCloseTo(1, 12)
          // Prova direta da não-sobreposição, em contagens inteiras para não
          // depender do arredondamento das razões.
          expect(
            libertadoresCount + sudamericanaCount + relegationCount,
            `${source} ${club.club}`,
          ).toBeLessThanOrEqual(simulations)
          expect(libertadores + sudamericana + relegation).toBeLessThanOrEqual(1 + 1e-12)
          // Cumulativas contêm as posições, nunca o contrário.
          expect(direct).toBeLessThanOrEqual(libertadores)
          expect(positions[1]! / simulations).toBeLessThanOrEqual(libertadores)
          expect(middle).toBeGreaterThanOrEqual(0)
          // O “meio de tabela” é literalmente a faixa entre a Sul-Americana e o
          // rebaixamento (16º é a última posição antes dos 17º–20º).
          expect(middle).toBeCloseTo(countInRange(positions, zones.sudamericanaTo + 1, 16) / simulations, 12)
          // E as probabilidades públicas são exatamente essas somas.
          expect(club.libertadores).toBeCloseTo(libertadores, 12)
          expect(club.libertadoresDirect).toBeCloseTo(direct, 12)
          expect(club.sudamericana).toBeCloseTo(sudamericana, 12)
          expect(club.relegation).toBeCloseTo(relegation, 12)
          expect(club.title).toBeCloseTo(positions[1]! / simulations, 12)
        }

        // Invariante do dominó: a Sul-Americana começa na posição seguinte à
        // Libertadores, ocupa seis posições e nunca invade o rebaixamento
        // (no máximo 15º, contra 17º–20º).
        expect(zones.sudamericanaFrom, source).toBe(zones.libertadoresTo + 1)
        expect(zones.sudamericanaTo, source).toBe(zones.libertadoresTo + 6)
      }
    }
  })

  it('rotula cada checkbox de devolução e mantém a tabela anterior ao recalcular', { timeout: 30_000 }, () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    renderWithRouter(
      <ProjectionPanel result={result} status="loading" onRetry={vi.fn()} scenario={scenarioFromKey(15)} onScenarioChange={vi.fn()} />)

    const flags = screen.getByRole('group', { name: 'Vagas devolvidas à tabela' })
    for (const label of [
      'Campeão da Copa do Brasil devolve a vaga',
      'Campeão da Libertadores devolve a vaga',
      'Campeão da Sul-Americana devolve a vaga',
      'Vice da Copa do Brasil devolve a vaga',
    ]) {
      expect(within(flags).getByRole('checkbox', { name: new RegExp(label) })).toBeDisabled()
    }
    expect(screen.getByRole('status')).toHaveTextContent('Recalculando')
    const zones = screen.getByRole('region', { name: /Zonas possíveis por clube/ })
    expect(zones.closest('.projection-refreshing')).not.toBeNull()
  })

  it.each(['loading', 'error'] as const)('mantém destinos de navegação disponíveis no estado %s', (status) => {
    renderWithRouter(
      <ProjectionPanel result={null} status={status} onRetry={vi.fn()} />)

    expect(document.getElementById('probabilidades-time')).toHaveTextContent(/Probabilidades por time/)
    expect(document.getElementById('por-pontuacao')).toHaveTextContent(/Probabilidade por pontuação/)
    expect(screen.getByRole('heading', { name: 'Probabilidades por time' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Probabilidade por pontuação' })).toBeInTheDocument()
    expect(screen.getByRole(status === 'loading' ? 'status' : 'alert')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /Pontos finais projetados por clube/ })).not.toBeInTheDocument()
    if (status === 'error') {
      expect(screen.getByRole('alert')).toHaveTextContent('Nenhum percentual foi substituído por estimativa manual.')
    }
  })

  it('explica o timeout e oferece retry quando nenhum resultado existe', () => {
    const onRetry = vi.fn()
    renderWithRouter(
      <ProjectionPanel result={null} status="error" onRetry={onRetry} errorReason="timeout" />)

    expect(screen.getByRole('alert')).toHaveTextContent('tempo limite')
    screen.getByRole('button', { name: 'Tentar novamente' }).click()
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('degrada em vez de apagar a tabela quando a execução falha com resultado anterior', { timeout: 30_000 }, () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    const onRetry = vi.fn()
    renderWithRouter(
      <ProjectionPanel result={result} status="error" onRetry={onRetry} errorReason="timeout" />)

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('último resultado concluído')
    expect(alert).toHaveTextContent('Tentar novamente')
    expect(screen.getByRole('region', { name: /Zonas possíveis por clube/ })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: /Pontos finais projetados por clube/ })).toBeInTheDocument()

    within(alert).getByRole('button', { name: 'Tentar novamente' }).click()
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('usa as linhas disponíveis do contexto como opções do seletor de cenário', { timeout: 30_000 }, () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    renderWithRouter(
      <ProjectionPanel
        result={result}
        status="ready"
        onRetry={vi.fn()}
        availableLines={[5, 6, 7]}
        scenario={scenarioFromKey(1)}
        onScenarioChange={vi.fn()}
      />,
    )

    const line = screen.getByRole('combobox', { name: 'Linha da Libertadores' })
    expect(within(line).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Automático (G-6)',
      'G-5',
      'G-6',
      'G-7',
    ])
  })

  it('identifica números publicados pelo pipeline e o carimbo do pacote', { timeout: 30_000 }, () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    renderWithRouter(
      <ProjectionPanel
        result={result}
        status="ready"
        onRetry={vi.fn()}
        source="snapshot"
        snapshotGeneratedAt="2026-11-18T12:00:00.000Z"
      />,
    )

    const meta = screen.getByLabelText('Parâmetros da projeção')
    expect(within(meta).getByText(/Números publicados pelo pipeline/)).toBeInTheDocument()
    expect(within(meta).getByText(/18\/11\/2026/)).toBeInTheDocument()
    expect(within(meta).queryByText(/Calculado agora neste navegador/)).not.toBeInTheDocument()
  })

  it('identifica números recalculados neste navegador', { timeout: 30_000 }, () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} source="worker" />)

    const meta = screen.getByLabelText('Parâmetros da projeção')
    expect(within(meta).getByText(/Calculado agora neste navegador/)).toBeInTheDocument()
    expect(within(meta).queryByText(/Números publicados pelo pipeline/)).not.toBeInTheDocument()
  })

  it('não inventa proveniência antes do primeiro resultado', { timeout: 30_000 }, () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    const meta = screen.getByLabelText('Parâmetros da projeção')
    expect(within(meta).queryByText(/publicados pelo pipeline/)).not.toBeInTheDocument()
    expect(within(meta).queryByText(/Calculado agora neste navegador/)).not.toBeInTheDocument()
  })

  it('abre no simulador a partir do deep link ?vista=simulador e ignora valor desconhecido', { timeout: 30_000 }, () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    const deepLink = render(
      <MemoryRouter initialEntries={['/projecoes?vista=simulador']}>
        <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('tab', { name: /Simulador Interativo/ })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'Simulador Interativo' })).not.toHaveAttribute('hidden')
    deepLink.unmount()

    // Valor desconhecido volta ao default (Por clube), nunca quebra a tela.
    render(
      <MemoryRouter initialEntries={['/projecoes?vista=inexistente']}>
        <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('tab', { name: 'Por clube' })).toHaveAttribute('aria-selected', 'true')
  })

  it('trocar de sub-aba grava ?vista= na URL e voltar ao default remove', { timeout: 30_000 }, async () => {
    const user = userEvent.setup()
    const result = runProjection({ simulations: 8, seed: 123 })
    // BrowserRouter de verdade: o parâmetro precisa aparecer no histórico.
    window.history.replaceState(null, '', '/projecoes')
    render(
      <BrowserRouter>
        <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />
      </BrowserRouter>,
    )

    await user.click(screen.getByRole('tab', { name: /Simulador Interativo/ }))
    expect(window.location.search).toContain('vista=simulador')
    await user.click(screen.getByRole('tab', { name: 'Por clube' }))
    expect(window.location.search).not.toContain('vista=')
    window.history.replaceState(null, '', '/')
  })
})

interface CapturedJsonPayload {
  scenario: Record<string, boolean>
  zones: { libertadoresTo: number; directTo: number; sudamericanaFrom: number; sudamericanaTo: number }
  generatedAt: string
  rows: Array<Record<string, string | number>>
}

function captureDownloads(): { blobs: Blob[]; filenames: () => string[] } {
  const blobs: Blob[] = []
  Object.defineProperty(URL, 'createObjectURL', {
    value: vi.fn((blob: Blob) => {
      blobs.push(blob)
      return `blob:projecoes-${blobs.length}`
    }),
    configurable: true,
  })
  Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true })
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  return {
    blobs,
    filenames: () => click.mock.instances.map((instance) => (instance as HTMLAnchorElement).download),
  }
}

async function readBlobText(blob: Blob): Promise<string> {
  return (await blob.text()).replace('\uFEFF', '')
}

describe('exportação das projeções com cenário', () => {
  it('prefixa o CSV com o cenário ativo e acrescenta as colunas direto/pré', { timeout: 30_000 }, async () => {
    const user = userEvent.setup()
    const download = captureDownloads()
    const result = runProjection({ simulations: 8, seed: 123 })
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    const button = screen.getByRole('button', { name: /Exportar projeções do cenário G-6 em CSV/ })
    expect(button.getAttribute('title')).toContain('cenário G-6')
    expect(button.getAttribute('aria-label')).toContain('cenário G-6')
    await user.click(button)

    expect(download.filenames()[0]).toMatch(/^projecoes-g6-\d{8}-\d{4}\.csv$/)
    const lines = (await readBlobText(download.blobs[0]!)).split('\r\n')
    expect(lines.slice(0, 4)).toEqual([
      '# linha_libertadores,6',
      '# limite_direto,4',
      '# sudamericana,7-12',
      '# cenario,copaDoBrasilCampeaoDevolvido=true;copaDoBrasilViceDevolvido=false;libertadoresCampeaoDevolvido=false;sudamericanaCampeaoDevolvido=false',
    ])
    expect(lines[4]).toMatch(/^# gerado_em,\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)

    const header = lines[5]!.split(',')
    const gruposIndex = header.indexOf('Libertadores Grupos (%)')
    const preIndex = header.indexOf('Libertadores Pré (%)')
    expect(gruposIndex).toBeGreaterThan(-1)
    expect(preIndex).toBeGreaterThan(-1)

    const flamengo = result.clubProbabilities.find(({ club }) => club === 'Flamengo')!
    const flamengoRow = lines.slice(6).map((line) => line.split(',')).find((cells) => cells[1] === 'Flamengo')!
    expect(flamengoRow[gruposIndex]).toBe(String(flamengo.libertadoresDirect * 100))
    expect(flamengoRow[preIndex]).toBe(String((flamengo.libertadores - flamengo.libertadoresDirect) * 100))
  })

  it('serializa o JSON como objeto com scenario, zones, generatedAt e rows', { timeout: 30_000 }, async () => {
    const user = userEvent.setup()
    const download = captureDownloads()
    const result = runProjection({ simulations: 8, seed: 123 })
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /Exportar projeções do cenário G-6 em JSON/ }))

    expect(download.filenames()[0]).toMatch(/^projecoes-g6-\d{8}-\d{4}\.json$/)
    const payload: CapturedJsonPayload = JSON.parse(await readBlobText(download.blobs[0]!))
    expect(payload.scenario).toEqual(result.scenario)
    expect(payload.zones).toEqual(result.libertadoresZones)
    expect(payload.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    expect(payload.rows).toHaveLength(result.clubProbabilities.length)

    const flamengo = result.clubProbabilities.find(({ club }) => club === 'Flamengo')!
    const flamengoRow = payload.rows.find((row) => row.club === 'Flamengo')!
    expect(flamengoRow.libertadores_grupos_pct).toBe(flamengo.libertadoresDirect * 100)
    expect(flamengoRow.libertadores_pre_pct).toBe((flamengo.libertadores - flamengo.libertadoresDirect) * 100)
  })

  it('acrescenta a aba Cenário ao XLSX com a linha e as devoluções', { timeout: 30_000 }, async () => {
    const user = userEvent.setup()
    const download = captureDownloads()
    const result = runProjection({ simulations: 8, seed: 123 })
    renderWithRouter(
      <ProjectionPanel result={result} status="ready" onRetry={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /Exportar projeções do cenário G-6 em XLSX/ }))

    expect(download.filenames()[0]).toMatch(/^projecoes-g6-\d{8}-\d{4}\.xlsx$/)
    const bytes = new Uint8Array(await download.blobs[0]!.arrayBuffer())
    const text = new TextDecoder().decode(bytes)
    expect(text).toContain('name="Projeções por clube"')
    expect(text).toContain('name="Cenário"')
    expect(text).toContain('xl/worksheets/sheet2.xml')
    expect(text).toContain('Libertadores Grupos (%)')
    expect(text).toContain('Libertadores Pré (%)')

    const scenarioSheet = text.slice(text.indexOf('Linha da Libertadores'))
    expect(scenarioSheet).toMatch(/Posições diretas ao grupo.*?<c r="B3"><v>4<\/v>/)
    expect(scenarioSheet).toMatch(/Posições na pré.*?<c r="B4"><v>2<\/v>/)
    expect(scenarioSheet).toMatch(/Faixa da Sul-Americana.*?<c r="B5" t="inlineStr"><is><t xml:space="preserve">7–12<\/t>/)
    expect(scenarioSheet).toMatch(/Campeão da Copa do Brasil devolvido.*?<c r="B6" t="inlineStr"><is><t xml:space="preserve">Sim<\/t>/)
    expect(scenarioSheet).toMatch(/Vice da Copa do Brasil devolvido.*?<c r="B7" t="inlineStr"><is><t xml:space="preserve">Não<\/t>/)
    expect(scenarioSheet).toMatch(/Campeão da Libertadores devolvido.*?<c r="B8" t="inlineStr"><is><t xml:space="preserve">Não<\/t>/)
    expect(scenarioSheet).toMatch(/Campeão da Sul-Americana devolvido.*?<c r="B9" t="inlineStr"><is><t xml:space="preserve">Não<\/t>/)
    expect(scenarioSheet).toMatch(/Gerado em.*?\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/)
  })

  it('muda metadados e nome do arquivo entre os cenários G-6 e G-9', { timeout: 30_000 }, async () => {
    const user = userEvent.setup()
    const download = captureDownloads()

    const g6 = runProjection({ simulations: 8, seed: 123 })
    const firstRender = renderWithRouter(
      <ProjectionPanel result={g6} status="ready" onRetry={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /Exportar projeções do cenário G-6 em CSV/ }))
    firstRender.unmount()

    const g9Scenario = scenarioFromKey(15)
    const g9 = runProjection({ simulations: 8, seed: 123, scenario: g9Scenario })
    renderWithRouter(
      <ProjectionPanel result={g9} status="ready" onRetry={vi.fn()} scenario={g9Scenario} onScenarioChange={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /Exportar projeções do cenário G-9 em CSV/ }))

    const [g6Name, g9Name] = download.filenames()
    expect(g6Name).toMatch(/^projecoes-g6-\d{8}-\d{4}\.csv$/)
    expect(g9Name).toMatch(/^projecoes-g9-\d{8}-\d{4}\.csv$/)

    const g6Lines = (await readBlobText(download.blobs[0]!)).split('\r\n')
    const g9Lines = (await readBlobText(download.blobs[1]!)).split('\r\n')
    expect(g6Lines[0]).toBe('# linha_libertadores,6')
    expect(g6Lines[2]).toBe('# sudamericana,7-12')
    expect(g9Lines[0]).toBe('# linha_libertadores,9')
    expect(g9Lines[1]).toBe('# limite_direto,6')
    expect(g9Lines[2]).toBe('# sudamericana,10-15')
    expect(g9Lines[3]).toBe('# cenario,copaDoBrasilCampeaoDevolvido=true;copaDoBrasilViceDevolvido=true;libertadoresCampeaoDevolvido=true;sudamericanaCampeaoDevolvido=true')
  })
})
