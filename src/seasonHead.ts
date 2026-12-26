export interface SeasonHead {
  title: string
  description: string
}

export const HEAD_2027: SeasonHead = {
  title: 'Brasileirão Série A 2027 — Calendário',
  description:
    'Calendário da Série A 2027 com as janelas da tabela básica da CBF e o painel do Brasileirão 2026, com classificação, projeções e auditoria de dados.',
}

export const HEAD_2026: SeasonHead = {
  title: 'Brasileirão 2026 — Painel da Série A',
  description:
    'Classificação, probabilidades de vagas, simulador de cenários e auditoria de dados do Brasileirão Série A 2026 — atualizado automaticamente após cada rodada.',
}

function upsertMeta(doc: Document, attribute: 'name' | 'property', value: string, content: string): void {
  const selector = `meta[${attribute}="${value}"]`
  let meta = doc.querySelector<HTMLMetaElement>(selector)
  if (!meta) {
    meta = doc.createElement('meta')
    meta.setAttribute(attribute, value)
    ;(doc.head ?? doc.documentElement).appendChild(meta)
  }
  meta.setAttribute('content', content)
}

/**
 * Aplica título e descrição da temporada ao documento: `document.title`,
 * description, og:title e og:description (cria a meta se ausente).
 * `og:title` é sempre igual ao título.
 */
export function applyDocumentHead(head: SeasonHead, doc: Document = document): void {
  doc.title = head.title
  upsertMeta(doc, 'name', 'description', head.description)
  upsertMeta(doc, 'property', 'og:title', head.title)
  upsertMeta(doc, 'property', 'og:description', head.description)
}
