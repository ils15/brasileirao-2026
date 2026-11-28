import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactElement } from 'react'

/**
 * Wrapper de router para testes: `App` e componentes com deep links consomem
 * react-router, e o `MemoryRouter` controla a URL inicial (inclusive âncoras
 * legadas em `#…`) sem tocar no histórico do jsdom.
 */
export function renderWithRouter(
  ui: ReactElement,
  { initialEntries = ['/'] }: { initialEntries?: string[] } = {},
): ReturnType<typeof render> {
  return render(<MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>)
}
