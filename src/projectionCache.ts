import { parseProjectionsSnapshotEntry, type ProjectionsSnapshot } from './projectionsSnapshot'

/**
 * Cache local do artefato publicado (`public/projecoes.json`).
 *
 * Por que existe: sem ele, toda visita refaz o fetch e o painel mostra
 * carregamento mesmo quando o pacote do build não mudou. O documento é
 * pequeno (~100 KB), então guardá-lo em `localStorage` restaura a projeção
 * no primeiro render da aba — sem rede e sem worker.
 *
 * A correção continua garantida pelo `inputHash`: o consumidor só adota o
 * cache quando ele bate com `computeProjectionInputHash()` do build atual.
 * `parseProjectionsSnapshotEntry` faz a validação defensiva completa — um
 * documento truncado, velho ou adulterado vira `null` e o fluxo cai no fetch
 * normal. Qualquer falha de storage (modo privado, quota) é silenciosa: o
 * cache é uma otimização, nunca um requisito.
 */

/** Chave única no `localStorage`; colidir com outra entrada é inaceitável. */
export const PROJECTIONS_CACHE_KEY = 'br2026-projections-cache'

/** Lê e valida o documento cacheado; `null` quando ausente, corrompido ou fora do contrato. */
export function readCachedSnapshot(): ProjectionsSnapshot | null {
  try {
    const stored = window.localStorage.getItem(PROJECTIONS_CACHE_KEY)
    if (stored === null) return null
    return parseProjectionsSnapshotEntry(JSON.parse(stored) as unknown)
  } catch {
    return null
  }
}

/** Grava o documento bruto adotado; falha de quota/storage é ignorada. */
export function writeCachedSnapshot(document: unknown): void {
  try {
    window.localStorage.setItem(PROJECTIONS_CACHE_KEY, JSON.stringify(document))
  } catch {
    // Storage restrito ou cheio: a visita atual já tem o resultado; a próxima refaz o fetch.
  }
}

/** Descarta o cache (hash divergente do build atual ou entrada inválida). */
export function clearCachedSnapshot(): void {
  try {
    window.localStorage.removeItem(PROJECTIONS_CACHE_KEY)
  } catch {
    // Sem storage não há o que descartar.
  }
}
