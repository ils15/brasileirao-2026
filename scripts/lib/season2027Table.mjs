/**
 * Tabelas oficiais da Série A 2027 na CBF.
 *
 * O CMS público (Strapi) expõe os documentos da competição em
 * `https://cms.cbf.com.br/api/championship-documents` filtrando por
 * `slug=campeonato-brasileiro/serie-a/2027`. É de lá que sai o PDF da
 * Tabela Básica (tipo `Complemento de Tabela`) e é de lá que sai o aviso
 * quando a **Tabela Detalhada** (datas/horários/estádios confirmados) for
 * publicada. A página da competição também tem a aba
 * `?documento=Tabela%20Detalhada`, mas os jogos ficam com "Data: Não
 * definido / Local: Não definido" até a publicação oficial.
 *
 * Funções puras: sem rede, sem disco — o coletor passa os payloads.
 */

export const CBF_CMS_DOCUMENTS_URL =
  'https://cms.cbf.com.br/api/championship-documents?filters[slug][$eq]=campeonato-brasileiro/serie-a/2027&populate=*&pagination[pageSize]=100'
export const CBF_2027_TABLE_PAGE =
  'https://www.cbf.com.br/futebol-brasileiro/tabelas/campeonato-brasileiro/serie-a/2027'
export const CBF_2027_DETAIL_TAB_URL =
  'https://www.cbf.com.br/futebol-brasileiro/tabelas/campeonato-brasileiro/serie-a/2027?documento=Tabela%20Detalhada'
export const CBF_2027_DETAIL_API_HINT =
  'https://www.cbf.com.br/api/cbf/jogos/tabela-detalhada/campeonato/<idDaCompeticao>'
export const CBF_2027_ARTICLE_URL =
  'https://www.cbf.com.br/futebol-brasileiro/noticias/campeonato-brasileiro/serie-a/cbf-divulga-tabela-do-campeonato-brasileiro-serie-a-2027'

/** Caminho preparado para o pacote detalhado (ainda não existe na CBF). */
export const SEASON_2027_DETAILED_PATH = 'data/serie-a-2027-detalhada.json'

/** Data em que a reedição da Tabela Básica foi publicada no CMS (UTC). */
export function documentsFromCmsPayload(payload) {
  if (!payload || !Array.isArray(payload.data)) {
    throw new Error('Payload do CMS da CBF sem lista `data`')
  }
  return payload.data.map((entry) => {
    const attributes = entry?.attributes ?? {}
    const file = attributes.file?.data?.attributes ?? null
    return {
      id: entry.id,
      type: attributes.type ?? '',
      title: attributes.title ?? '',
      slug: attributes.slug ?? '',
      url: file?.url ?? attributes.url ?? null,
      sha256Hint: file?.hash ?? null,
      fileName: file?.name ?? null,
      sizeKb: file?.size ?? null,
      createdAt: attributes.createdAt ?? null,
      updatedAt: attributes.updatedAt ?? null,
    }
  })
}

function createdAtValue(document) {
  const parsed = Date.parse(document.createdAt ?? '')
  return Number.isNaN(parsed) ? 0 : parsed
}

/** Documento da Tabela Básica 2027; se houver mais de um, o mais recente. */
export function pickBasicTableDocument(documents) {
  const candidates = documents.filter((document) => {
    const haystack = `${document.type} ${document.title}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    return haystack.includes('tabela basica') || haystack.includes('complemento de tabela')
  })
  if (candidates.length === 0) throw new Error('CMS da CBF sem documento da Tabela Básica 2027')
  return [...candidates].sort((left, right) => createdAtValue(right) - createdAtValue(left))[0]
}

/** Documento da Tabela Detalhada 2027, se já publicado. */
export function pickDetailedTableDocument(documents) {
  const found = documents.find((document) => {
    const haystack = `${document.type} ${document.title}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    return haystack.includes('detalhad')
  })
  return found ?? null
}

/**
 * Estado da Tabela Detalhada 2027. `published` só é true quando existe
 * documento/arquivo identificável — nunca inferido por data ou por esperança.
 */
export function detailTableStatus(documents) {
  const document = pickDetailedTableDocument(documents)
  if (!document) {
    return {
      published: false,
      document: null,
      source: CBF_CMS_DOCUMENTS_URL,
      detailTab: CBF_2027_DETAIL_TAB_URL,
      note: 'Nenhum documento "Tabela Detalhada" no CMS da Série A 2027; a aba da competição mantém data/local "Não definido".',
    }
  }
  if (!document.url) {
    return {
      published: false,
      document,
      source: CBF_CMS_DOCUMENTS_URL,
      detailTab: CBF_2027_DETAIL_TAB_URL,
      note: 'Documento de Tabela Detalhada existe no CMS, mas sem URL de arquivo.',
    }
  }
  return { published: true, document, source: CBF_CMS_DOCUMENTS_URL, detailTab: CBF_2027_DETAIL_TAB_URL, note: null }
}

const ISO_INSTANT_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/

/**
 * Validator do pacote detalhado futuro (`data/serie-a-2027-detalhada.json`).
 *
 * Contrato mínimo: 380 entradas na ordem da tabela básica, mesmo
 * ref/round/home/away, `kickoff` com fuso explícito e `stadium` não vazio.
 * Não exige que a data caia na janela básica: a CBF pode remarcar jogos, e o
 * pacote detalhado é justamente a fonte confirmada.
 */
export function validateDetailedTable({ table, detailed }) {
  if (!detailed || detailed.year !== 2027 || detailed.kind !== 'detailed') {
    throw new Error('Tabela detalhada inválida: esperado year=2027 e kind="detailed"')
  }
  if (!Array.isArray(detailed.fixtures) || detailed.fixtures.length !== table.fixtures.length) {
    throw new Error(`Tabela detalhada inválida: ${detailed.fixtures?.length ?? 0} fixtures (esperado ${table.fixtures.length})`)
  }
  const pairs = new Set()
  detailed.fixtures.forEach((fixture, index) => {
    const basic = table.fixtures[index]
    if (fixture.ref !== basic.ref || fixture.round !== basic.round || fixture.home !== basic.home || fixture.away !== basic.away) {
      throw new Error(`Tabela detalhada diverge da básica na posição ${index + 1} (ref ${basic.ref})`)
    }
    if (!ISO_INSTANT_WITH_ZONE.test(fixture.kickoff ?? '')) {
      throw new Error(`Tabela detalhada sem kickoff com fuso (ref ${fixture.ref}): ${JSON.stringify(fixture.kickoff)}`)
    }
    if (typeof fixture.stadium !== 'string' || fixture.stadium.trim() === '') {
      throw new Error(`Tabela detalhada sem estádio (ref ${fixture.ref})`)
    }
    const key = `${fixture.home}|${fixture.away}`
    if (pairs.has(key)) throw new Error(`Tabela detalhada com par duplicado: ${key}`)
    pairs.add(key)
  })
  return true
}
