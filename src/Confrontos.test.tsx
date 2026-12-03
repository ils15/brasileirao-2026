import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRoundPanel } from './NextRoundPanel'
import { HeadToHeadPanel } from './HeadToHeadPanel'
import { TeamAnalysisPanel } from './TeamAnalysisPanel'
import { ProjectionProvider } from './ProjectionContext'
import { currentClubs } from './projectionData'
import { matchProbabilities } from './matchProbabilities'
import { getHeadToHeadSummary } from './seasonStats'
import { twoRoundPendingFixtures } from './fixtureSamples'
import { seasonFacts } from './seasonFacts'
import { snapshotDocument } from './projectionsSnapshotFixture'

afterEach(() => vi.unstubAllGlobals())

describe('painel da próxima rodada', () => {
  it('abre na menor rodada pendente com λ e probabilidades por jogo', () => {
    render(<NextRoundPanel fixtures={twoRoundPendingFixtures} />)
    // Rodadas derivadas da amostra injetada: nenhum teste depende do que
    // ainda falta no pacote (a temporada pode estar encerrada).
    const pendingRounds = [...new Set(twoRoundPendingFixtures.map(({ round }) => round))].sort(
      (left, right) => Number.parseInt(left, 10) - Number.parseInt(right, 10),
    )
    const firstRound = pendingRounds[0]!
    const firstRoundFixtures = twoRoundPendingFixtures.filter(({ round }) => round === firstRound)
    const select = screen.getByRole('combobox', { name: 'Selecionar rodada pendente' })
    expect(select).toHaveValue(firstRound)
    expect(within(select).getByRole('option', { name: new RegExp(`Rodada ${firstRound} · ${firstRoundFixtures.length} jogos?`) })).toBeInTheDocument()

    const matches = screen.getAllByRole('article')
    expect(matches).toHaveLength(firstRoundFixtures.length)
    const match = matches[0]!
    // λ explícito para os dois lados
    expect(within(match).getAllByText(/^λ /)).toHaveLength(2)
    // Barra com rótulo acessível contendo as três probabilidades
    const fixture = firstRoundFixtures[0]!
    const { probabilities } = matchProbabilities(fixture.home, fixture.away)
    const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 })
    expect(within(match).getByRole('img')).toHaveAttribute('aria-label', expect.stringContaining(percent.format(probabilities[0])))
  })

  it('troca de rodada e mostra os jogos da rodada pendente escolhida', async () => {
    const user = userEvent.setup()
    render(<NextRoundPanel fixtures={twoRoundPendingFixtures} />)
    // Rodada-alvo derivada da amostra: a última, diferente da inicial.
    const rounds = [...new Set(twoRoundPendingFixtures.map(({ round }) => round))].sort(
      (left, right) => Number.parseInt(left, 10) - Number.parseInt(right, 10) || left.localeCompare(right),
    )
    const targetRound = rounds[rounds.length - 1]!
    const select = screen.getByRole('combobox', { name: 'Selecionar rodada pendente' })
    await user.selectOptions(select, targetRound)
    expect(select).toHaveValue(targetRound)
    const targetFixtures = twoRoundPendingFixtures.filter(({ round }) => round === targetRound)
    expect(screen.getAllByRole('article')).toHaveLength(targetFixtures.length)
    expect(screen.getAllByRole('img')).toHaveLength(targetFixtures.length)
    // Cada artigo tem os dois λ e a nota de metodologia segue no painel
    for (const match of screen.getAllByRole('article')) {
      expect(within(match).getAllByText(/^λ /)).toHaveLength(2)
    }
    expect(screen.getByText(/não são previsões de placar nem odds/)).toBeInTheDocument()
  })

  it('soma das probabilidades de resultado fecha em 1 em todos os jogos da rodada aberta', () => {
    render(<NextRoundPanel fixtures={twoRoundPendingFixtures} />)
    for (const fixture of twoRoundPendingFixtures) {
      const { probabilities } = matchProbabilities(fixture.home, fixture.away)
      const sum = probabilities.reduce((total, value) => total + value, 0)
      expect(sum).toBeCloseTo(1, 12)
    }
  })

  it('declara a temporada encerrada sem combobox fantasma nem confrontos', () => {
    render(<NextRoundPanel fixtures={[]} />)

    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Temporada encerrada')
    expect(status).toHaveTextContent(
      `Todos os ${seasonFacts.scheduledCount} jogos do calendário foram disputados — não há confronto pendente.`,
    )
    expect(screen.queryByRole('combobox', { name: 'Selecionar rodada pendente' })).not.toBeInTheDocument()
    expect(screen.queryAllByRole('article')).toHaveLength(0)
  })
})

describe('painel de confronto direto', () => {
  it('mostra barra de retrospecto, timeline e filtros de período para Flamengo × Palmeiras', async () => {
    const user = userEvent.setup()
    render(<HeadToHeadPanel />)
    const summary = getHeadToHeadSummary('flamengo', 'palmeiras')
    const nameOf = (id: string): string => currentClubs.find(({ id: clubId }) => clubId === id)!.club
    // Agregado H/E/F e gols derivados dos encontros do período: os números
    // acompanham o pacote em vez de cravar contadores de temporada.
    const outcomeOf = (matches: typeof summary.matches) => {
      const total = { winsA: 0, draws: 0, winsB: 0, goalsA: 0, goalsB: 0 }
      for (const match of matches) {
        const scoredA = match.home === 'flamengo' ? match.homeGoals : match.awayGoals
        const scoredB = match.home === 'palmeiras' ? match.homeGoals : match.awayGoals
        if (scoredA > scoredB) total.winsA += 1
        else if (scoredA === scoredB) total.draws += 1
        else total.winsB += 1
        total.goalsA += scoredA
        total.goalsB += scoredB
      }
      return { ...total, matches: matches.length }
    }
    const barLabel = (outcome: ReturnType<typeof outcomeOf>): string =>
      `Retrospecto direto: Vitórias de Flamengo ${outcome.winsA}, Empates ${outcome.draws}, Vitórias de Palmeiras ${outcome.winsB}`
    const periodText = (from: number, to: number): string => {
      const outcome = outcomeOf(summary.matches.filter(({ seasonYear }) => seasonYear >= from && seasonYear <= to))
      return `Período ${from}–${to}: ${outcome.matches === 1 ? '1 encontro' : `${outcome.matches} encontros`} · gols ${outcome.goalsA}–${outcome.goalsB} (Flamengo primeiro)`
    }
    const from2012 = summary.matches.filter(({ seasonYear }) => seasonYear >= 2012 && seasonYear <= 2026)
    const meetings2026 = summary.matches.filter(({ seasonYear }) => seasonYear === 2026)

    // Barra com contagens somadas de todos os encontros do período
    expect(screen.getByRole('img', { name: barLabel(outcomeOf(from2012)) })).toBeInTheDocument()

    const timeline = screen.getByRole('list', { name: /Timeline de encontros entre Flamengo e Palmeiras/ })
    expect(within(timeline).getAllByRole('listitem')).toHaveLength(from2012.length)

    // Todo encontro de 2026 aparece na timeline com o badge V/E/D do Flamengo
    // (clube A): o badge é conferido contra o placar real de cada encontro.
    expect(meetings2026.length).toBeGreaterThan(0)
    for (const meeting of meetings2026) {
      const item = within(timeline).getAllByRole('listitem').find((entry) =>
        entry.textContent?.includes(String(meeting.seasonYear))
        && entry.textContent?.includes(`${meeting.homeGoals}–${meeting.awayGoals}`)
        && entry.textContent?.includes(nameOf(meeting.home))
        && entry.textContent?.includes(nameOf(meeting.away)))
      expect(item).toBeDefined()
      const scoredA = meeting.home === 'flamengo' ? meeting.homeGoals : meeting.awayGoals
      const scoredB = meeting.home === 'palmeiras' ? meeting.homeGoals : meeting.awayGoals
      expect(item!.querySelector('.meeting-badge')).toHaveTextContent(scoredA > scoredB ? 'V' : scoredA === scoredB ? 'E' : 'D')
    }

    // Presets de período: barra e resumo respondem ao filtro (default desde 2012)
    expect(document.querySelector('.h2h-summary')!.textContent).toContain(periodText(2012, 2026))
    await user.click(screen.getByRole('button', { name: 'Temporada 2026' }))
    expect(document.querySelector('.h2h-summary')!.textContent).toContain(periodText(2026, 2026))
    expect(within(timeline).getAllByRole('listitem')).toHaveLength(meetings2026.length)
    expect(screen.getByRole('img', { name: barLabel(outcomeOf(meetings2026)) })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Desde 2012' }))
    expect(document.querySelector('.h2h-summary')!.textContent).toContain(periodText(2012, 2026))
    expect(within(timeline).getAllByRole('listitem')).toHaveLength(from2012.length)

    // Com o calendário completo não existe "próximo confronto": anunciar uma
    // rodada que já foi disputada seria uma promessa falsa.
    expect(screen.queryByText(/Próximo confronto no calendário/)).not.toBeInTheDocument()
  })

  it('exibe estado vazio quando os dois selects têm o mesmo clube', async () => {
    const user = userEvent.setup()
    render(<HeadToHeadPanel />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Clube B do confronto' }), 'flamengo')
    expect(screen.getByText('Escolha dois clubes distintos')).toBeInTheDocument()
  })

  it('troca o par e recalcula a timeline', async () => {
    const user = userEvent.setup()
    render(<HeadToHeadPanel />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Clube A do confronto' }), 'gremio')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Clube B do confronto' }), 'internacional')
    const summary = getHeadToHeadSummary('gremio', 'internacional')
    const timeline = screen.getByRole('list', { name: /Timeline de encontros entre Grêmio e Internacional/ })
    expect(within(timeline).getAllByRole('listitem')).toHaveLength(summary.matches.filter(({ seasonYear }) => seasonYear >= 2012 && seasonYear <= 2026).length)
    expect(screen.getByRole('heading', { name: 'Grêmio × Internacional' })).toBeInTheDocument()
  })
})

describe('análise por clube', () => {
  it('abre no Grêmio com forma, sequência, mando e próximos jogos', async () => {
    render(<ProjectionProvider><TeamAnalysisPanel fixtures={twoRoundPendingFixtures} /></ProjectionProvider>)
    expect(screen.getByRole('heading', { name: 'Como está e para onde vai' })).toBeInTheDocument()
    // KPI de posição/pontos do snapshot
    expect(screen.getByText(/Posição e pontos no corte/)).toBeInTheDocument()
    // Forma recente com 5 dots
    expect(screen.getByText(/Últimos 5 jogos de Grêmio/)).toBeInTheDocument()
    expect(screen.getByText(/Calendário de Grêmio/)).toBeInTheDocument()
    // Casa/fora
    expect(screen.getByText('Como mandante')).toBeInTheDocument()
    expect(screen.getByText('Como visitante')).toBeInTheDocument()
    // Card de projeção degradado (sem Worker no jsdom): falha anunciada com recuperação.
    // O caminho rápido tenta `projecoes.json` antes do worker, então o status só
    // vira erro depois do fetch rejeitado — a asserção espera em vez de exigir
    // render síncrono.
    const projectionCard = await screen.findByRole('alert')
    expect(projectionCard).toHaveTextContent(/Projeção indisponível|Projeção em cálculo/)
    expect(projectionCard).toHaveTextContent('Não foi possível executar as simulações neste navegador.')
    expect(within(projectionCard).getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument()
  })

  it('troca o clube e atualiza forma, projeção e calendário', async () => {
    const user = userEvent.setup()
    render(<ProjectionProvider><TeamAnalysisPanel fixtures={twoRoundPendingFixtures} /></ProjectionProvider>)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Clube para análise individual' }), 'flamengo')
    expect(screen.getByText(/Últimos 5 jogos de Flamengo/)).toBeInTheDocument()
    expect(screen.getByText(/Calendário de Flamengo/)).toBeInTheDocument()
    const flamengo = currentClubs.find(({ id }) => id === 'flamengo')!
    expect(screen.getByText(`${flamengo.position}º · ${flamengo.points} pts`)).toBeInTheDocument()
  })

  it('com o calendário completo troca o KPI de jogos restantes por temporada encerrada', () => {
    render(<ProjectionProvider enabled={false}><TeamAnalysisPanel fixtures={[]} /></ProjectionProvider>)

    // Terminal sem worker: o destino é a posição final do pacote, não uma
    // distribuição simulada — nada de `Carregando simulações…` eterno.
    expect(screen.queryByText('Carregando simulações…')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    const gremio = currentClubs.find(({ id }) => id === 'gremio')!
    const finalCard = screen.getByText(/posição final/).closest('.team-kpi')
    expect(finalCard).not.toBeNull()
    expect(finalCard).toHaveTextContent(`${gremio.position}º · ${gremio.points} pts`)
    expect(finalCard).toHaveTextContent(`campanha final de Grêmio em ${gremio.played} jogos`)

    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Temporada encerrada')
    expect(status).toHaveTextContent(
      `Todos os ${seasonFacts.scheduledCount} jogos do calendário foram disputados — não há jogo restante para Grêmio.`,
    )
    expect(screen.queryByText(/Calendário de Grêmio/)).not.toBeInTheDocument()
    expect(screen.queryByText(/\d+ jogos? restantes?/)).not.toBeInTheDocument()
  })

  it('não anuncia carregamento eterno quando o provider está adiado', () => {
    render(<ProjectionProvider enabled={false}><TeamAnalysisPanel fixtures={twoRoundPendingFixtures} /></ProjectionProvider>)

    // Rota fora do gate de projeções: estado explícito, nunca `loading` órfão.
    expect(screen.queryByText('Carregando simulações…')).not.toBeInTheDocument()
    expect(screen.getByText('Projeções sob demanda')).toBeInTheDocument()
    expect(screen.getByText(/sem executar as simulações nesta rota/)).toBeInTheDocument()
  })

  it('com o provider ativo em modo snapshot mostra a distribuição sem worker', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => snapshotDocument(),
    }))
    vi.stubGlobal('fetch', fetchMock)
    render(
      <ProjectionProvider mode="snapshot">
        <TeamAnalysisPanel fixtures={twoRoundPendingFixtures} />
      </ProjectionProvider>,
    )

    // Estado 370/10 (fixtures pendentes): o artefato publicado basta — o painel
    // sai de `loading` e exibe os destinos sem instanciar worker.
    expect(await screen.findByText(/Destinos de Grêmio nas 40 simulações/)).toBeInTheDocument()
    expect(screen.queryByText('Carregando simulações…')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledOnce()
  })
})
