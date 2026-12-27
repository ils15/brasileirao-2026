import data from '../data/serie-a-2027.json'
import { validateScheduleRows } from './scheduleValidation'

/**
 * Pacote 2027 (Tabela Básica CBF): 20 clubes e 380 jogos. Módulo leve — não
 * importa histórico nem temporada 2026 — para o boot do painel 2027.
 */
export const clubs2027: Record<string, string> = data.clubs
export const fixtures2027 = data.fixtures
export const source2027 = data.url
export const meta2027 = {
  year: data.year,
  kind: data.kind,
  url: data.url,
  article: data.article,
  sha256: data.sha256,
  issued: data.issued,
  collected: data.collected,
} as const

export type Fixture2027 = (typeof fixtures2027)[number]

export function validateSchedule(rows: typeof fixtures2027): void {
  validateScheduleRows(rows, clubs2027)
}
validateSchedule(fixtures2027)
