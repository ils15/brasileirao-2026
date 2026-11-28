import type { JSX } from 'react'

export type AsyncPhase = 'loading' | 'error'

/**
 * Formulação única das superfícies que esperam o worker de simulações: a
 * mensagem de carga é a mesma em Projeções, Metodologia e Jogos, e a falha
 * começa sempre pela mesma frase (a consequência de cada painel vem depois).
 */
export const SIMULATIONS_LOADING = 'Carregando simulações…'
export const SIMULATIONS_UNAVAILABLE = 'Não foi possível executar as simulações neste navegador.'

/** Carregar anuncia em `role="status"`; falhar exige `role="alert"` e ação. */
export type AsyncStatusProps =
  | { phase: 'loading'; message: string }
  | { phase: 'error'; message: string; onRetry: () => void }

/**
 * Estado assíncrono padronizado: as superfícies não repetem marcação nem
 * papéis, e o erro nunca aparece sem o caminho de recuperação. O carregamento
 * mostra a mensagem + linhas de skeleton (puro CSS; a animação respeita
 * `prefers-reduced-motion` pela regra global).
 */
export function AsyncStatus(props: AsyncStatusProps): JSX.Element {
  if (props.phase === 'loading') {
    return (
      <div className="projection-status" role="status">
        <p className="projection-status-message">{props.message}</p>
        <div className="skeleton" aria-hidden="true">
          <span className="skeleton-line skeleton-line--wide" />
          <span className="skeleton-line" />
          <span className="skeleton-line skeleton-line--short" />
        </div>
      </div>
    )
  }
  return (
    <div className="projection-status projection-error" role="alert">
      <p>{props.message}</p>
      <button className="filter-button" type="button" onClick={props.onRetry}>Tentar novamente</button>
    </div>
  )
}
