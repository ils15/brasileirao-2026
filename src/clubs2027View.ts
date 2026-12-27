import { clubs2027 } from './serieA2027'

/** Apresentação dos clubes da Série A 2027 (nome, iniciais, data curta). */

export interface Club2027View {
  id: string
  club: string
  initials: string
}

/** Iniciais de fallback do escudo (ex.: Fortaleza → FOR, Vila Nova → VN). */
export function clubInitials(name: string): string {
  const stop = new Set(['da', 'de', 'do'])
  const words = name
    .split(/[\s-]+/)
    .filter((word) => word.length > 0 && !stop.has(word.toLocaleLowerCase('pt-BR')))
  if (words.length === 0) return '?'
  if (words.length === 1) return words[0]!.slice(0, 3).toLocaleUpperCase('pt-BR')
  return words.map((word) => word[0]!).slice(0, 3).join('').toLocaleUpperCase('pt-BR')
}

export const clubs2027List: readonly Club2027View[] = Object.entries(clubs2027)
  .map(([id, club]) => ({ id, club, initials: clubInitials(club) }))
  .sort((left, right) => left.club.localeCompare(right.club, 'pt-BR'))

/** Data ISO (`YYYY-MM-DD`) em `dd/mm/aaaa`, sem fuso. */
export function formatIsoDateBr(iso: string): string {
  const [year, month, day] = iso.split('-')
  if (!year || !month || !day) return iso
  return `${day}/${month}/${year}`
}
