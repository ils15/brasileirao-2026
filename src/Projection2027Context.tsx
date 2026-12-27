import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import { PROJECTION_TIMEOUT_MS } from './ProjectionContext'
import { parseProjectionsSnapshotEntry } from './projectionsSnapshot'
import type { RawProjectionResult } from './projectionDerived'
import { LEGACY_LIBERTADORES_SCENARIO, type LibertadoresScenario } from './projectionConfig'
import { deriveProjection2027Result, type Projection2027Result } from './projection2027Derived'

/**
 * Estado compartilhado da projeção pré-temporada 2027 (rota `/` e abas
 * Tabelas/Projeções). Mesmo contrato do caminho rápido da seção 2027:
 * `public/projecoes-2027.json` (validado por `parseProjectionsSnapshotEntry` e
 * `inputHash === computeProjection2027InputHash()`) e, em falha/divergência,
 * o `projection.worker.ts` com `{ type: 'run', season: 2027 }`.
 *
 * O provedor só carrega quando `enabled` (rota que consome projeção); a troca
 * de cenário G-5…G-9 é derivação pura em `useMemo` — nunca re-simula nem
 * refaz o fetch.
 */

export const PROJECTION_2027_SNAPSHOT_URL = `${import.meta.env.BASE_URL}projecoes-2027.json`
const SNAPSHOT_FETCH_TIMEOUT_MS = 5_000

export type Projection2027Status = 'idle' | 'loading' | 'ready' | 'error'
export type Projection2027Source = 'snapshot' | 'worker'

export interface Projection2027ContextValue {
  rawResult: RawProjectionResult | null
  result: Projection2027Result | null
  status: Projection2027Status
  source: Projection2027Source | null
  generatedAt: string | null
  scenario: LibertadoresScenario
  setScenario: (scenario: LibertadoresScenario) => void
  retry: () => void
}

const Projection2027Context = createContext<Projection2027ContextValue | null>(null)

export function Projection2027Provider({ children, enabled = true }: { children: ReactNode; enabled?: boolean }): JSX.Element {
  const [rawResult, setRawResult] = useState<RawProjectionResult | null>(null)
  const [status, setStatus] = useState<Projection2027Status>(enabled ? 'loading' : 'idle')
  const [source, setSource] = useState<Projection2027Source | null>(null)
  const [generatedAt, setGeneratedAt] = useState<string | null>(null)
  const [scenario, setScenario] = useState<LibertadoresScenario>(LEGACY_LIBERTADORES_SCENARIO)
  const [attempt, setAttempt] = useState(0)
  const rawRef = useRef<RawProjectionResult | null>(null)

  useEffect(() => {
    if (!enabled) return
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
  }, [attempt, enabled])

  const result = useMemo(
    () => (rawResult ? deriveProjection2027Result(rawResult, scenario) : null),
    [rawResult, scenario],
  )

  const retry = useCallback(() => setAttempt((count) => count + 1), [])
  const value: Projection2027ContextValue = {
    rawResult: rawRef.current ?? rawResult,
    result,
    status,
    source,
    generatedAt,
    scenario,
    setScenario,
    retry,
  }
  return <Projection2027Context.Provider value={value}>{children}</Projection2027Context.Provider>
}

export function useOptionalProjection2027(): Projection2027ContextValue | null {
  return useContext(Projection2027Context)
}

export function useProjection2027(): Projection2027ContextValue {
  const value = useContext(Projection2027Context)
  if (!value) throw new Error('useProjection2027 precisa estar dentro de Projection2027Provider.')
  return value
}
