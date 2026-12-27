import { describe, expect, it, afterEach } from 'vitest'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { collect2027Table, parseCollect2027Args } from './collect-2027-table.mjs'

const ROOT = process.cwd()
const tempDirs = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function fixtureRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'collect-2027-'))
  tempDirs.push(dir)
  mkdirSync(join(dir, 'data/source-snapshots'), { recursive: true })
  copyFileSync(join(ROOT, 'data/serie-a-2027.json'), join(dir, 'data/serie-a-2027.json'))
  copyFileSync(
    join(ROOT, 'data/source-snapshots/cbf-basic-fixtures-2027.pdf'),
    join(dir, 'data/source-snapshots/cbf-basic-fixtures-2027.pdf'),
  )
  return dir
}

function documentsPayload(table, url = 'https://example.test/Tabela_Basica_2027_1.pdf') {
  return JSON.stringify({
    data: [
      {
        id: 6712,
        attributes: {
          type: 'Complemento de Tabela',
          title: 'Tabela Básica - Brasileirão Série A 2027',
          slug: 'campeonato-brasileiro/serie-a/2027',
          createdAt: '2026-12-22T20:06:40.425Z',
          file: { data: { attributes: { name: 'Tabela Básica - Brasileiro Série A 2027 (1).pdf', hash: table.sha256, size: 801.61, url } } },
        },
      },
    ],
  })
}

const baseOptions = (documentsFile) => ({
  check: false,
  dryRun: false,
  offline: false,
  today: '2026-12-27',
  documentsFile,
  pdfFile: null,
  url: 'https://example.test/cms',
})

describe('collect-2027-table', () => {
  it('parseia flags e rejeita combinações inválidas', () => {
    expect(parseCollect2027Args(['--check', '--today=2026-12-27'])).toMatchObject({ check: true, today: '2026-12-27' })
    expect(() => parseCollect2027Args(['--check', '--dry-run'])).toThrow(/incompatíveis/)
    expect(() => parseCollect2027Args(['--today=27/12/2026'])).toThrow(/inválido/)
  })

  it('--check valida a reedição sem escrever; execução normal grava url/collected preservando sha e fixtures', async () => {
    const dir = fixtureRepo()
    const tablePath = join(dir, 'data/serie-a-2027.json')
    const before = readFileSync(tablePath, 'utf8')
    const table = JSON.parse(before)
    const docsPath = join(dir, 'cms.json')
    writeFileSync(docsPath, documentsPayload(table))

    const checked = await collect2027Table({ ...baseOptions(docsPath), check: true }, { rootDir: dir })
    expect(checked).toMatchObject({ changed: true, wrote: false, sha256: table.sha256, fixtures: 380 })
    expect(checked.detailed.published).toBe(false)
    expect(readFileSync(tablePath, 'utf8')).toBe(before)

    const dry = await collect2027Table({ ...baseOptions(docsPath), dryRun: true }, { rootDir: dir })
    expect(dry.wrote).toBe(false)
    expect(readFileSync(tablePath, 'utf8')).toBe(before)

    const written = await collect2027Table(baseOptions(docsPath), { rootDir: dir })
    expect(written).toMatchObject({ changed: true, wrote: true, url: 'https://example.test/Tabela_Basica_2027_1.pdf' })
    const after = JSON.parse(readFileSync(tablePath, 'utf8'))
    expect(after.sha256).toBe(table.sha256)
    expect(after.url).toBe('https://example.test/Tabela_Basica_2027_1.pdf')
    expect(after.collected).toBe('2026-12-27')
    expect(after.issued).toBe(table.issued)
    expect(after.fixtures).toEqual(table.fixtures)
    expect(after.clubs).toEqual(table.clubs)
  })

  it('falha alto e não escreve quando o PDF novo tem conteúdo diferente', async () => {
    const dir = fixtureRepo()
    const tablePath = join(dir, 'data/serie-a-2027.json')
    const before = readFileSync(tablePath, 'utf8')
    const table = JSON.parse(before)
    const docsPath = join(dir, 'cms.json')
    writeFileSync(docsPath, documentsPayload(table))
    const otherPdf = join(dir, 'other.pdf')
    writeFileSync(otherPdf, '%PDF-1.4 conteúdo diferente')

    await expect(collect2027Table({ ...baseOptions(docsPath), pdfFile: otherPdf }, { rootDir: dir }))
      .rejects.toThrow(/conteúdo diferente/)
    expect(readFileSync(tablePath, 'utf8')).toBe(before)
  })

  it('--offline valida o pacote local sem rede e sem escrever', async () => {
    const dir = fixtureRepo()
    const tablePath = join(dir, 'data/serie-a-2027.json')
    const before = readFileSync(tablePath, 'utf8')
    const result = await collect2027Table({
      check: true,
      dryRun: false,
      offline: true,
      today: '2026-12-27',
      documentsFile: null,
      pdfFile: null,
      url: 'https://example.test/cms',
    }, { rootDir: dir })
    expect(result).toMatchObject({ changed: false, wrote: false, fixtures: 380, clubs: 20 })
    expect(result.detailed.published).toBe(false)
    expect(readFileSync(tablePath, 'utf8')).toBe(before)
  })
})
