import { describe, expect, it } from 'vitest'
import { squads2027, playerStatsBySeason, SQUADS_SOURCE } from './squads2027'
import { playerMapsBySeason, PLAYER_MAPS_SOURCE } from './playerMaps2027'
import { scorers2026 } from './scorers2026'
import { clubs2027 as serieClubs2027 } from './seasons'

const serie2027 = { clubs: serieClubs2027 }
const stats2026 = (playerStatsBySeason as Record<string, Record<number, {
  league: 'A' | 'B'
  matches: number
  minutes: number
  goals: number
  assists: number
  yellow: number
  red: number
  xG: number
  xA: number
  clubId: string | null
  teamName: string
}>>)['2026'] ?? {}
const maps2026 = (playerMapsBySeason as Record<string, Record<number, { competition: string; heatPoints: number; grid: string; shots: string }>>)['2026'] ?? {}

describe('squads2027 — pacote de elencos e estatísticas', () => {
  it('cobre exatamente os 20 clubes de data/serie-a-2027.json', () => {
    expect(squads2027.length).toBe(20)
    expect(squads2027.map((club) => club.clubId).sort()).toEqual(Object.keys(serie2027.clubs).sort())
    for (const club of squads2027) {
      expect(club.name).toBe(serie2027.clubs[club.clubId])
      expect(club.players.length).toBeGreaterThanOrEqual(11)
      expect(club.players.some((player) => player.group === 'GK')).toBe(true)
      expect(club.sourceUrl).toMatch(/^https:\/\/www\.fotmob\.com\//)
    }
  })

  it('não repete jogador entre clubes e mantém ids/nomes válidos', () => {
    const seen = new Map<number, string>()
    for (const club of squads2027) {
      for (const player of club.players) {
        expect(seen.has(player.id), `id ${player.id} repetido`).toBe(false)
        seen.set(player.id, club.clubId)
        expect(player.name.length).toBeGreaterThan(0)
        expect(['GK', 'DEF', 'MID', 'ATT']).toContain(player.group)
      }
    }
    expect(seen.size).toBe(SQUADS_SOURCE.players)
    expect(SQUADS_SOURCE.coverage['2026'].playersWithStats).toBe([...seen.keys()].filter((id) => id in stats2026).length)
  })

  it('declara procedência e hashes SHA-256 em todos os módulos gerados', () => {
    expect(SQUADS_SOURCE.sha256.teams).toMatch(/^[0-9a-f]{64}$/)
    expect(SQUADS_SOURCE.sha256.stats).toMatch(/^[0-9a-f]{64}$/)
    expect(SQUADS_SOURCE.sha256.maps).toMatch(/^[0-9a-f]{64}$/)
    expect(PLAYER_MAPS_SOURCE.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(SQUADS_SOURCE.seasons).toContain('2026')
    expect(PLAYER_MAPS_SOURCE.seasons).toContain('2026')
    expect(PLAYER_MAPS_SOURCE.gridCols * PLAYER_MAPS_SOURCE.gridRows).toBe(60)
  })

  it('estatísticas 2026 têm invariantes de jogos/minutos/cartões/xG', () => {
    for (const [id, stat] of Object.entries(stats2026)) {
      expect(['A', 'B']).toContain(stat.league)
      expect(stat.matches).toBeGreaterThanOrEqual(1)
      expect(stat.minutes).toBeGreaterThanOrEqual(1)
      expect(stat.minutes).toBeLessThanOrEqual(stat.matches * 130)
      for (const value of [stat.goals, stat.assists, stat.yellow, stat.red, stat.xG, stat.xA]) {
        expect(value).toBeGreaterThanOrEqual(0)
      }
      expect(stat.teamName.length).toBeGreaterThan(0)
      if (stat.clubId !== null) expect(stat.clubId in serie2027.clubs).toBe(true)
      expect(Number.isFinite(Number(id))).toBe(true)
    }
  })

  it('mapas 2026 pertencem a jogadores do pacote e fecham contagem de grade/chutes', () => {
    const squadIds = new Set(squads2027.flatMap((club) => club.players.map((player) => player.id)))
    for (const [id, map] of Object.entries(maps2026)) {
      expect(squadIds.has(Number(id))).toBe(true)
      const cells = map.grid.split('.').map((token) => Number.parseInt(token, 36) || 0)
      expect(cells.length).toBe(60)
      expect(cells.reduce((sum, value) => sum + value, 0)).toBe(map.heatPoints)
      const shots = map.shots ? map.shots.split(';').filter(Boolean) : []
      for (const token of shots) {
        const [x, y, xg, code] = token.split(',').map(Number)
        expect(x).toBeGreaterThanOrEqual(0)
        expect(x).toBeLessThanOrEqual(100)
        expect(y).toBeGreaterThanOrEqual(0)
        expect(y).toBeLessThanOrEqual(100)
        expect(xg).toBeGreaterThanOrEqual(0)
        expect(xg).toBeLessThanOrEqual(1000)
        expect(code).toBeGreaterThanOrEqual(0)
        expect(code).toBeLessThanOrEqual(15)
      }
    }
    const playersWithMaps = Object.keys(maps2026).length
    expect(PLAYER_MAPS_SOURCE.coverage['2026'].players).toBe(playersWithMaps)
    const shots = Object.values(maps2026).reduce((sum, map) => sum + (map.shots ? map.shots.split(';').filter(Boolean).length : 0), 0)
    expect(PLAYER_MAPS_SOURCE.coverage['2026'].shots).toBe(shots)
  })

  it('artilharia 2026 do FotMob concorda com a artilharia ESPN do pacote (tolerância de 1 gol)', () => {
    const nameById = new Map(squads2027.flatMap((club) => club.players.map((player) => [player.id, player.name] as const)))
    const topScorers = [...scorers2026].sort((left, right) => right.goals - left.goals).slice(0, 12)
    let checked = 0
    for (const scorer of topScorers) {
      if (!(scorer.club in serie2027.clubs)) continue
      const match = Object.entries(stats2026).find(([id, stat]) =>
        stat.league === 'A' && stat.clubId === scorer.club && nameById.get(Number(id)) === scorer.name)
      if (!match) continue
      checked += 1
      expect(Math.abs(match[1].goals - scorer.goals)).toBeLessThanOrEqual(1)
    }
    expect(checked).toBeGreaterThanOrEqual(5)
  })
})
