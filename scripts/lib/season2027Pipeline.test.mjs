import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parsePackagedResults } from './dataPipeline.mjs'
import {
  first2027FixtureDate,
  parseSeason2027Cutoff,
  renderSeason2027Log,
  renderSeason2027Results,
  scheduleFrom2027Table,
} from './season2027Pipeline.mjs'

const table = JSON.parse(readFileSync(join(process.cwd(), 'data/serie-a-2027.json'), 'utf8'))

// data-fixa: fixture sintética de metadados; o teste não afirma dado do pacote real.
const METADATA = {
  generatedAt: '2027-01-28T12:00:00.000Z',
  cutoffUtc: '2027-01-28T12:00:00Z',
  footballDataSha256: 'a'.repeat(64),
  rows2027: 0,
  espnSha256: 'b'.repeat(64),
  espnCount: 1,
  espnMissingFromFootballDataCount: 1,
  espnFiles: 'data/source-snapshots/espn-scoreboard-2027-01-27.json',
  cbfBasicUrl: table.url,
  cbfBasicSha256: table.sha256,
  cbfBasicIssued: table.issued,
  cbfBasicCollected: table.collected,
}

const RESULT = {
  home: 'fluminense',
  away: 'mirassol',
  homeGoals: 1,
  awayGoals: 0,
  kickoff: '2027-01-27T23:00Z',
  source: 'espn',
  sourceRef: '900001',
}

describe('season2027Pipeline', () => {
  it('deriva o calendário das 380 fixtures e a primeira data da tabela básica', () => {
    const schedule = scheduleFrom2027Table(table)
    expect(schedule).toHaveLength(380)
    expect(schedule[0]).toMatchObject({ ref: '001', round: 1, home: 'fluminense', away: 'mirassol' })
    expect(first2027FixtureDate(table)).toBe([...new Set(table.fixtures.flatMap((f) => f.dates))].sort()[0])
  })

  it('renderiza módulo TS no formato lido por parsePackagedResults', () => {
    const rendered = renderSeason2027Results({ results: [RESULT], metadata: METADATA })
    expect(rendered).toContain('export const season2027Results: Season2027Match[]')
    expect(rendered).toContain(`SEASON_2027_CUTOFF_UTC = '${METADATA.cutoffUtc}'`)
    expect(rendered).toContain(`sha256: '${table.sha256}'`)
    expect(parsePackagedResults(rendered)).toEqual([RESULT])
    expect(parseSeason2027Cutoff(rendered)).toBe(METADATA.cutoffUtc)
  })

  it('exige metadados de procedência completos', () => {
    expect(() => renderSeason2027Results({ results: [], metadata: { ...METADATA, cbfBasicSha256: '' } })).toThrow(/cbfBasicSha256/)
  })

  it('renderiza log público 2027 com fechamento 380 e preserva entradas anteriores', () => {
    const entry = {
      date: '2027-01-27',
      added: [RESULT],
      generatedAt: METADATA.generatedAt,
      totals: { resultsBefore: 0, resultsAfter: 1, pendingBefore: 380, pendingAfter: 379 },
    }
    const first = renderSeason2027Log({ previous: null, entry })
    expect(first).toContain('# Log de atualizações automáticas — Série A 2027')
    expect(first).toContain('- fluminense 1–0 mirassol (espn, 900001)')
    expect(first).toContain('1 disputados + 379 pendentes = 380')
    const second = renderSeason2027Log({
      previous: first,
      entry: { ...entry, date: '2027-01-28', added: [{ ...RESULT, sourceRef: '900002' }] },
    })
    expect(second.match(/^## /gm)).toHaveLength(2)
    expect(second).toContain('900001')
    expect(second).toContain('900002')
    expect(() => renderSeason2027Log({
      previous: first,
      entry: { ...entry, totals: { resultsBefore: 0, resultsAfter: 1, pendingBefore: 380, pendingAfter: 378 } },
    })).toThrow(/380/)
  })
})
