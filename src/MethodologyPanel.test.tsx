import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MethodologyPanel } from './MethodologyPanel'
import { estimateExpectedGoals, runProjection } from './projection'
import { HISTORICAL_SOURCE } from './historicalSeasons'
import { currentClubs } from './projectionData'
import { twoRoundPendingFixtures } from './fixtureSamples'
import { expectedGoalsBreakdown } from './matchModel'
import { productionTrainingMatches } from './modelBacktest'
import { advancedCoverage, advancedCoverageSummary, advancedStatsCaptureLabel, advancedStatsCaptureRelation } from './advancedStatsFacts'
import { cutoffLabel, seasonFacts } from './seasonFacts'
import { ANALYTICAL_CUTOFF_UTC } from './sourceMetadata'
/** Escapa um literal derivado dos módulos para uso em RegExp. */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

describe('aba metodologia & validação', () => {
  it('apresenta backtest, ablação e as limitações do modelo', { timeout: 30_000 }, () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    render(<MethodologyPanel result={result} status="ready" onRetry={vi.fn()} />)

    expect(screen.getByRole('heading', { name: 'Metodologia & Validação' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Backtest walk-forward 2012–2025' })).toBeInTheDocument()
    expect(screen.getByText(/Em .* jogos futuros não usados no ajuste/)).toBeInTheDocument()
    expect(screen.getByText(/Brier dos grupos finais por posição/)).toBeInTheDocument()
    const backtestSummary = screen.getByText(/Esses Brier medem a política walk-forward/i)
    expect(backtestSummary).toHaveTextContent(new RegExp(`k=${result.featureBacktest.productionShrinkageMatches}.*selecionado para a temporada 2025 usando apenas os anos anteriores.*Não há validação externa independente`, 'i'))
    expect(screen.getByText(/base de treino efetiva/i)).toBeInTheDocument()
    expect(screen.getByText(/5\.319 placares de 2012–2025/)).toBeInTheDocument()
    expect(screen.getByText(/2003–2011.*apenas para retrospecto H2H.*nunca entram em treino, projeção, calibração ou backtest/i)).toBeInTheDocument()
    expect(screen.getByText(new RegExp(HISTORICAL_SOURCE.sha256))).toBeInTheDocument()
    expect(screen.getByText(/tabelas finais independentes CBF cobrem 2021–2025/)).toBeInTheDocument()
    expect(screen.getByText(/Figueirense: tabela final RSSSF 2004 indica 45 jogos, mas a lista de resultados e OpenFootball registram 46/)).toBeInTheDocument()
    expect(screen.getByText(/Brasiliense–Vasco de 24\/04\/2005: OpenFootball preserva 2–2 jogado, enquanto a tabela RSSSF registra 0–1 por decisão administrativa/)).toBeInTheDocument()
    const officialRule = screen.getByText('Norma oficial:').closest('p')!
    expect(officialRule).toHaveTextContent(/pontos.*vitórias.*saldo.*gols pró.*confronto direto.*menos cartões vermelhos.*menos cartões amarelos.*sorteio/i)
    expect(officialRule).toHaveTextContent(/confronto direto entre dois clubes.*pontos.*saldo.*para três ou mais clubes, o confronto direto não se aplica/i)
    const implementedComparator = screen.getByText('Comparador analítico implementado:').closest('p')!
    expect(implementedComparator).toHaveTextContent(/dois clubes.*pontos.*saldo.*gols pró.*sorteio antes dos cartões.*três ou mais clubes.*disciplina estimada/i)
    expect(implementedComparator).toHaveTextContent(/cartões reais disponíveis no snapshot 365scores.*cartões projetados pela taxa por jogo, não simulados partida a partida/i)
    expect(implementedComparator).toHaveTextContent(/não reproduz integralmente o Art\. 15 nem certifica uma classificação oficial/i)
    const temporalLimit = screen.getByText('Limite temporal:').closest('p')!
    expect(temporalLimit).toHaveTextContent(new RegExp(`snapshot 365scores.*${advancedStatsCaptureLabel}.*${advancedStatsCaptureRelation}.*${ANALYTICAL_CUTOFF_UTC}.*não tem cobertura temporal por partida suficiente.*não certificam o desempate oficial no corte`, 'i'))
    expect(temporalLimit).toHaveTextContent(advancedCoverageSummary())
    const coverage = advancedCoverage()
    expect(temporalLimit).toHaveTextContent(coverage.status === 'partial' ? 'cobertura parcial' : coverage.status === 'complete' ? 'cobertura completa' : 'sem registros na fonte')
    // O exemplo de simulação é ilustrativo do corte: o rótulo vem do módulo de
    // dados (nenhuma data cravada) e nada ali afirma resultado atual de clube.
    const illustrative = screen.getByText(/Ilustração de leitura/).closest('p')!
    const cutoffSuffix = seasonFacts.remainingCount > 0 ? ' e dos confrontos ainda pendentes' : ', sem confronto pendente a partir daí'
    expect(illustrative).toHaveTextContent(new RegExp(`registrados até ${escapeRegExp(cutoffLabel)}${escapeRegExp(cutoffSuffix)}`))
    expect(illustrative).toHaveTextContent(/aproximada, de um corte anterior, não derivada deste pacote e não referente a nenhum clube deste corte/i)
    expect(illustrative).not.toHaveTextContent(/rodada \d+|pts e \d+ jogos|3–1 sobre/)
    expect(cutoffLabel).not.toMatch(/\d{4}-\d{2}-\d{2}T/) // rótulo legível do corte, não literal ISO
  })

  it('apresenta os quatro modelos de ablação em cada dobra temporal sem sugerir ganho consistente', () => {
    render(<MethodologyPanel result={runProjection({ simulations: 8, seed: 123 })} status="ready" onRetry={vi.fn()} />)

    const ablation = screen.getByRole('region', { name: /Ablação temporal de recursos/ })
    expect(within(ablation).getByRole('columnheader', { name: /BASELINE/ })).toBeInTheDocument()
    expect(within(ablation).getByRole('columnheader', { name: /BRIER CASA\/FORA/ })).toBeInTheDocument()
    expect(within(ablation).getByRole('columnheader', { name: /BRIER H2H/ })).toBeInTheDocument()
    expect(within(ablation).getByRole('columnheader', { name: /BRIER COMBINADO/ })).toBeInTheDocument()
    expect(within(ablation).getByRole('row', { name: /2023/ })).toHaveTextContent('0,616')
    expect(screen.getByText(/H2H é apenas contexto e tem peso zero na projeção/)).toBeInTheDocument()
    expect(screen.getByText(/não mostram melhoria consistente/)).toBeInTheDocument()
  })

  it('exibe a tabela de forças por clube e mando com as 20 linhas', () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    render(<MethodologyPanel result={result} status="ready" onRetry={vi.fn()} />)
    const table = screen.getByRole('region', { name: 'Forças de ataque e defesa por clube e mando' })
    expect(table.querySelectorAll('tbody tr')).toHaveLength(20)
    expect(screen.getByText(/média da liga na base de treino/i)).toBeInTheDocument()
  })

  it('exibe o bloco do blend xG × gols com os pesos candidatos e o peso de produção', { timeout: 30_000 }, () => {
    render(<MethodologyPanel result={runProjection({ simulations: 8, seed: 123 })} status="ready" onRetry={vi.fn()} />)

    const region = screen.getByRole('region', { name: /Brier do blend xG por peso/ })
    expect(within(region).getByRole('columnheader', { name: /PESO DO xG/ })).toBeInTheDocument()
    expect(within(region).getByRole('columnheader', { name: /BRIER ACUMULADO/ })).toBeInTheDocument()
    // Modelos puros delimitam a tabela; o melhor peso medido aparece marcado
    expect(within(region).getByRole('row', { name: /só gols/ })).toBeInTheDocument()
    expect(within(region).getByRole('row', { name: /só xG/ })).toBeInTheDocument()
    expect(within(region).getAllByRole('row', { name: /melhor/ }).length).toBe(1)
    // Produção declara o peso fixado (w = 0,15 adotado no corte nov/2026)
    expect(screen.getByText(/Produção usa w = 0,150/)).toBeInTheDocument()
    // A prosa estática deriva o instante e a relação da captura do módulo de
    // dados: nada de data literal (o snapshot muda a cada coleta da fonte).
    const captureSentence = `capturado em ${advancedStatsCaptureLabel}, ${advancedStatsCaptureRelation}, sem timestamp temporal por partida`
    expect(captureSentence).not.toMatch(/\d{4}-\d{2}-\d{2}T/) // data do módulo, não literal ISO
    expect(screen.getByText(new RegExp(`${escapeRegExp(captureSentence)}.*t−1 descreve apenas a separação das rodadas.*não comprova`))).toBeInTheDocument()
  })

  it('o exemplo numérico do λ é rastreável e bate com o λ de produção (blend incluído)', () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    render(<MethodologyPanel result={result} status="ready" onRetry={vi.fn()} fixtures={twoRoundPendingFixtures} />)

    const fixture = twoRoundPendingFixtures[0]!
    const homeName = currentClubs.find(({ id }) => id === fixture.home)!.club
    const awayName = currentClubs.find(({ id }) => id === fixture.away)!.club
    expect(screen.getByRole('heading', { name: new RegExp(`De onde vem o λ de ${homeName} × ${awayName}`) })).toBeInTheDocument()

    // O λ exibido no exemplo é o mesmo caminho da produção
    const breakdown = expectedGoalsBreakdown(fixture.home, fixture.away, productionTrainingMatches, 2026, result.featureBacktest.productionShrinkageMatches)
    const decimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
    const steps = screen.getByText(/Decomposição em gols:/).closest('li')!
    expect(steps).toHaveTextContent(`= ${decimal.format(breakdown.expected.home)}`)
    // Blend ativo: o exemplo mostra o λ final de produção (gols + xG)
    const blendStep = screen.getByText(/Blend com xG:/).closest('li')!
    expect(blendStep).toHaveTextContent(`= ${decimal.format(estimateExpectedGoals(fixture.home, fixture.away).home)}`)
  })

  it('sem confronto pendente, o exemplo do λ vira aviso de temporada encerrada sem quebrar a aba', () => {
    const result = runProjection({ simulations: 8, seed: 123 })
    render(<MethodologyPanel result={result} status="ready" onRetry={vi.fn()} fixtures={[]} />)

    expect(screen.getByRole('heading', { name: 'Metodologia & Validação' })).toBeInTheDocument()
    // O restante da aba continua: backtest, ablação e forças não dependem de jogos pendentes.
    expect(screen.getByRole('heading', { name: 'Backtest walk-forward 2012–2025' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Forças de ataque e defesa por clube e mando' })).toBeInTheDocument()

    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Temporada encerrada')
    expect(status).toHaveTextContent(
      `Todos os ${seasonFacts.scheduledCount} jogos do calendário foram disputados — não há confronto pendente para exemplificar o cálculo de λ.`,
    )
    expect(screen.queryAllByText(/^De onde vem o λ de /)).toHaveLength(0)

    // A prosa de método acompanha o estado: sem confronto pendente não se fala
    // em adiados nem em jogos "que permanecem".
    expect(screen.getByText(/como não há confronto pendente, cada um devolve a tabela final do snapshot/)).toBeInTheDocument()
    expect(screen.getByText(/todos disputados, sem confronto pendente/)).toBeInTheDocument()
    expect(screen.queryByText(/confrontos informados \(incluindo os adiados\)/)).not.toBeInTheDocument()
    expect(screen.queryByText(/dos quais \d+ permanecem/)).not.toBeInTheDocument()
  })

  it('mantém o destino #estatisticas disponível nos estados loading e error', () => {
    const { rerender } = render(<MethodologyPanel result={null} status="loading" onRetry={vi.fn()} />)
    expect(document.getElementById('estatisticas')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Carregando simulações')

    rerender(<MethodologyPanel result={null} status="error" onRetry={vi.fn()} />)
    expect(document.getElementById('estatisticas')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível executar as simulações')
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument()
  })
})
