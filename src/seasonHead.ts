export interface SeasonHead {
  title: string
  description: string
}

export const HEAD_2027: SeasonHead = {
  title: 'Painel Brasileirão — Série A 2027 em números',
  description:
    'Série A 2027 em números: calendário da tabela básica CBF, projeções Monte Carlo, elencos, estatísticas e comparação de jogadores — pré-temporada com base 2026; o painel 2026 fica no arquivo histórico.',
}

export const HEAD_2026: SeasonHead = {
  title: 'Painel Brasileirão — Arquivo Série A 2026',
  description:
    'Arquivo histórico da Série A 2026: classificação final, probabilidades de vagas, simulador de cenários, auditoria de dados e artilharia — a temporada corrente é 2027.',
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
