/**
 * Calendário de temporadas: funções puras para descobrir qual temporada está
 * ativa a partir de datas UTC (`AAAA-MM-DD`) e das janelas de cada calendário.
 *
 * A Série A tem um calendário por ano civil: a janela vai da primeira data de
 * fixture à última. Entre o fim de uma temporada e o início da seguinte, a
 * temporada ativa é a próxima (fase `pre-season`) — é o que permite ao updater
 * de 2027 fazer no-op seguro antes da rodada 1 em vez de tratar 2026 encerrada
 * como se ainda fosse o alvo.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function isoDate(value, label) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) {
    throw new Error(`${label} inválido: ${JSON.stringify(value)} (esperado AAAA-MM-DD)`)
  }
  const parsed = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new Error(`${label} inexistente no calendário: ${value}`)
  }
  return value
}

/** Menor e maior data de uma lista de fixtures (`dates[]` ou `kickoff`). */
export function fixtureDateRange(fixtures) {
  if (!Array.isArray(fixtures) || fixtures.length === 0) {
    throw new Error('fixtureDateRange exige uma lista não vazia de fixtures')
  }
  const dates = []
  for (const fixture of fixtures) {
    if (Array.isArray(fixture?.dates)) {
      for (const date of fixture.dates) dates.push(isoDate(date, 'data de fixture'))
    } else if (typeof fixture?.kickoff === 'string') {
      dates.push(isoDate(fixture.kickoff.slice(0, 10), 'data de kickoff'))
    }
  }
  if (dates.length === 0) throw new Error('fixtureDateRange: nenhuma data encontrada nas fixtures')
  dates.sort()
  return { start: dates[0], end: dates[dates.length - 1] }
}

/** Menor e maior dia UTC de uma lista de resultados empacotados. */
export function resultDateRange(results) {
  if (!Array.isArray(results) || results.length === 0) {
    throw new Error('resultDateRange exige uma lista não vazia de resultados')
  }
  const dates = results.map((match) => isoDate(String(match?.kickoff ?? '').slice(0, 10), 'kickoff'))
  dates.sort()
  return { start: dates[0], end: dates[dates.length - 1] }
}

/**
 * Temporada ativa segundo `today` e as janelas conhecidas.
 *
 * - antes do início da primeira janela → primeira temporada, `pre-season`;
 * - dentro de uma janela → essa temporada, `in-season`;
 * - entre o fim de uma janela e o início da próxima → próxima temporada,
 *   `pre-season` (é a virada de ano, não uma temporada ainda aberta);
 * - depois do fim da última janela conhecida → última temporada, `complete`.
 */
export function resolveActiveSeason({ today, seasons }) {
  const day = isoDate(today, 'today')
  if (!Array.isArray(seasons) || seasons.length === 0) {
    throw new Error('resolveActiveSeason exige ao menos uma temporada')
  }
  const normalized = seasons
    .map((season) => {
      if (!Number.isInteger(season?.year)) throw new Error(`ano de temporada inválido: ${JSON.stringify(season?.year)}`)
      const start = isoDate(season.start, `início da temporada ${season.year}`)
      const end = isoDate(season.end, `fim da temporada ${season.year}`)
      if (start > end) throw new Error(`janela invertida na temporada ${season.year}: ${start} > ${end}`)
      return { year: season.year, start, end }
    })
    .sort((left, right) => left.year - right.year)
  for (let index = 1; index < normalized.length; index += 1) {
    const previous = normalized[index - 1]
    const current = normalized[index]
    if (previous.year === current.year) throw new Error(`temporada duplicada: ${current.year}`)
    if (previous.end >= current.start) {
      throw new Error(`janelas sobrepostas: ${previous.year} (${previous.start}..${previous.end}) e ${current.year} (${current.start}..${current.end})`)
    }
  }

  for (const season of normalized) {
    if (day < season.start) return { year: season.year, phase: 'pre-season', season }
    if (day <= season.end) return { year: season.year, phase: 'in-season', season }
  }
  const last = normalized[normalized.length - 1]
  return { year: last.year, phase: 'complete', season: last }
}
