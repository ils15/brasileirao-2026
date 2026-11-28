import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ShareButton } from './ShareButton'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ShareButton', () => {
  it('copia o link da seção quando a Web Share API não existe e confirma na tela', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<ShareButton />)

    await user.click(screen.getByRole('button', { name: 'Compartilhar' }))

    expect(writeText).toHaveBeenCalledWith(window.location.href)
    expect(screen.getByRole('button', { name: 'Link copiado!' })).toBeInTheDocument()
  })

  it('usa a Web Share API quando disponível, sem anunciar cópia', async () => {
    const user = userEvent.setup()
    const share = vi.fn(async () => {})
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    render(<ShareButton />)

    await user.click(screen.getByRole('button', { name: 'Compartilhar' }))

    expect(share).toHaveBeenCalledWith({ title: 'Brasileirão 2026 — Painel da Série A', url: window.location.href })
    expect(screen.queryByText('Link copiado!')).not.toBeInTheDocument()
  })

  it('falha em silêncio: clipboard bloqueado mantém o botão intacto', async () => {
    const user = userEvent.setup()
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn(async () => { throw new Error('bloqueado') }) },
      configurable: true,
    })
    render(<ShareButton />)

    await user.click(screen.getByRole('button', { name: 'Compartilhar' }))

    expect(screen.getByRole('button', { name: 'Compartilhar' })).toBeInTheDocument()
  })
})
