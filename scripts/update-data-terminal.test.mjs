/**
 * No-op terminal do updater (D03=A): pacote 380/380 com calendário completo e
 * nenhum pendente sai **antes de qualquer fetch**, e só `--force` ignora essa
 * parada. O teste roda o script real num diretório fixture (scripts copiados,
 * calendário completo e um resultado sintético por par), com `--offline
 * --dry-run` e um preload que transforma qualquer `fetch` em falha: se a
 * coleta de rede acontecer, o run não termina verde.
 *
 * Nada aqui afirma dado do pacote real: as datas são sintéticas e o número de
 * resultados é derivado do calendário carregado do `src/` do repositório.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { loadCbfSchedule } from './lib/dataPipeline.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SCHEDULE_SOURCE = join(ROOT, 'src/cbfOfficialSchedule.ts')
const NO_NETWORK_PRELOAD = "globalThis.fetch = () => { throw new Error('NETWORK_ATTEMPTED') }\n"

// data-fixa: fixture sintética de kickoff — dia e corte inventados; o corte do
// pacote vigente vem de src/sourceMetadata.ts e não entra neste teste.
const FIXTURE_KICKOFF = '2026-08-15T19:00:00Z'
const FIXTURE_DAY = '2026-08-15'
const FIXTURE_CUTOFF = '2026-08-15T00:00:00Z'

const tempDirs = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** Um resultado sintético por par do calendário → pacote terminal. */
function resultsModule(schedule) {
  const lines = schedule.map(({ ref, home, away }) =>
    `  { home: "${home}", away: "${away}", homeGoals: 1, awayGoals: 0, kickoff: "${FIXTURE_KICKOFF}", source: "football-data", sourceRef: "fixture-${ref}" },`)
  return `export const currentSeasonResults = [\n${lines.join('\n')}\n]\n`
}

/** Diretório isolado com o updater copiado e o pacote terminal completo. */
function terminalFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'brasileirao-updater-terminal-'))
  tempDirs.push(dir)

  cpSync(join(ROOT, 'scripts'), join(dir, 'scripts'), { recursive: true })
  mkdirSync(join(dir, 'src'), { recursive: true })
  mkdirSync(join(dir, 'data/source-snapshots'), { recursive: true })
  mkdirSync(join(dir, 'public'), { recursive: true })

  const schedule = loadCbfSchedule(join(ROOT, 'src'))
  cpSync(SCHEDULE_SOURCE, join(dir, 'src/cbfOfficialSchedule.ts'))
  writeFileSync(join(dir, 'src/currentSeasonResults.ts'), resultsModule(schedule))
  // Só existem para o fluxo `--force` passar do guard e ler o corte.
  writeFileSync(join(dir, 'src/advancedStats2026.ts'), `export const advancedStats2026 = { fetchedAt: '${FIXTURE_CUTOFF}' }\n`)
  writeFileSync(join(dir, 'src/sourceMetadata.ts'), `export const ANALYTICAL_CUTOFF_UTC = '${FIXTURE_CUTOFF}'\n`)
  // Snapshot vazio e válido: o fluxo forçado chega à coleta local, sem rede.
  writeFileSync(join(dir, 'data/source-snapshots/football-data-BR.csv'), 'Country,League,Season,Date,Time,Home,Away,HG,AG,Res\n')
  writeFileSync(join(dir, `data/source-snapshots/espn-scoreboard-${FIXTURE_DAY}.json`), '{"events":[]}\n')
  writeFileSync(join(dir, 'no-network.cjs'), NO_NETWORK_PRELOAD)

  return { dir, schedule }
}

function runUpdater(dir, extraArgs = []) {
  return spawnSync(
    process.execPath,
    [
      join(dir, 'scripts/update-data.mjs'),
      '--offline',
      '--dry-run',
      '--no-projections',
      `--today=${FIXTURE_DAY}`,
      `--cutoff=${FIXTURE_CUTOFF}`,
      ...extraArgs,
    ],
    {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, FETCH: '', NODE_OPTIONS: `--require=${join(dir, 'no-network.cjs')}` },
    },
  )
}

describe('update-data — no-op de temporada encerrada (D03=A)', () => {
  it('sem --force: anuncia TEMPORADA_ENCERRADA, sai 0, sem fetch nem escrita', () => {
    const { dir, schedule } = terminalFixture()
    const before = {
      results: readFileSync(join(dir, 'src/currentSeasonResults.ts'), 'utf8'),
      metadata: readFileSync(join(dir, 'src/sourceMetadata.ts'), 'utf8'),
      snapshots: readdirSync(join(dir, 'data/source-snapshots')).sort(),
    }

    const run = runUpdater(dir)

    expect(run.status).toBe(0)
    expect(run.stdout).toContain('::notice::TEMPORADA_ENCERRADA')
    expect(run.stdout).toContain(`pacote final ${schedule.length}/${schedule.length} já publicado`)
    expect(run.stderr).not.toContain('NETWORK_ATTEMPTED')
    // A parada acontece antes do log de corte/coleta: nada de rede ou snapshot.
    expect(run.stdout).not.toContain('Corte empacotado')
    expect(run.stdout).not.toContain('Novos efetivos')

    expect(readFileSync(join(dir, 'src/currentSeasonResults.ts'), 'utf8')).toBe(before.results)
    expect(readFileSync(join(dir, 'src/sourceMetadata.ts'), 'utf8')).toBe(before.metadata)
    expect(readdirSync(join(dir, 'data/source-snapshots')).sort()).toEqual(before.snapshots)
    expect(existsSync(join(dir, 'docs/atualizacoes.md'))).toBe(false)
  })

  it('com --force: não emite o notice e segue o fluxo normal de coleta', () => {
    const { dir } = terminalFixture()

    const run = runUpdater(dir, ['--force'])

    expect(run.status).toBe(0)
    expect(run.stdout).not.toContain('TEMPORADA_ENCERRADA')
    expect(run.stdout).toContain('Corte (--cutoff):')
    expect(run.stdout).toContain('Novos efetivos:')
    expect(run.stderr).not.toContain('NETWORK_ATTEMPTED')
  })
})
