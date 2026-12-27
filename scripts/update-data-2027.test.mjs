/**
 * Integração do updater com a virada de temporada 2027.
 *
 * O script real roda num diretório fixture com:
 * - os 380 resultados sintéticos de 2026 (pacote terminal);
 * - a tabela básica 2027 real (`data/serie-a-2027.json`, 380 jogos);
 * - snapshots locais mínimos para a rodada 1 de 2027.
 *
 * Prova que a pré-temporada 2027 é no-op sem rede, que 2026 terminal continua
 * funcionando quando a data cai na temporada 2026, e que em 2027 o updater
 * coleta ESPN, valida e grava `src/season2027Results.ts` + log sem tocar 2026.
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { loadCbfSchedule, parsePackagedResults } from './lib/dataPipeline.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const NO_NETWORK_PRELOAD = "globalThis.fetch = () => { throw new Error('NETWORK_ATTEMPTED') }\n"

// data-fixa: fixture sintética de calendário; os dados do pacote real são lidos dos módulos.
const FIXTURE_2026_KICKOFF = '2026-06-01T19:00:00Z'
const FIXTURE_2026_DAY = '2026-06-01'
const PRESEASON_DAY = '2026-12-27'
const ROUND1_DAY = '2027-01-27'

const tempDirs = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

function results2026Module(schedule) {
  const lines = schedule.map(({ ref, home, away }) =>
    `  { home: "${home}", away: "${away}", homeGoals: 1, awayGoals: 0, kickoff: "${FIXTURE_2026_KICKOFF}", source: "football-data", sourceRef: "fixture-${ref}" },`)
  return `export const currentSeasonResults = [\n${lines.join('\n')}\n]\n`
}

const ESPN_ROUND1 = JSON.stringify({
  events: [
    {
      id: '900001',
      date: '2027-01-27T23:00Z',
      status: { type: { state: 'post' } },
      competitions: [
        {
          competitors: [
            { homeAway: 'home', score: '1', team: { displayName: 'Fluminense' } },
            { homeAway: 'away', score: '0', team: { displayName: 'Mirassol' } },
          ],
        },
      ],
    },
  ],
})

function fixtureRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'brasileirao-updater-2027-'))
  tempDirs.push(dir)
  cpSync(join(ROOT, 'scripts'), join(dir, 'scripts'), { recursive: true })
  mkdirSync(join(dir, 'src'), { recursive: true })
  mkdirSync(join(dir, 'data/source-snapshots'), { recursive: true })
  mkdirSync(join(dir, 'public'), { recursive: true })

  const schedule = loadCbfSchedule(join(ROOT, 'src'))
  copyFileSync(join(ROOT, 'src/cbfOfficialSchedule.ts'), join(dir, 'src/cbfOfficialSchedule.ts'))
  copyFileSync(join(ROOT, 'src/scheduleValidation.ts'), join(dir, 'src/scheduleValidation.ts'))
  copyFileSync(join(ROOT, 'data/serie-a-2027.json'), join(dir, 'data/serie-a-2027.json'))
  writeFileSync(join(dir, 'src/currentSeasonResults.ts'), results2026Module(schedule))
  writeFileSync(join(dir, 'src/advancedStats2026.ts'), `export const advancedStats2026 = { fetchedAt: '${FIXTURE_2026_KICKOFF}' }\n`)
  writeFileSync(join(dir, 'src/sourceMetadata.ts'), `export const ANALYTICAL_CUTOFF_UTC = '${FIXTURE_2026_KICKOFF}'\n`)
  writeFileSync(join(dir, 'data/source-snapshots/football-data-BR.csv'), 'Country,League,Season,Date,Time,Home,Away,HG,AG,Res\n')
  writeFileSync(join(dir, 'data/source-snapshots/espn-scoreboard-2027-01-27.json'), ESPN_ROUND1)
  writeFileSync(join(dir, 'no-network.cjs'), NO_NETWORK_PRELOAD)
  return { dir, schedule }
}

function runUpdater(dir, { today, extraArgs = [] }) {
  return spawnSync(
    process.execPath,
    [
      join(dir, 'scripts/update-data.mjs'),
      '--offline',
      '--no-projections',
      `--today=${today}`,
      '--test=true',
      ...extraArgs,
    ],
    {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, FETCH: '', NODE_OPTIONS: `--require=${join(dir, 'no-network.cjs')}` },
    },
  )
}

function snapshotFiles(dir) {
  return readdirSync(join(dir, 'data/source-snapshots')).sort()
}

describe('update-data — temporada 2027', () => {
  it('pré-temporada 2027: no-op seguro, sem rede, sem escrita e sem commit', () => {
    const { dir } = fixtureRepo()
    const before = {
      results2026: readFileSync(join(dir, 'src/currentSeasonResults.ts'), 'utf8'),
      metadata2026: readFileSync(join(dir, 'src/sourceMetadata.ts'), 'utf8'),
      table: readFileSync(join(dir, 'data/serie-a-2027.json'), 'utf8'),
      snapshots: snapshotFiles(dir),
    }

    const run = runUpdater(dir, { today: PRESEASON_DAY, extraArgs: ['--dry-run'] })

    expect(run.status).toBe(0)
    expect(run.stderr).not.toContain('NETWORK_ATTEMPTED')
    expect(run.stdout).toContain('::notice::PRÉ-TEMPORADA 2027')
    expect(run.stdout).not.toContain('Novos efetivos')
    expect(readFileSync(join(dir, 'src/currentSeasonResults.ts'), 'utf8')).toBe(before.results2026)
    expect(readFileSync(join(dir, 'src/sourceMetadata.ts'), 'utf8')).toBe(before.metadata2026)
    expect(readFileSync(join(dir, 'data/serie-a-2027.json'), 'utf8')).toBe(before.table)
    expect(snapshotFiles(dir)).toEqual(before.snapshots)
    expect(existsSync(join(dir, 'src/season2027Results.ts'))).toBe(false)
    expect(existsSync(join(dir, 'docs/atualizacoes-2027.md'))).toBe(false)
  })

  it('data dentro da temporada 2026 continua no ramo 2026 (pacote terminal)', () => {
    const { dir, schedule } = fixtureRepo()
    const run = runUpdater(dir, { today: FIXTURE_2026_DAY, extraArgs: ['--dry-run'] })
    expect(run.status).toBe(0)
    expect(run.stdout).toContain('::notice::TEMPORADA_ENCERRADA')
    expect(run.stdout).toContain(`pacote final ${schedule.length}/${schedule.length}`)
    expect(run.stderr).not.toContain('NETWORK_ATTEMPTED')
  })

  it('temporada 2027: --dry-run coleta ESPN e não escreve; execução real grava módulo e log sem tocar 2026', () => {
    const { dir } = fixtureRepo()
    const before2026 = {
      results: readFileSync(join(dir, 'src/currentSeasonResults.ts'), 'utf8'),
      metadata: readFileSync(join(dir, 'src/sourceMetadata.ts'), 'utf8'),
    }

    const dry = runUpdater(dir, { today: ROUND1_DAY, extraArgs: ['--dry-run'] })
    expect(dry.status).toBe(0)
    expect(dry.stderr).not.toContain('NETWORK_ATTEMPTED')
    expect(dry.stdout).toContain('Novos efetivos 2027: 1')
    expect(dry.stdout).toContain('DRY RUN 2027')
    expect(existsSync(join(dir, 'src/season2027Results.ts'))).toBe(false)

    const real = runUpdater(dir, { today: ROUND1_DAY, extraArgs: ['--no-commit'] })
    expect(real.status).toBe(0)
    expect(real.stdout).toContain('Novos efetivos 2027: 1')
    expect(real.stdout).toContain('--no-commit')
    expect(real.stderr).not.toContain('NETWORK_ATTEMPTED')

    const moduleText = readFileSync(join(dir, 'src/season2027Results.ts'), 'utf8')
    expect(moduleText).toContain('SEASON_2027_CUTOFF_UTC')
    expect(parsePackagedResults(moduleText)).toEqual([
      {
        home: 'fluminense',
        away: 'mirassol',
        homeGoals: 1,
        awayGoals: 0,
        kickoff: '2027-01-27T23:00Z',
        source: 'espn',
        sourceRef: '900001',
      },
    ])
    const logText = readFileSync(join(dir, 'docs/atualizacoes-2027.md'), 'utf8')
    expect(logText).toContain('# Log de atualizações automáticas — Série A 2027')
    expect(logText).toContain('- fluminense 1–0 mirassol (espn, 900001)')
    expect(logText).toContain('1 disputados + 379 pendentes = 380')
    expect(readFileSync(join(dir, 'src/currentSeasonResults.ts'), 'utf8')).toBe(before2026.results)
    expect(readFileSync(join(dir, 'src/sourceMetadata.ts'), 'utf8')).toBe(before2026.metadata)
  })

  it('rejeita par da coleta fora do calendário 2027 sem publicar', () => {
    const { dir } = fixtureRepo()
    const invalid = JSON.parse(ESPN_ROUND1)
    invalid.events[0].competitions[0].competitors[0].team.displayName = 'Botafogo'
    invalid.events[0].competitions[0].competitors[1].team.displayName = 'Internacional'
    writeFileSync(join(dir, 'data/source-snapshots/espn-scoreboard-2027-01-27.json'), JSON.stringify(invalid))

    const run = runUpdater(dir, { today: ROUND1_DAY, extraArgs: ['--no-commit'] })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('Coleta rejeitada')
    expect(run.stderr).toContain('CBF 2027')
    expect(existsSync(join(dir, 'src/season2027Results.ts'))).toBe(false)
  })
})
