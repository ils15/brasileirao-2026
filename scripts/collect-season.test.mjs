// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { currentSeasonResults as results, CURRENT_SEASON_SOURCE } from '../src/currentSeasonResults.ts';
import { cbfOfficialSchedule } from '../src/cbfOfficialSchedule.ts';
import { filterAtOrBeforeAnalyticalCutoff } from '../src/sourceMetadata.ts';
const root = fileURLToPath(new URL('..', import.meta.url));
const json = (p) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8'));
describe('collect-season', () => {
  it('prova hash da fonte e reconcilia histórico 2026 com resultados reais e CBF', () => {
    const report = JSON.parse(execFileSync(process.execPath, ['scripts/collect-season.mjs', '--check'], { cwd: root, encoding: 'utf8' }));
    expect(report).toEqual({ changed: false, matches: cbfOfficialSchedule.length, fixtures: cbfOfficialSchedule.length, clubs: new Set(results.map(r => r.home)).size });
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
});
