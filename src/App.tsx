import { lazy, Suspense, useEffect, type JSX } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AsyncStatus } from './AsyncStatus'
import { Painel2027 } from './Painel2027'
import { ARCHIVE_SEASON, LEGACY_HASH_ROUTES, resolveRoute } from './navigation'

/**
 * Raiz do app: `/` e as demais rotas sem prefixo são a temporada corrente
 * (2027); `/2026` e `/2026/...` abrem o arquivo histórico da temporada 2026
 * encerrada. O arquivo é lazy — a temporada corrente não paga o chunk 2026 no
 * boot. Âncoras legadas da versão de hash puro (`#simulador`, `#estatisticas`…)
 * continuam levando à rota equivalente do arquivo.
 */
const Archive2026 = lazy(() => import('./Archive2026'))

function App(): JSX.Element {
  const location = useLocation()
  const navigate = useNavigate()
  const { season } = resolveRoute(location.pathname)

  useEffect(() => {
    if (!location.hash || location.hash.startsWith('#/')) return
    const target = LEGACY_HASH_ROUTES[location.hash]
    if (!target) return
    navigate(target.search ? `${target.path}?${target.search}` : target.path, { replace: true })
  }, [location.hash, navigate])

  if (season === ARCHIVE_SEASON) {
    return (
      <Suspense
        fallback={
          <main id="conteudo">
            <div className="content-wrap"><AsyncStatus phase="loading" message="Carregando arquivo 2026…" /></div>
          </main>
        }
      >
        <Archive2026 />
      </Suspense>
    )
  }
  return <Painel2027 />
}

export default App
