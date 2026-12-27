import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  detailTableStatus,
  documentsFromCmsPayload,
  pickBasicTableDocument,
  pickDetailedTableDocument,
  validateDetailedTable,
} from './season2027Table.mjs'

const table = JSON.parse(readFileSync(join(process.cwd(), 'data/serie-a-2027.json'), 'utf8'))

const PAYLOAD = {
  data: [
    {
      id: 6710,
      attributes: {
        type: 'Regulamento',
        title: 'REC - Brasileiro Série A 2027',
        slug: 'campeonato-brasileiro/serie-a/2027',
        url: null,
        createdAt: '2026-12-22T20:05:03.817Z',
        file: { data: { attributes: { name: 'REC - Brasileiro Serie A 2027.pdf', hash: 'REC_hash', size: 644.59, url: 'https://example.test/REC.pdf' } } },
      },
    },
    {
      id: 6712,
      attributes: {
        type: 'Complemento de Tabela',
        title: 'Tabela Básica - Brasileirão Série A 2027',
        slug: 'campeonato-brasileiro/serie-a/2027',
        url: null,
        createdAt: '2026-12-22T20:06:40.425Z',
        file: { data: { attributes: { name: 'Tabela Básica - Brasileiro Série A 2027 (1).pdf', hash: 'Tabela_hash', size: 801.61, url: 'https://example.test/Tabela_Basica_1.pdf' } } },
      },
    },
  ],
}

describe('season2027Table', () => {
  it('normaliza o payload do CMS e escolhe a Tabela Básica mais recente', () => {
    const documents = documentsFromCmsPayload(PAYLOAD)
    expect(documents).toHaveLength(2)
    expect(pickBasicTableDocument(documents)).toMatchObject({
      id: 6712,
      type: 'Complemento de Tabela',
      url: 'https://example.test/Tabela_Basica_1.pdf',
      sha256Hint: 'Tabela_hash',
    })
    expect(pickDetailedTableDocument(documents)).toBeNull()
    expect(detailTableStatus(documents)).toMatchObject({ published: false, detailTab: expect.stringContaining('Tabela%20Detalhada') })
  })

  it('reconhece Tabela Detalhada publicada quando há documento com URL', () => {
    const documents = documentsFromCmsPayload({
      data: [
        ...PAYLOAD.data,
        {
          id: 7000,
          attributes: {
            type: 'Tabela Detalhada',
            title: 'Tabela Detalhada - Brasileiro Série A 2027',
            createdAt: '2027-01-10T12:00:00.000Z',
            file: { data: { attributes: { name: 'Tabela_Detalhada.pdf', hash: 'detail', size: 100, url: 'https://example.test/Tabela_Detalhada.pdf' } } },
          },
        },
      ],
    })
    expect(detailTableStatus(documents)).toMatchObject({ published: true, document: { url: 'https://example.test/Tabela_Detalhada.pdf' } })
  })

  it('valida pacote detalhado futuro contra refs/rodada/mando da tabela básica', () => {
    const detailed = {
      year: 2027,
      kind: 'detailed',
      fixtures: table.fixtures.map((fixture) => ({
        ref: fixture.ref,
        round: fixture.round,
        home: fixture.home,
        away: fixture.away,
        kickoff: `${fixture.dates[0]}T20:00:00Z`,
        stadium: 'Estádio Teste',
      })),
    }
    expect(validateDetailedTable({ table, detailed })).toBe(true)
    const wrongRef = structuredClone(detailed)
    wrongRef.fixtures[0].ref = '002'
    expect(() => validateDetailedTable({ table, detailed: wrongRef })).toThrow(/diverge/)
    const noZone = structuredClone(detailed)
    noZone.fixtures[0].kickoff = '2027-01-27T20:00:00'
    expect(() => validateDetailedTable({ table, detailed: noZone })).toThrow(/fuso/)
    const noStadium = structuredClone(detailed)
    noStadium.fixtures[0].stadium = '  '
    expect(() => validateDetailedTable({ table, detailed: noStadium })).toThrow(/estádio/)
  })
})
