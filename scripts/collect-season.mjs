import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { currentSeasonResults as results, CURRENT_SEASON_SOURCE } from '../src/currentSeasonResults.ts';
import { cbfOfficialSchedule } from '../src/cbfOfficialSchedule.ts';
import { filterAtOrBeforeAnalyticalCutoff } from '../src/sourceMetadata.ts';
const check = process.argv.includes('--check'), fail = (m) => { throw new Error(m); }, read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const id = (v) => (typeof v === 'string' && v.length > 0) || (typeof v === 'number' && Number.isFinite(v));
const sha = createHash('sha256').update(readFileSync('data/source-snapshots/cbf-basic-fixtures-2027.pdf')).digest('hex'), s27 = read('data/serie-a-2027.json');
if (s27.year !== 2027 || s27.sha256 !== sha || typeof s27.url !== 'string' || !s27.url) fail('invalid 2027 metadata/hash');
if (!Array.isArray(s27.fixtures) || s27.fixtures.length !== 380) fail('invalid 2027 fixtures count');
const clubs = new Set(), fpairs = new Set();
for (const f of s27.fixtures) { if (!f || typeof f.home !== 'string' || typeof f.away !== 'string' || f.home === f.away || !id(f.round) || !id(f.ref) || !Array.isArray(f.dates) || f.dates.some((d) => typeof d !== 'string')) fail('invalid 2027 fixture'); clubs.add(f.home); clubs.add(f.away); const k = `${f.home}|${f.away}`; if (fpairs.has(k)) fail('duplicate fixture pair'); fpairs.add(k); }
if (clubs.size !== 20) fail('2027 fixture clubs');
const schedule = new Map();
for (const [ref, round, home, away] of cbfOfficialSchedule) { const k = `${home}|${away}`; if (schedule.has(k)) fail('duplicate CBF pair'); schedule.set(k, { ref, round }); }
if (schedule.size !== 380) fail('CBF schedule incomplete');
const real = filterAtOrBeforeAnalyticalCutoff(results);
if (real.length !== results.length || results.length !== 380) fail('2026 results incomplete/cutoff');
const seen = new Set(), refs = new Set(), matches = [];
for (const r of real) { if (typeof r.kickoff !== 'string' || new Date(r.kickoff).getUTCFullYear() !== 2026) fail('2026 kickoff'); if (!Number.isInteger(r.homeGoals) || r.homeGoals < 0 || !Number.isInteger(r.awayGoals) || r.awayGoals < 0) fail('integer scores'); if (typeof r.source !== 'string' || !r.source || typeof r.sourceRef !== 'string' || !r.sourceRef) fail('source/sourceRef'); const k = `${r.home}|${r.away}`; if (seen.has(k)) fail('duplicate result pair'); seen.add(k); const info = schedule.get(k); if (!info) fail('unreconciled result'); if (refs.has(String(info.ref))) fail('duplicate ref'); refs.add(String(info.ref)); matches.push({ ...r, ref: info.ref, round: info.round }); }
if (seen.size !== schedule.size) fail('missing 2026 results');
matches.sort((a, b) => (String(a.ref) < String(b.ref) ? -1 : String(a.ref) > String(b.ref) ? 1 : 0));
const legacyPath = 'data/legacy-2026.json', out = JSON.stringify({ year: 2026, source: CURRENT_SEASON_SOURCE, matches }, null, 2) + '\n', exists = existsSync(legacyPath);
if (exists) { if (readFileSync(legacyPath, 'utf8') !== out) fail(check ? 'legacy-2026.json diverges' : 'refusing to overwrite different data/legacy-2026.json'); } else { if (check) fail('data/legacy-2026.json missing'); writeFileSync(legacyPath, out, {flag:"wx"}); }
console.log(JSON.stringify({ changed: !exists, matches: matches.length, fixtures: s27.fixtures.length, clubs: clubs.size }));
