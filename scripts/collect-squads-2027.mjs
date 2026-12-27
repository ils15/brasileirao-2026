/**
 * Coleta de elencos 2027, estatísticas de jogadores e mapas (calor/chutes) do
 * FotMob para os 20 clubes da Série A 2027.
 *
 * Fontes (todas públicas, uma requisição por página/arquivo, sem credenciais):
 *  - página do clube (`/en-GB/teams/<id>/<slug>`): `__NEXT_DATA__` →
 *    `fallback["team-<id>"]` (elenco atual + temporadas de liga);
 *  - arquivos de estatística por liga/temporada
 *    (`data.fotmob.com/stats/<liga>/season/<seasonId>/<métrica>.json`);
 *  - página do jogador (`/en-GB/players/<id>/<slug>`): `__NEXT_DATA__` →
 *    `fallback["player:<id>"]` → `firstSeasonStats.heatmap/shotmap`.
 *
 * Saída:
 *  - snapshots em `data/source-snapshots/fotmob/` + `manifest.json` (URL,
 *    fetchedAt, SHA-256, bytes de cada arquivo);
 *  - módulos gerados `src/squads2027.ts` e `src/playerMaps2027.ts`.
 *
 * Uso:
 *   node scripts/collect-squads-2027.mjs                 # coleta (rede) e grava
 *   node scripts/collect-squads-2027.mjs --dry-run       # coleta e mede sem escrever
 *   node scripts/collect-squads-2027.mjs --offline       # só snapshots locais
 *   node scripts/collect-squads-2027.mjs --season=2026   # restringe temporadas
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  FOTMOB_LEAGUES,
  FOTMOB_PLAYER_URL,
  FOTMOB_STATS_URL,
  FOTMOB_TEAMS_2027,
  FOTMOB_TEAM_URL,
  HEATMAP_COLS,
  HEATMAP_ROWS,
  PLAYER_STAT_KEYS,
  buildPlayerStats,
  canonicalJson,
  mergeLeagueStats,
  parsePlayerPage,
  parseStatFile,
  parseTeamPage,
  sha256Hex,
  slugify,
  validateSquads2027,
} from './lib/fotmob2027.mjs'
import { renderPlayerMapsModule, renderSquadsModule } from './lib/squads2027Module.mjs'

const rootDefault = join(dirname(fileURLToPath(import.meta.url)), '..')
export const SNAPSHOT_DIR = 'data/source-snapshots/fotmob'
export const MANIFEST_FILE = 'manifest.json'
export const SQUADS_MODULE = 'src/squads2027.ts'
export const MAPS_MODULE = 'src/playerMaps2027.ts'
export const DEFAULT_SEASONS = ['2026', '2027']

const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const RETRIES = 2
const TIMEOUT_MS = 40_000

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function readJsonIfExists(path) {
  if (!existsSync(path)) return null
  return JSON.parse(readFileSync(path, 'utf8'))
}

function writeIfChanged(path, content) {
  if (existsSync(path)) {
    const current = readFileSync(path, 'utf8')
    if (current === content) return 'unchanged'
  }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
  return 'written'
}

function fileSha(path) {
  return sha256Hex(readFileSync(path))
}

/** Conteúdo do snapshot de time sem os metadados voláteis de captura. */
function teamContentKey(snapshot) {
  return canonicalJson({
    clubId: snapshot.clubId,
    clubName: snapshot.clubName,
    teamId: snapshot.teamId,
    teamName: snapshot.teamName,
    leagueSeasons: snapshot.leagueSeasons,
    players: snapshot.players,
  })
}

function mapsContentKey(entries) {
  const ordered = [...entries.entries()].sort((left, right) => left[0] - right[0])
  return canonicalJson(ordered)
}

function combinedSha(entries) {
  const canonical = entries
    .map(([name, sha]) => `${name}:${sha}`)
    .sort()
    .join('\n')
  return sha256Hex(canonical)
}

async function fetchText(url, { fetchImpl, retries = RETRIES }) {
  let lastError = null
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: {
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          'accept-language': 'en-GB,en;q=0.9',
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const text = await response.text()
      return { text, bytes: Buffer.byteLength(text) }
    } catch (error) {
      lastError = error
      if (attempt < retries) await sleep(700 * (attempt + 1))
    }
  }
  throw new Error(`falha ao buscar ${url}: ${lastError?.message ?? lastError}`)
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length)
  let cursor = 0
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await worker(items[index], index)
    }
  })
  await Promise.all(runners)
  return results
}

function manifestEntry(manifest, filename) {
  return manifest?.files?.[filename] ?? null
}

function setManifestEntry(manifest, filename, entry) {
  manifest.files[filename] = entry
}

/**
 * Executa a coleta. Devolve o resumo (para CLI, testes e relatório). Não
 * imprime nada por conta própria: quem chama decide o log.
 */
export async function collectSquads2027({
  root = rootDefault,
  fetchImpl = globalThis.fetch,
  now = () => new Date(),
  offline = false,
  dryRun = false,
  seasons = DEFAULT_SEASONS,
  playerConcurrency = 3,
  playerDelayMs = 120,
  onlyClubs = null,
  maxPlayerPages = null,
} = {}) {
  if (!offline && typeof fetchImpl !== 'function') throw new Error('fetchImpl ausente em modo online')
  const snapshotsDir = join(root, SNAPSHOT_DIR)
  const manifestPath = join(snapshotsDir, MANIFEST_FILE)
  const manifest = readJsonIfExists(manifestPath) ?? { version: 1, files: {} }
  const warnings = []
  const notices = []
  const network = { requests: 0, bytes: 0, errors: 0 }
  const startedAt = Date.now()
  let changed = false

  const serie2027 = JSON.parse(readFileSync(join(root, 'data/serie-a-2027.json'), 'utf8'))
  const clubIds = Object.keys(serie2027.clubs ?? {}).sort()
  const mappingClubIds = Object.keys(FOTMOB_TEAMS_2027).sort()
  if (JSON.stringify(clubIds) !== JSON.stringify(mappingClubIds)) {
    throw new Error(
      `mapa FotMob desalinhado com data/serie-a-2027.json:\n  clubes=${clubIds.join(',')}\n  mapa=${mappingClubIds.join(',')}`,
    )
  }
  const clubOrder = onlyClubs ? clubIds.filter((clubId) => onlyClubs.includes(clubId)) : clubIds

  // 1) Páginas de clube → elencos atuais + temporadas de liga.
  const squads = []
  for (const clubId of clubOrder) {
    const team = FOTMOB_TEAMS_2027[clubId]
    const url = FOTMOB_TEAM_URL(team.teamId, team.slug)
    const filename = `team-${clubId}.json`
    const path = join(snapshotsDir, filename)
    const previous = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
    let snapshot
    let entry = manifestEntry(manifest, filename)

    if (offline) {
      if (!previous) throw new Error(`--offline exige snapshot local ausente: ${SNAPSHOT_DIR}/${filename}`)
      snapshot = previous
      if (!entry) {
        entry = { kind: 'team', clubId, teamId: team.teamId, url: snapshot.sourceUrl, fetchedAt: snapshot.fetchedAt, sha256: fileSha(path), bytes: Buffer.byteLength(readFileSync(path)) }
        setManifestEntry(manifest, filename, entry)
      }
    } else {
      const { text, bytes } = await fetchText(url, { fetchImpl })
      network.requests += 1
      network.bytes += bytes
      const fetchedAt = now().toISOString()
      const parsed = parseTeamPage({
        html: text,
        url,
        fetchedAt,
        clubId,
        clubName: serie2027.clubs[clubId],
        teamId: team.teamId,
      })
      if (previous && teamContentKey(previous) === teamContentKey(parsed)) {
        snapshot = previous
      } else {
        snapshot = parsed
        if (!dryRun) {
          const content = `${JSON.stringify(snapshot, null, 1)}\n`
          writeIfChanged(path, content)
          entry = {
            kind: 'team',
            clubId,
            teamId: team.teamId,
            url,
            fetchedAt,
            sha256: sha256Hex(content),
            bytes: Buffer.byteLength(content),
            htmlSha256: snapshot.htmlSha256,
            htmlBytes: bytes,
          }
          setManifestEntry(manifest, filename, entry)
          changed = true
        } else {
          entry = { kind: 'team', clubId, teamId: team.teamId, url, fetchedAt, sha256: null, bytes: 0, htmlSha256: snapshot.htmlSha256, htmlBytes: bytes }
        }
      }
    }
    squads.push({
      clubId,
      clubName: serie2027.clubs[clubId],
      teamId: team.teamId,
      teamName: snapshot.teamName,
      sourceUrl: snapshot.sourceUrl,
      players: snapshot.players,
      leagueSeasons: snapshot.leagueSeasons ?? [],
      snapshotFile: filename,
    })
  }

  if (onlyClubs) {
    return { partial: true, clubs: squads.length, warnings, notices, network, elapsedMs: Date.now() - startedAt }
  }

  // 2) Resolve seasonIds (Série A/B) a partir das páginas dos clubes.
  const seasonIndex = new Map()
  for (const squad of squads) {
    for (const entry of squad.leagueSeasons) {
      const key = `${entry.season}:${entry.league}`
      const existing = seasonIndex.get(key)
      if (!existing) seasonIndex.set(key, entry.seasonId)
      else if (existing !== entry.seasonId) {
        throw new Error(`seasonId divergente para ${key}: ${existing} × ${entry.seasonId}`)
      }
    }
  }
  const seasonsFound = [...new Set([...seasonIndex.keys()].map((key) => key.split(':')[0]))]
  const selectedSeasons = seasons.filter((season) => seasonsFound.includes(season))
  for (const season of seasons) {
    if (!seasonsFound.includes(season)) notices.push(`Temporada ${season} ainda não aparece nas páginas do FotMob; nada coletado para ela.`)
  }

  // 3) Arquivos de estatística por liga/temporada.
  const statsFiles = new Map() // season → { A: { stat: parsed }, B: {...} }
  const statsEntries = []
  for (const season of selectedSeasons) {
    const perLeague = {}
    for (const leagueKey of ['A', 'B']) {
      const seasonId = seasonIndex.get(`${season}:${leagueKey}`)
      if (!seasonId) {
        if (leagueKey === 'B' && season === '2026') warnings.push(`Série B ${season} sem seasonId nas páginas dos clubes; promovidos ficam sem estatística de 2026.`)
        continue
      }
      const files = {}
      for (const statKey of PLAYER_STAT_KEYS) {
        const league = FOTMOB_LEAGUES[leagueKey]
        const url = FOTMOB_STATS_URL(league.id, seasonId, statKey)
        const filename = `stats-${league.key}-${season}-${statKey}.json`
        const path = join(snapshotsDir, filename)
        const previousText = existsSync(path) ? readFileSync(path, 'utf8') : null
        let text
        if (offline) {
          if (!previousText) throw new Error(`--offline exige snapshot local ausente: ${SNAPSHOT_DIR}/${filename}`)
          text = previousText
        } else {
          const fetched = await fetchText(url, { fetchImpl })
          network.requests += 1
          network.bytes += fetched.bytes
          text = fetched.text
        }
        const parsed = parseStatFile(text, statKey)
        files[statKey] = parsed
        if (!offline) {
          const previousParsed = previousText ? safeParseStat(previousText, statKey) : null
          if (!previousParsed || previousParsed.key !== canonicalJson(parsed)) {
            if (!dryRun) {
              const content = text.endsWith('\n') ? text : `${text}\n`
              writeIfChanged(path, content)
              const entry = {
                kind: 'stats',
                league: leagueKey,
                season,
                seasonId,
                statKey,
                url,
                fetchedAt: now().toISOString(),
                sha256: sha256Hex(content),
                bytes: Buffer.byteLength(content),
              }
              setManifestEntry(manifest, filename, entry)
              changed = true
              statsEntries.push([filename, entry.sha256])
            } else {
              statsEntries.push([filename, sha256Hex(text)])
            }
          } else {
            const entry = manifestEntry(manifest, filename)
            statsEntries.push([filename, entry?.sha256 ?? fileSha(path)])
          }
        } else {
          const entry = manifestEntry(manifest, filename)
          statsEntries.push([filename, entry?.sha256 ?? fileSha(path)])
        }
      }
      perLeague[leagueKey] = files
    }
    statsFiles.set(season, perLeague)
  }

  // 4) Estatísticas por jogador (merge das ligas) por temporada.
  const teamIdToClubId = new Map(Object.entries(FOTMOB_TEAMS_2027).map(([clubId, team]) => [team.teamId, clubId]))
  const statsBySeason = new Map()
  for (const season of selectedSeasons) {
    const perLeague = statsFiles.get(season) ?? {}
    const statsByLeague = {}
    for (const leagueKey of ['A', 'B']) {
      const files = perLeague[leagueKey]
      if (!files || Object.keys(files).length === 0) continue
      const merged = mergeLeagueStats({
        leagueKey,
        season,
        seasonId: seasonIndex.get(`${season}:${leagueKey}`),
        files,
      })
      if (merged.extras.length > 0) {
        warnings.push(
          `Liga ${leagueKey} ${season}: ${merged.extras.length} linha(s) de estatística sem minutos em mins_played (ex.: ${merged.extras
            .slice(0, 3)
            .map((extra) => `${extra.key}:${extra.id}`)
            .join(', ')})`,
        )
      }
      statsByLeague[leagueKey] = merged
    }
    statsBySeason.set(season, buildPlayerStats({ statsByLeague, teamIdToClubId }))
  }

  // 5) Páginas dos jogadores → mapas de calor/chutes (só quem tem estatística
  //    em alguma temporada coletada).
  const squadPlayers = new Map()
  for (const squad of squads) {
    for (const player of squad.players) squadPlayers.set(player.id, { ...player, clubId: squad.clubId, clubName: squad.clubName })
  }
  const targetIds = new Set()
  for (const seasonStats of statsBySeason.values()) {
    for (const playerId of seasonStats.keys()) {
      if (squadPlayers.has(playerId)) targetIds.add(playerId)
    }
  }
  let targets = [...targetIds].sort((left, right) => left - right)
  if (maxPlayerPages !== null) targets = targets.slice(0, maxPlayerPages)

  const mapsBySeason = new Map()
  for (const season of selectedSeasons) mapsBySeason.set(season, new Map())
  const playerSnapshots = new Map() // filename → { season, file }
  let playerPagesFetched = 0
  let playerFailures = 0
  const playerFailuresList = []

  const mapsState = new Map() // season → Map(playerId → entry)
  for (const season of selectedSeasons) {
    mapsState.set(season, new Map())
  }

  if (targets.length > 0) {
    await mapWithConcurrency(targets, playerConcurrency, async (playerId) => {
      const player = squadPlayers.get(playerId)
      const url = FOTMOB_PLAYER_URL(playerId, slugify(player.name))
      let fetched = null
      if (!offline) {
        try {
          const response = await fetchText(url, { fetchImpl })
          network.requests += 1
          network.bytes += response.bytes
          playerPagesFetched += 1
          const fetchedAt = now().toISOString()
          fetched = parsePlayerPage({ html: response.text, url, fetchedAt, playerId })
          if (playerDelayMs > 0) await sleep(playerDelayMs)
        } catch (error) {
          playerFailures += 1
          playerFailuresList.push(`${playerId} (${player.name}): ${error.message}`)
          network.errors += 1
        }
      }
      for (const season of selectedSeasons) {
        const state = mapsState.get(season)
        const previous = state.get(playerId) ?? null
        if (fetched && fetched.season === season) {
          const content = {
            name: fetched.name,
            url: fetched.sourceUrl,
            competition: fetched.competition,
            leagueId: fetched.leagueId,
            heatPoints: fetched.heatPoints,
            grid: fetched.grid,
            shots: fetched.shots,
            statsSection: fetched.statsSection,
          }
          const previousKey = previous
            ? canonicalJson({
                name: previous.name,
                url: previous.sourceUrl,
                competition: previous.competition,
                leagueId: previous.leagueId,
                heatPoints: previous.heatPoints,
                grid: previous.grid,
                shots: previous.shots,
                statsSection: previous.statsSection,
              })
            : null
          if (previous && previousKey === canonicalJson(content)) {
            state.set(playerId, previous)
          } else {
            state.set(playerId, {
              ...content,
              fetchedAt: fetched.fetchedAt,
              htmlSha256: fetched.htmlSha256,
            })
            changed = true
          }
        } else if (previous) {
          state.set(playerId, previous)
          if (fetched && fetched.season !== season) {
            // Página já mostra temporada mais nova; o mapa da temporada antiga
            // fica com o snapshot anterior.
          }
        } else if (fetched && fetched.season !== season) {
          warnings.push(`Jogador ${playerId} (${player.name}): página traz temporada ${fetched.season}, sem mapa para ${season}.`)
        }
      }
    })
  }

  if (playerFailures > Math.max(2, Math.floor(targets.length * 0.02))) {
    throw new Error(
      `muitas falhas na coleta de páginas de jogador (${playerFailures}/${targets.length}); nada foi escrito:\n  - ${playerFailuresList.slice(0, 8).join('\n  - ')}`,
    )
  }
  for (const failure of playerFailuresList.slice(0, 5)) warnings.push(`Falha na página do jogador ${failure}`)
  if (playerFailuresList.length > 5) warnings.push(`… e mais ${playerFailuresList.length - 5} falha(s) de página de jogador`)

  // 6) Snapshots de mapas por temporada + validação.
  const coverageBySeason = {}
  for (const season of selectedSeasons) {
    const state = mapsState.get(season)
    if (!offline) {
      const filename = `player-maps-${season}.json`
      const path = join(snapshotsDir, filename)
      const previous = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
      const previousPlayers = new Map(Object.entries(previous?.players ?? {}).map(([id, value]) => [Number(id), value]))
      let seasonChanged = false
      for (const [playerId, entry] of state) {
        const prev = previousPlayers.get(playerId)
        if (!prev) {
          seasonChanged = true
          break
        }
        const same =
          canonicalJson({
            name: prev.name,
            url: prev.url,
            competition: prev.competition,
            leagueId: prev.leagueId,
            heatPoints: prev.heatPoints,
            grid: prev.grid,
            shots: prev.shots,
            statsSection: prev.statsSection,
          }) ===
          canonicalJson({
            name: entry.name,
            url: entry.url,
            competition: entry.competition,
            leagueId: entry.leagueId,
            heatPoints: entry.heatPoints,
            grid: entry.grid,
            shots: entry.shots,
            statsSection: entry.statsSection,
          })
        if (!same) seasonChanged = true
      }
      if (previous && Object.keys(previous.players ?? {}).length !== state.size) seasonChanged = true
      const playersObject = {}
      for (const playerId of [...state.keys()].sort((a, b) => a - b)) {
        const entry = state.get(playerId)
        const prev = previousPlayers.get(playerId)
        const unchanged =
          prev &&
          canonicalJson({
            name: prev.name,
            url: prev.url,
            competition: prev.competition,
            leagueId: prev.leagueId,
            heatPoints: prev.heatPoints,
            grid: prev.grid,
            shots: prev.shots,
            statsSection: prev.statsSection,
          }) ===
            canonicalJson({
              name: entry.name,
              url: entry.url,
              competition: entry.competition,
              leagueId: entry.leagueId,
              heatPoints: entry.heatPoints,
              grid: entry.grid,
              shots: entry.shots,
              statsSection: entry.statsSection,
            })
        const chosen = unchanged ? prev : entry
        playersObject[playerId] = {
          name: chosen.name,
          url: chosen.url,
          fetchedAt: chosen.fetchedAt,
          htmlSha256: chosen.htmlSha256,
          competition: chosen.competition,
          leagueId: chosen.leagueId,
          heatPoints: chosen.heatPoints,
          grid: chosen.grid,
          shots: chosen.shots,
          statsSection: chosen.statsSection,
        }
      }
      if (!dryRun && (seasonChanged || !previous)) {
        const payload = {
          version: 1,
          season,
          collectedAt: now().toISOString(),
          grid: { cols: HEATMAP_COLS, rows: HEATMAP_ROWS },
          players: playersObject,
        }
        const content = `${JSON.stringify(payload, null, 0)}\n`
        writeIfChanged(path, content)
        setManifestEntry(manifest, filename, {
          kind: 'maps',
          season,
          fetchedAt: payload.collectedAt,
          sha256: sha256Hex(content),
          bytes: Buffer.byteLength(content),
          players: state.size,
          playerPages: Object.values(playersObject).length,
        })
        changed = true
      }
      const entry = manifestEntry(manifest, filename)
      playerSnapshots.set(season, { filename, sha: entry?.sha256 ?? null })
    } else {
      const filename = `player-maps-${season}.json`
      const path = join(snapshotsDir, filename)
      if (!existsSync(path)) {
        state.clear()
        warnings.push(`Sem snapshot de mapas para ${season} (${SNAPSHOT_DIR}/${filename}); temporada seguirá sem mapas.`)
      } else {
        const payload = JSON.parse(readFileSync(path, 'utf8'))
        for (const [id, entry] of Object.entries(payload.players ?? {})) state.set(Number(id), entry)
        const entry = manifestEntry(manifest, filename)
        playerSnapshots.set(season, { filename, sha: entry?.sha256 ?? fileSha(path) })
      }
      for (const playerId of [...state.keys()]) {
        if (!squadPlayers.has(playerId)) state.delete(playerId)
      }
    }
    mapsBySeason.set(season, state)
    coverageBySeason[season] = validateSquads2027({
      clubs: serie2027.clubs,
      squads,
      stats: statsBySeason.get(season) ?? new Map(),
      maps: state,
      season,
    })
  }

  // 7) Hashes de procedência e renderização dos módulos.
  const teamEntries = squads.map((squad) => {
    const filename = squad.snapshotFile
    const entry = manifestEntry(manifest, filename)
    const sha = entry?.sha256 ?? (existsSync(join(snapshotsDir, filename)) ? fileSha(join(snapshotsDir, filename)) : null)
    return [filename, sha]
  })
  const teamsSha256 = combinedSha(teamEntries.filter(([, sha]) => sha))
  const statsSha256 = combinedSha(statsEntries.filter(([, sha]) => sha))
  const seasonsWithMaps = [...mapsBySeason.keys()].filter((season) => mapsBySeason.get(season).size > 0)
  const mapsSha256 = combinedSha(
    seasonsWithMaps.map((season) => {
      const info = playerSnapshots.get(season)
      return [info?.filename ?? `player-maps-${season}.json`, info?.sha ?? combinedSha([])]
    }),
  )

  const collectedAt = offline
    ? manifest.collectedAt ?? now().toISOString()
    : changed
      ? now().toISOString()
      : manifest.collectedAt ?? now().toISOString()

  const mappedPlayers = Math.max(0, ...seasonsWithMaps.map((season) => mapsBySeason.get(season).size))
  const statsMeta = {
    collectedAt,
    teamsSha256,
    statsSha256,
    mapsSha256,
    statsFiles: statsEntries.length,
    playerPages: mappedPlayers,
  }
  const squadsModule = renderSquadsModule({ squads, statsBySeason, meta: statsMeta })
  const mapsModule = renderPlayerMapsModule({
    mapsBySeason,
    meta: { collectedAt, mapsSha256, gridCols: HEATMAP_COLS, gridRows: HEATMAP_ROWS, playerPages: statsMeta.playerPages },
  })

  let modules = { squads: 'skipped', maps: 'skipped' }
  if (!dryRun) {
    modules = {
      squads: writeIfChanged(join(root, SQUADS_MODULE), squadsModule),
      maps: writeIfChanged(join(root, MAPS_MODULE), mapsModule),
    }
    if (modules.squads === 'written' || modules.maps === 'written') changed = true
    if (changed || modules.squads === 'written' || modules.maps === 'written') {
      manifest.version = 1
      manifest.season = selectedSeasons.at(-1) ?? ''
      manifest.seasons = selectedSeasons
      manifest.collectedAt = collectedAt
      manifest.updatedAt = manifest.updatedAt && !changed ? manifest.updatedAt : now().toISOString()
      const content = `${JSON.stringify(manifest, null, 1)}\n`
      writeIfChanged(manifestPath, content)
    }
  }

  return {
    dryRun,
    offline,
    changed,
    seasons: selectedSeasons,
    network,
    elapsedMs: Date.now() - startedAt,
    playerPagesFetched,
    playerFailures,
    squads: squads.length,
    players: squadPlayers.size,
    targetPlayers: targets.length,
    statsFiles: statsEntries.length,
    modules,
    moduleBytes: {
      squads: Buffer.byteLength(squadsModule),
      maps: Buffer.byteLength(mapsModule),
    },
    coverage: coverageBySeason,
    hashes: { teams: teamsSha256, stats: statsSha256, maps: mapsSha256 },
    warnings,
    notices,
  }
}

function safeParseStat(text, statKey) {
  try {
    return { key: canonicalJson(parseStatFile(text, statKey)) }
  } catch {
    return null
  }
}

function parseArgs(argv) {
  const args = {
    dryRun: argv.includes('--dry-run'),
    offline: argv.includes('--offline'),
    seasons: DEFAULT_SEASONS,
    maxPlayerPages: null,
    onlyClubs: null,
  }
  for (const arg of argv) {
    if (arg.startsWith('--season=')) {
      args.seasons = arg
        .slice('--season='.length)
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    }
    if (arg.startsWith('--max-player-pages=')) args.maxPlayerPages = Number(arg.split('=')[1])
    if (arg.startsWith('--clubs=')) args.onlyClubs = arg.slice('--clubs='.length).split(',').filter(Boolean)
  }
  return args
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const summary = await collectSquads2027(args)
  for (const notice of summary.notices) console.log(`::notice::${notice}`)
  for (const warning of summary.warnings) console.warn(`::warning::${warning}`)
  console.log(JSON.stringify(summary, null, 2))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
