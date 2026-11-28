import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  PROJECTIONS_CACHE_KEY,
  clearCachedSnapshot,
  readCachedSnapshot,
  writeCachedSnapshot,
} from './projectionCache'
import { computeProjectionInputHash } from './projectionInputHash'
import { SNAPSHOT_FIXTURE_RAW, snapshotDocument } from './projectionsSnapshotFixture'

describe('projectionCache', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it('roundtrip: documento gravado volta validado, com o hash do pacote', () => {
    writeCachedSnapshot(snapshotDocument())

    const cached = readCachedSnapshot()

    expect(cached).not.toBeNull()
    expect(cached!.inputHash).toBe(computeProjectionInputHash())
    expect(cached!.raw.simulations).toBe(SNAPSHOT_FIXTURE_RAW.simulations)
    expect(cached!.generatedAt).toBeTruthy()
  })

  it('lê null quando a chave não existe', () => {
    expect(readCachedSnapshot()).toBeNull()
  })

  it('lê null e não lança para JSON corrompido', () => {
    window.localStorage.setItem(PROJECTIONS_CACHE_KEY, '{"schemaVersion":2,"trunc')

    expect(readCachedSnapshot()).toBeNull()
  })

  it('lê null para documento fora do contrato: storage não é fonte confiável', () => {
    window.localStorage.setItem(PROJECTIONS_CACHE_KEY, JSON.stringify({ schemaVersion: 2 }))

    expect(readCachedSnapshot()).toBeNull()
  })

  it('descarte remove a chave', () => {
    writeCachedSnapshot(snapshotDocument())
    expect(window.localStorage.getItem(PROJECTIONS_CACHE_KEY)).not.toBeNull()

    clearCachedSnapshot()

    expect(window.localStorage.getItem(PROJECTIONS_CACHE_KEY)).toBeNull()
  })

  it('falha de storage é silenciosa: cache é otimização, nunca requisito', () => {
    // Storage inteiro que falha (modo privado/quota): mais determinístico do
    // que espiar métodos, que o Storage do jsdom não deixa interceptar.
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('storage bloqueado')
      },
      setItem: () => {
        throw new DOMException('quota exceeded', 'QuotaExceededError')
      },
      removeItem: () => {
        throw new Error('storage bloqueado')
      },
    })

    expect(() => writeCachedSnapshot(snapshotDocument())).not.toThrow()
    expect(readCachedSnapshot()).toBeNull()
    expect(() => clearCachedSnapshot()).not.toThrow()
  })
})
