// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { currentSeasonResults as results, CURRENT_SEASON_SOURCE } from '../src/currentSeasonResults.ts';
import { cbfOfficialSchedule } from '../src/cbfOfficialSchedule.ts';
import { filterAtOrBeforeAnalyticalCutoff } from '../src/sourceMetadata.ts';
const root = fileURLToPath(new URL('..', import.meta.url));
const json = (p) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8'));

const copyInto = (dir, rel) => {
  const src = `${root}/${rel}`;
  if (!existsSync(src)) return;
  const dest = join(dir, rel);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
};

const sha256File = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

const runCollector = (mutate) => {
  const dir = mkdtempSync(join(tmpdir(), 'collect-season-'));
  try {
    for (const rel of [
      'scripts/collect-season.mjs',
      'src/currentSeasonResults.ts',
      'src/cbfOfficialSchedule.ts',
      'src/sourceMetadata.ts',
      'src/scheduleValidation.ts',
      'data/source-snapshots/cbf-basic-fixtures-2027.pdf',
      'data/serie-a-2027.json',
      'data/legacy-2026.json',
    ]) copyInto(dir, rel);
    const seasonPath = join(dir, 'data/serie-a-2027.json');
    const legacyPath = join(dir, 'data/legacy-2026.json');
    const legacyHashBefore = sha256File(legacyPath);
    if (mutate) {
      const season = JSON.parse(readFileSync(seasonPath, 'utf8'));
      mutate(season);
      writeFileSync(seasonPath, `${JSON.stringify(season, null, 2)}\n`);
    }
    const result = spawnSync(process.execPath, ['scripts/collect-season.mjs', '--check'], { cwd: dir, encoding: 'utf8' });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr, legacyHashBefore, legacyHashAfter: sha256File(legacyPath) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const roundFixtures = (season, round) => season.fixtures.filter((f) => f.round === round);
const expectedReport = {
  changed: false,
  matches: cbfOfficialSchedule.length,
  fixtures: cbfOfficialSchedule.length,
  clubs: new Set(results.map((r) => r.home)).size,
};

describe('collect-season', () => {
  it('prova hash da fonte e reconcilia histórico 2026 com resultados reais e CBF', () => {
    const report = JSON.parse(execFileSync(process.execPath, ['scripts/collect-season.mjs', '--check'], { cwd: root, encoding: 'utf8' }));
    expect(report).toEqual(expectedReport);
    const hash = createHash('sha256').update(readFileSync(`${root}/data/source-snapshots/cbf-basic-fixtures-2027.pdf`)).digest('hex');
    const s27 = json('data/serie-a-2027.json');
    expect(s27.year).toBe(2027);
    expect(s27.sha256).toBe(hash);
    expect(typeof s27.url).toBe('string');
    expect(s27.fixtures.length).toBe(cbfOfficialSchedule.length);
    const clubs = new Set(), pairs = new Set();
    for (const f of s27.fixtures) {
      expect(typeof f.home).toBe('string');
      expect(typeof f.away).toBe('string');
      expect(f.home).not.toBe(f.away);
      expect(Array.isArray(f.dates)).toBe(true);
      clubs.add(f.home); clubs.add(f.away);
      pairs.add(`${f.home}|${f.away}`);
    }
    expect(clubs.size).toBe(20);
    expect(pairs.size).toBe(cbfOfficialSchedule.length);
    const schedule = new Map(cbfOfficialSchedule.map(([ref, round, home, away]) => [`${home}|${away}`, { ref, round }]));
    const real = filterAtOrBeforeAnalyticalCutoff(results);
    expect(real.length).toBe(results.length);
    const expected = real.map((r) => ({ ...r, ...schedule.get(`${r.home}|${r.away}`) })).sort((a, b) => (String(a.ref) < String(b.ref) ? -1 : String(a.ref) > String(b.ref) ? 1 : 0));
    const legacy = json('data/legacy-2026.json');
    expect(legacy).toEqual({ year: 2026, source: CURRENT_SEASON_SOURCE, matches: expected });
  });

  it('aceita tabela real em cópia temporária sem alterar legacy-2026.json', () => {
    const r = runCollector();
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual(expectedReport);
    expect(r.legacyHashAfter).toBe(r.legacyHashBefore);
  });

  it('aceita variante válida com janela atravessando o mês e ordem preservada', () => {
    const r = runCollector((season) => {
      for (const f of roundFixtures(season, 21)) f.dates = ['2027-07-30', '2027-08-01'];
    });
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual(expectedReport);
    expect(r.legacyHashAfter).toBe(r.legacyHashBefore);
  });

  const invalidCases = [
    ['1º jogo com dates []', (s) => { s.fixtures[0].dates = []; }],
    ['data 2027-02-29 inexistente', (s) => { s.fixtures[0].dates = ['2027-02-29']; }],
    ['ref 002 no 1º jogo', (s) => { s.fixtures[0].ref = '002'; }],
    ['round 2 no 1º jogo', (s) => { s.fixtures[0].round = 2; }],
    ['home "mirassol" no 1º jogo', (s) => { s.fixtures[0].home = 'mirassol'; }],
    ['datas fora de ordem', (s) => { s.fixtures[0].dates = ['2027-01-28', '2027-01-27']; }],
    ['datas repetidas', (s) => { s.fixtures[0].dates = ['2027-01-27', '2027-01-27']; }],
    ['data de 2026', (s) => { s.fixtures[0].dates = ['2026-01-27']; }],
    ['formato 27/01/2027', (s) => { s.fixtures[0].dates = ['27/01/2027']; }],
    ['formato com hora 2027-01-27T00:00:00', (s) => { s.fixtures[0].dates = ['2027-01-27T00:00:00']; }],
    ['datas divergentes dentro da mesma rodada', (s) => { roundFixtures(s, 1)[1].dates = ['2027-01-27']; }],
    ['returno sem mando invertido', (s) => {
      const round1 = roundFixtures(s, 1);
      const round2 = roundFixtures(s, 2);
      for (let i = 0; i < round1.length; i++) {
        [round1[i].home, round2[i].home] = [round2[i].home, round1[i].home];
        [round1[i].away, round2[i].away] = [round2[i].away, round1[i].away];
      }
    }],
  ];

  for (const [name, mutate] of invalidCases) {
    it(`rejeita calendário inválido (${name}) sem tocar legacy-2026.json`, () => {
      const r = runCollector(mutate);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(/schedule:/);
      expect(r.legacyHashAfter).toBe(r.legacyHashBefore);
    });
  }
});
