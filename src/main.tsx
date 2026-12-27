import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AppErrorBoundary } from './AppErrorBoundary'
import { applyDocumentHead, HEAD_2027 } from './seasonHead'
import './styles.css'

const PRELOAD_RETRY_KEY = 'br2026-preload-retry'

/**
 * Um deploy no meio da sessão invalida os chunks das abas lazy. A primeira
 * falha tenta um reload único (o HTML novo aponta para os chunks novos);
 * na segunda, o erro segue para o AppErrorBoundary em vez de virar tela branca.
 * O guarda em sessionStorage impede loop infinito de reload.
 */
function shouldRetryPreload(): boolean {
  try {
    if (window.sessionStorage.getItem(PRELOAD_RETRY_KEY)) return false
    window.sessionStorage.setItem(PRELOAD_RETRY_KEY, '1')
    return true
  } catch {
    // Storage bloqueado: não arrisca reload em loop; o boundary assume.
    return false
  }
}

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  if (shouldRetryPreload()) window.location.reload()
})

const Calendar2027 = React.lazy(() => import('./Calendar2027'));

const searchParams = new URLSearchParams(window.location.search);
const is2027Home = window.location.pathname === import.meta.env.BASE_URL && window.location.hash === '' && searchParams.get('temporada') !== '2026';

if (is2027Home) {
  applyDocumentHead(HEAD_2027)
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      {/*
        `BASE_URL` carrega o base path do Pages (`/painel-brasileirao/`) no build
        de publicação: rotas profundas como /projecoes funcionam no subdiretório.
        Deep links diretos são servidos pelo 404.html (cópia do index.html
        emitida no build com GITHUB_PAGES=true).
      */}
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        {is2027Home ? (
          <React.Suspense fallback={<p>Carregando…</p>}>
            <Calendar2027 />
          </React.Suspense>
        ) : (
          <App />
        )}
      </BrowserRouter>
    </AppErrorBoundary>
  </React.StrictMode>,
)
