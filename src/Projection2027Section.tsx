import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { AsyncStatus, SIMULATIONS_LOADING, SIMULATIONS_UNAVAILABLE } from './AsyncStatus'
import { EmptyState } from './EmptyState'
import { EXPECTED_SIMULATION_COUNT, PROJECTION_TIMEOUT_MS } from './ProjectionContext'
import { parseProjectionsSnapshotEntry } from './projectionsSnapshot'
import type { RawProjectionResult } from './projectionDerived'
import {
  LEGACY_LIBERTADORES_SCENARIO,
  LIBERTADORES_LINES,
  SIMULATION_SEED,
  resolveLibertadoresZones,
  scenarioForLine,
  type LibertadoresScenario,
} from './projectionConfig'
import { deriveProjection2027Result, type Projection2027Club } from './projection2027Derived'
import type { ProbabilityInterval } from './pointsDistribution'

/**
 * Projeções de pré-temporada da Série A 2027 expostas na rota `/` (calendário
 * 2027). Mesmo motor, mesma semente e mesma derivação de cenários G-5…G-9 da
 * projeção 2026; o caminho rápido lê `public/projecoes-2027.json` (gerado pelo
 * pipeline com 500 mil simulações) e, se o artefato faltar ou o hash divergir,
 * o `projection.worker.ts` recalcula a temporada 2027 no navegador.
 */

/** Caminho sob o base path do Pages (`/painel-brasileirao/projecoes-2027.json`). */
export const PROJECTION_2027_SNAPSHOT_URL = `${import.meta.env.BASE_URL}projecoes-2027.json`
const SNAPSHOT_FETCH_TIMEOUT_MS = 5_000

type LoadStatus = 'loading' | 'ready' | 'error'
type Projection2027Source = 'snapshot' | 'worker'

const percent = new Intl.NumberFormat('pt-BR', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})
const points = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const integer = new Intl.NumberFormat('pt-BR')
const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' })

function dateLabel(iso: string | null): string | null {
  if (iso === null) return null
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : dateFormat.format(date)
}

function zoneSummary(scenario: LibertadoresScenario): { zones: ReturnType<typeof resolveLibertadoresZones>; text: string } {
  const zones = resolveLibertadoresZones(scenario)
  return {
    zones,
    text: `Libertadores 1º–${zones.libertadoresTo}º (${zones.directTo} diretas + ${zones.libertadoresTo - zones.directTo} na pré) · Sul-Americana ${zones.sudamericanaFrom}º–${zones.sudamericanaTo}º · Rebaixamento 17º–20º`,
  }
}

function priorDescription(club: Projection2027Club): string {
  return club.prior === 'historical'
    ? `prior histórico decaído (${club.historicalMatches} jogos em 2012–2025)`
    : 'sem histórico modelável em 2012–2025: prior = média da liga'
}

function ProbabilityCell({ interval, label }: { interval: ProbabilityInterval; label: string }): JSX.Element {
  return (
    <td className="numeric" title={`IC 95%: ${percent.format(interval.lower95)}–${percent.format(interval.upper95)}`}>
      {percent.format(interval.probability)}
      <span className="sr-only">
        {` (${label}; IC 95% de ${percent.format(interval.lower95)} a ${percent.format(interval.upper95)})`}
      </span>
    </td>
  )
}

function sortClubs(clubs: readonly Projection2027Club[]): Projection2027Club[] {
  return [...clubs].sort((left, right) =>
    right.expectedPoints - left.expectedPoints
    || right.title - left.title
    || left.club.localeCompare(right.club, 'pt-BR'))
}

export function Projection2027Section(): JSX.Element {
  const [rawResult, setRawResult] = useState<RawProjectionResult | null>(null)
  const [status, setStatus] = useState<LoadStatus>('loading')
  const [source, setSource] = useState<Projection2027Source | null>(null)
  const [generatedAt, setGeneratedAt] = useState<string | null>(null)
  const [scenario, setScenario] = useState<LibertadoresScenario>(LEGACY_LIBERTADORES_SCENARIO)
  const [attempt, setAttempt] = useState(0)
  const rawRef = useRef<RawProjectionResult | null>(null)

  useEffect(() => {
    let cancelled = false
    let settled = false
    let worker: Worker | null = null
    let watchdog: ReturnType<typeof setTimeout> | undefined
    const controller = new AbortController()

    const clearWatchdog = (): void => {
      if (watchdog === undefined) return
      clearTimeout(watchdog)
      watchdog = undefined
    }

    const fail = (): void => {
      if (cancelled || settled) return
      settled = true
      clearWatchdog()
      worker?.terminate()
      // Um resultado bom anterior permanece visível (degradação, não apagão).
      setStatus('error')
    }

    const adoptSnapshot = (raw: RawProjectionResult, snapshotGeneratedAt: string): void => {
      settled = true
      rawRef.current = raw
      setRawResult(raw)
      setSource('snapshot')
      setGeneratedAt(snapshotGeneratedAt)
      setStatus('ready')
    }

    const startWorker = (): void => {
      if (typeof Worker === 'undefined') {
        fail()
        return
      }
      let created: Worker
      try {
        created = new Worker(new URL('./projection.worker.ts', import.meta.url), { type: 'module' })
      } catch {
        fail()
        return
      }
      worker = created
      watchdog = setTimeout(fail, PROJECTION_TIMEOUT_MS)
      created.onmessage = (event: MessageEvent<RawProjectionResult>): void => {
        if (cancelled || settled) return
        settled = true
        clearWatchdog()
        rawRef.current = event.data
        setRawResult(event.data)
        setSource('worker')
        setGeneratedAt(null)
        setStatus('ready')
        created.terminate()
      }
      created.onerror = (): void => fail()
      created.onmessageerror = (): void => fail()
      created.postMessage({ type: 'run', season: 2027 })
    }

    const bootstrap = async (): Promise<void> => {
      setStatus('loading')
      const timeout = setTimeout(() => controller.abort(), SNAPSHOT_FETCH_TIMEOUT_MS)
      try {
        const response = await fetch(PROJECTION_2027_SNAPSHOT_URL, { cache: 'default', signal: controller.signal })
        if (cancelled || settled) return
        if (response.ok) {
          const value: unknown = await response.json()
          if (cancelled || settled) return
          const snapshot = parseProjectionsSnapshotEntry(value)
          if (snapshot !== null) {
            const { computeProjection2027InputHash } = await import('./projection2027InputHash')
            if (cancelled || settled) return
            if (snapshot.inputHash === computeProjection2027InputHash()) {
              adoptSnapshot(snapshot.raw, snapshot.generatedAt)
              return
            }
          }
        }
      } catch {
        // Falha no caminho rápido é esperada; o worker assume.
      } finally {
        clearTimeout(timeout)
      }
      if (cancelled || settled) return
      startWorker()
    }

    void bootstrap()

    return () => {
      cancelled = true
      settled = true
      clearWatchdog()
      controller.abort()
      worker?.terminate()
    }
  }, [attempt])

  const result = useMemo(
    () => (rawResult ? deriveProjection2027Result(rawResult, scenario) : null),
    [rawResult, scenario],
  )
  const sortedClubs = useMemo(() => (result ? sortClubs(result.clubs) : []), [result])
  const promotedClubs = useMemo(() => (result ? result.clubs.filter((club) => club.promoted) : []), [result])
  const { zones, text: zonesText } = zoneSummary(scenario)
  const effectiveZones = result?.libertadoresZones ?? zones
  const refreshing = status === 'loading' && result !== null
  const degraded = status === 'error' && result !== null
  const snapshotLabel = source === 'snapshot' ? dateLabel(generatedAt) : null
  const retry = useCallback(() => setAttempt((count) => count + 1), [])

  return (
    <section className="br27-projections" id="projecoes-2027" aria-labelledby="br27-proj-title">
      <div className="br27-proj-heading">
        <p className="br27-eyebrow">PRÉ-TEMPORADA 2027</p>
        <h2 id="br27-proj-title">Projeções 2027 · pré-temporada</h2>
        <p className="br27-proj-lead">
          Probabilidades de título, Libertadores, Sul-Americana e rebaixamento, e pontos esperados dos 20 clubes
          nas 38 rodadas da Série A 2027, simuladas sem nenhum resultado de 2027.
        </p>
      </div>

      <p className="br27-notice">
        <strong>Janela provisória:</strong> as 380 partidas vêm da tabela básica da CBF 2027 — datas são janelas
        não confirmadas, com horários e locais pendentes. As projeções são condicionadas a esse calendário e a
        nenhum resultado de 2027 foi atribuído.
      </p>

      <div className="br27-proj-meta" aria-label="Parâmetros da projeção 2027">
        <span><strong>{integer.format(result?.simulations ?? EXPECTED_SIMULATION_COUNT)}</strong> simulações</span>
        <span><strong>{result?.seed ?? SIMULATION_SEED}</strong> semente fixa</span>
        <span><strong>2012–2025 + 2026 final</strong> base de treino</span>
        <span><strong>λ congelado em 2026</strong> última temporada encerrada</span>
        {source === 'snapshot' && (
          <span>
            <strong>Números publicados pelo pipeline</strong>
            {snapshotLabel === null ? '' : ` em ${snapshotLabel}`}
          </span>
        )}
        {source === 'worker' && <span><strong>Calculado agora neste navegador</strong></span>}
      </div>

      <div className="br27-proj-controls">
        <label htmlFor="br27-proj-scenario">
          Linha da Libertadores (cenário de vagas)
          <select
            id="br27-proj-scenario"
            value={String(effectiveZones.libertadoresTo)}
            disabled={refreshing}
            onChange={(event) => setScenario(scenarioForLine(Number(event.currentTarget.value)))}
          >
            {LIBERTADORES_LINES.map((line) => (
              <option key={line} value={String(line)}>G-{line}</option>
            ))}
          </select>
        </label>
        <p className="br27-proj-zones" aria-live="polite">{zonesText}</p>
      </div>

      {status === 'loading' && result === null && <AsyncStatus phase="loading" message={SIMULATIONS_LOADING} />}
      {refreshing && (
        <p className="projection-refresh-status" role="status">
          Recalculando {integer.format(EXPECTED_SIMULATION_COUNT)} simulações…
        </p>
      )}
      {status === 'error' && (
        <AsyncStatus
          phase="error"
          message={degraded
            ? `${SIMULATIONS_UNAVAILABLE} Exibindo o último resultado concluído; as probabilidades abaixo não foram atualizadas.`
            : `${SIMULATIONS_UNAVAILABLE} Nenhum percentual foi substituído por estimativa manual.`}
          onRetry={retry}
        />
      )}
      {status === 'ready' && (
        <p className="sr-only" role="status">
          Projeção 2027 concluída: {integer.format(result?.simulations ?? EXPECTED_SIMULATION_COUNT)} simulações disponíveis.
        </p>
      )}

      {result && (
        <>
          {sortedClubs.length === 0 ? (
            <EmptyState
              title="Nenhum clube na projeção 2027"
              description="O artefato não trouxe clubes; use Tentar novamente para recalcular no navegador."
            />
          ) : (
            <>
              <p className="br27-proj-scroll-hint">Deslize a tabela para o lado para ver as probabilidades →</p>
              <div
                className="table-scroll br27-proj-scroll"
                role="region"
                aria-label="Projeções 2027 por clube; role para rolagem horizontal em telas pequenas"
                tabIndex={0}
              >
                <table className="br27-proj-table">
                  <thead>
                    <tr>
                      <th scope="col">Clube</th>
                      <th scope="col" className="numeric">Pts esperados</th>
                      <th scope="col" className="numeric">Título</th>
                      <th scope="col" className="numeric">Libertadores <span className="sr-only">(1º–{effectiveZones.libertadoresTo}º)</span></th>
                      <th scope="col" className="numeric">Sul-Americana</th>
                      <th scope="col" className="numeric">Rebaixamento</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedClubs.map((club) => (
                      <tr key={club.id}>
                        <th scope="row">
                          {club.club}
                          {club.promoted && (
                            <span
                              className="br27-badge"
                              title={`${club.club} — promovido sem 2026 na Série A; ${priorDescription(club)}`}
                            >
                              Promovido
                            </span>
                          )}
                        </th>
                        <td className="numeric">{points.format(club.expectedPoints)}</td>
                        <ProbabilityCell interval={club.titleInterval} label="Título" />
                        <ProbabilityCell interval={club.libertadoresInterval} label={`Libertadores 1º–${effectiveZones.libertadoresTo}º`} />
                        <ProbabilityCell interval={club.sudamericanaInterval} label="Sul-Americana" />
                        <ProbabilityCell interval={club.relegationInterval} label="Rebaixamento" />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <p className="br27-proj-promoted-note">
            <strong>Promovidos (sem 2026 na Série A):</strong>{' '}
            {promotedClubs.map((club) => `${club.club} — ${priorDescription(club)}`).join(' · ')}.
          </p>
          <p className="br27-proj-note">
            Título está dentro da Libertadores; Libertadores é acumulada (1º–{effectiveZones.libertadoresTo}º);
            Sul-Americana ({effectiveZones.sudamericanaFrom}º–{effectiveZones.sudamericanaTo}º) e Rebaixamento
            (17º–20º) são faixas exclusivas. O cenário G-5…G-9 só desloca a linha e não simula as copas.
            IC 95% de Wilson por célula (detalhado no título e para leitor de tela).
          </p>
          <details className="clean-disclosure clean-disclosure--callout">
            <summary>Como a pré-temporada 2027 foi calculada</summary>
            <p className="projection-table-note">
              Mesmo motor Monte Carlo de 2026: {integer.format(result.simulations)} temporadas simuladas com semente
              fixa {result.seed}, clubes zerados e as 380 partidas da tabela básica CBF 2027.
            </p>
            <p className="projection-table-note">
              O λ de cada confronto é o modelo vigente ao fim de 2026: histórico 2012–2025 + temporada 2026
              encerrada, com ano de referência 2026 (última temporada concluída), encolhimento k escolhido por
              walk-forward e blend xG (peso 0,15) somente nos confrontos em que os dois clubes têm cobertura de xG
              em 2026.
            </p>
            <p className="projection-table-note">
              Promovidos entram sem partidas 2026. Os que têm histórico modelável (
              {promotedClubs.filter((club) => club.prior === 'historical').map(({ club }) => club).join(', ') || 'nenhum'}
              ) usam o prior histórico decaído de 2012–2025; os sem histórico modelável (
              {promotedClubs.filter((club) => club.prior === 'league-average').map(({ club }) => club).join(', ') || 'nenhum'}
              ) usam a média da liga como prior, com o mesmo encolhimento.
            </p>
            <p className="projection-table-note">
              Não são odds nem recomendação de apostas. A dispersão de Monte Carlo mede só a variação da simulação
              com este modelo; as datas provisórias da tabela básica e a ausência de 2027 são incerteza adicional
              fora do intervalo.
            </p>
          </details>
        </>
      )}
    </section>
  )
}
