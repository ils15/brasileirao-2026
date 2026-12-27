import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Projection2027Section } from './Projection2027Section'
import { runProjection2027Raw } from './projection2027'
import { deriveProjection2027Result } from './projection2027Derived'
import { computeProjection2027InputHash, projection2027GeneratedAt } from './projection2027InputHash'
import { projection2027Promoted } from './projection2027Meta'
import { LEGACY_LIBERTADORES_SCENARIO, scenarioForLine, SIMULATION_SEED } from './projectionConfig'
import { ANALYTICAL_CUTOFF_UTC } from './sourceMetadata'
import { scenarioCountsFrom, type RawProjectionResult } from './projectionDerived'

const RAW: RawProjectionResult = runProjection2027Raw({ simulations: 32, seed: 2027, backtestSimulations: 10 })
const SIMULATIONS = RAW.simulations

/** Documento no contrato de `public/projecoes.json` (schema 2), a partir do bruto real. */
function snapshotDocument(inputHash: string = computeProjection2027InputHash()): Record<string, unknown> {
  return {
    schemaVersion: 2,
    generatedAt: projection2027GeneratedAt(),
    simulations: RAW.simulations,
    seed: RAW.seed,
    backtestSimulations: 10,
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

function jsonResponse(body: unknown, init: { ok?: boolean; status?: number } = {}): Response {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
  } as unknown as Response
}

class FakeWorker {
  static instances: FakeWorker[] = []
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: (() => void) | null = null
  onmessageerror: (() => void) | null = null
  readonly posted: unknown[] = []
  terminated = false

  constructor() {
    FakeWorker.instances.push(this)
  }

  postMessage(message: unknown): void {
    this.posted.push(message)
  }

  terminate(): void {
    this.terminated = true
  }

  emitMessage(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent)
  }

  emitError(): void {
    this.onerror?.()
  }
}

function latestWorker(): FakeWorker {
  const worker = FakeWorker.instances.at(-1)
  if (!worker) throw new Error('Nenhum worker foi criado.')
  return worker
}

const percent = new Intl.NumberFormat('pt-BR', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

function rowFor(clubName: string): HTMLTableRowElement {
  const cell = screen.getByRole('rowheader', { name: new RegExp(clubName) })
  return cell.closest('tr')!
}

describe('Projection2027Section', () => {
  beforeEach(() => {
    FakeWorker.instances = []
    vi.stubGlobal('Worker', FakeWorker as unknown as typeof Worker)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('adota o snapshot publicado válido, sem instanciar o worker', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(snapshotDocument())))
    render(<Projection2027Section />)

    expect(screen.getByRole('heading', { name: 'Projeções 2027 · pré-temporada' })).toBeInTheDocument()
    expect(screen.getByText(/Janela provisória/)).toBeInTheDocument()
    const table = await screen.findByRole('table')
    expect(FakeWorker.instances).toHaveLength(0)

    // 20 clubes + cabeçalho, ordenados por pontos esperados decrescentes.
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(21)
    const derived = deriveProjection2027Result(RAW, LEGACY_LIBERTADORES_SCENARIO)
    const sorted = [...derived.clubs].sort((left, right) =>
      right.expectedPoints - left.expectedPoints
      || right.title - left.title
      || left.club.localeCompare(right.club, 'pt-BR'))
    expect(within(rows[1]!).getByRole('rowheader', { name: new RegExp(sorted[0]!.club) })).toBeInTheDocument()

    // Metadados e proveniência do artefato.
    expect(screen.getByText(String(SIMULATIONS))).toBeInTheDocument()
    expect(screen.getByText(String(RAW.seed))).toBeInTheDocument()
    const expectedDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(new Date(projection2027GeneratedAt()))
    expect(screen.getByText((_, element) =>
      element?.tagName === 'SPAN' && element.textContent === `Números publicados pelo pipeline em ${expectedDate}`)).toBeInTheDocument()
    expect(screen.queryByText('Calculado agora neste navegador')).not.toBeInTheDocument()

    // Promovidos destacados e tratamento do prior listado.
    const promoted = projection2027Promoted()
    expect(within(table).getAllByText('Promovido')).toHaveLength(promoted.length)
    for (const id of promoted) {
      const club = derived.clubs.find((entry) => entry.id === id)!
      expect(screen.getByTitle(new RegExp(`${club.club}.*${club.prior === 'historical' ? 'prior histórico decaído' : 'média da liga'}`))).toBeInTheDocument()
      expect(screen.getAllByText(new RegExp(club.club)).length).toBeGreaterThan(0)
    }
    const promotedNote = screen.getByText(/Promovidos \(sem 2026 na Série A\)/).closest('p')!
    expect(promotedNote.textContent).toContain('prior histórico decaído')
    expect(promotedNote.textContent).toContain('média da liga')
  })

  it('troca o cenário G-5…G-9 e redesenha as probabilidades derivadas do mesmo bruto', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(snapshotDocument())))
    const user = userEvent.setup()
    render(<Projection2027Section />)
    const table = await screen.findByRole('table')
    const derivedLegacy = deriveProjection2027Result(RAW, LEGACY_LIBERTADORES_SCENARIO)
    const top = [...derivedLegacy.clubs].sort((left, right) => right.expectedPoints - left.expectedPoints)[0]!
    const legacyRow = within(table).getByRole('rowheader', { name: new RegExp(top.club) }).closest('tr')!
    const legacyCells = within(legacyRow).getAllByRole('cell')
    const zonesText = (): string => document.querySelector('.br27-proj-zones')!.textContent ?? ''
    expect(legacyCells[2]!.textContent).toContain(percent.format(top.libertadores))
    expect(zonesText()).toContain('Libertadores 1º–6º')

    await user.selectOptions(screen.getByLabelText(/Linha da Libertadores/), '9')
    expect(zonesText()).toContain('Libertadores 1º–9º')
    const derivedNine = deriveProjection2027Result(RAW, scenarioForLine(9))
    const topNine = derivedNine.clubs.find((club) => club.id === top.id)!
    const nineRow = rowFor(top.club)
    const nineCells = within(nineRow).getAllByRole('cell')
    expect(nineCells[2]!.textContent).toContain(percent.format(topNine.libertadores))
    expect(nineCells[3]!.textContent).toContain(percent.format(topNine.sudamericana))
    expect(within(table).getByRole('columnheader', { name: /Libertadores \(1º–9º\)/ })).toBeInTheDocument()
    expect(FakeWorker.instances).toHaveLength(0)
  })

  it('cai no worker 2027 quando o artefato falta e publica o resultado recebido', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({}, { ok: false, status: 404 })))
    render(<Projection2027Section />)

    await vi.waitFor(() => expect(FakeWorker.instances).toHaveLength(1))
    expect(latestWorker().posted).toEqual([{ type: 'run', season: 2027 }])
    expect(screen.getByText('Carregando simulações…')).toBeInTheDocument()

    act(() => latestWorker().emitMessage(RAW))
    const table = await screen.findByRole('table')
    expect(latestWorker().terminated).toBe(true)
    expect(screen.getByText('Calculado agora neste navegador')).toBeInTheDocument()
    expect(screen.queryByText(/Números publicados pelo pipeline/)).not.toBeInTheDocument()
    expect(within(table).getAllByRole('row')).toHaveLength(21)
    expect(screen.getByText(new RegExp(`^${SIMULATIONS}`))).toBeInTheDocument()
  })

  it('descarta artefato com inputHash divergente e recorre ao worker', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(snapshotDocument('0123456789abcdef'))))
    render(<Projection2027Section />)

    await vi.waitFor(() => expect(FakeWorker.instances).toHaveLength(1))
    expect(latestWorker().posted).toEqual([{ type: 'run', season: 2027 }])
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    act(() => latestWorker().emitMessage(RAW))
    expect(await screen.findByRole('table')).toBeInTheDocument()
  })

  it('mostra erro com retry quando fetch e worker falham', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}, { ok: false, status: 404 }))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<Projection2027Section />)

    await vi.waitFor(() => expect(FakeWorker.instances).toHaveLength(1))
    act(() => latestWorker().emitError())
    expect(screen.getByRole('alert')).toHaveTextContent(/Não foi possível executar as simulações/)
    expect(screen.queryByRole('table')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => expect(FakeWorker.instances).toHaveLength(2))
    expect(latestWorker().posted).toEqual([{ type: 'run', season: 2027 }])
  })

  it('trata falha de rede no fetch também caindo no worker 2027', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('rede fora') }))
    render(<Projection2027Section />)
    await vi.waitFor(() => expect(FakeWorker.instances).toHaveLength(1))
    expect(latestWorker().posted).toEqual([{ type: 'run', season: 2027 }])
    act(() => latestWorker().emitMessage(RAW))
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(SIMULATION_SEED).toBe(20_261_104)
  })
})
