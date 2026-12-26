import { afterEach, describe, expect, it } from 'vitest'
import { applyDocumentHead, HEAD_2026, HEAD_2027 } from './seasonHead'

afterEach(() => {
  document.head.innerHTML = ''
  document.title = ''
})

describe('applyDocumentHead', () => {
  it.each([
    ['2027', HEAD_2027],
    ['2026', HEAD_2026],
  ] as const)('aplica o head %s criando as metas ausentes, com og:title igual ao título', (_label, head) => {
    applyDocumentHead(head)

    expect(document.title).toBe(head.title)
    expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(head.description)
    expect(document.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(head.title)
    expect(document.querySelector('meta[property="og:description"]')?.getAttribute('content')).toBe(head.description)
  })

  it('atualiza metas existentes sem duplicar e troca de temporada', () => {
    const description = document.createElement('meta')
    description.setAttribute('name', 'description')
    description.setAttribute('content', 'antiga')
    document.head.appendChild(description)

    applyDocumentHead(HEAD_2027)
    applyDocumentHead(HEAD_2026)

    expect(document.querySelectorAll('meta[name="description"]')).toHaveLength(1)
    expect(document.querySelectorAll('meta[property="og:title"]')).toHaveLength(1)
    expect(document.title).toBe(HEAD_2026.title)
    expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(HEAD_2026.description)
    expect(document.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(HEAD_2026.title)
  })

  it('HEAD_2027 cita o calendário 2027 e o painel 2026 na descrição', () => {
    expect(HEAD_2027.title).toContain('2027')
    expect(HEAD_2027.description).toContain('2027')
    expect(HEAD_2027.description).toContain('2026')
    expect(HEAD_2026.title).toContain('2026')
  })
})
