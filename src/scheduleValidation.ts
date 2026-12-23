export type ScheduleFixture = {
  ref: string
  round: number
  home: string
  away: string
  dates: string[]
}

const isoDate = /^\d{4}-\d{2}-\d{2}$/

export function validateScheduleRows(rows: readonly ScheduleFixture[], clubs: Record<string, unknown>): void {
  if (rows.length !== 380) throw new Error('schedule: 380 fixtures expected')
  const valid = new Set(Object.keys(clubs))
  if (valid.size !== 20) throw new Error('schedule: 20 clubs expected')
  const pairs = new Map<string, { round: number, home: string, away: string }>(), clubsByRound = new Map<number, Set<string>>(), datesByRound = new Map<number, string[]>()
  rows.forEach((f, i) => {
    if (f.ref !== String(i + 1).padStart(3, '0')) throw new Error(`schedule: ref ${f.ref} out of order`)
    if (f.round !== Math.floor(i / 10) + 1) throw new Error(`schedule: round mismatch ${f.ref}`)
    if (!valid.has(f.home) || !valid.has(f.away) || f.home === f.away) throw new Error(`schedule: invalid clubs ${f.ref}`)
    const key = `${f.home}>${f.away}`
    if (pairs.has(key)) throw new Error(`schedule: duplicate pair ${key}`)
    pairs.set(key, { round: f.round, home: f.home, away: f.away })
    const rc = clubsByRound.get(f.round) ?? new Set<string>()
    rc.add(f.home).add(f.away)
    clubsByRound.set(f.round, rc)
    if (!f.dates.length) throw new Error(`schedule: missing dates ${f.ref}`)
    f.dates.forEach((d, j) => {
      const t = Date.parse(`${d}T00:00:00Z`)
      if (!isoDate.test(d) || d.slice(0, 4) !== '2027' || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== d) throw new Error(`schedule: invalid date ${d}`)
      if (j > 0 && d <= f.dates[j - 1]!) throw new Error(`schedule: dates not increasing ${f.ref}`)
    })
    const prev = datesByRound.get(f.round)
    if (prev === undefined) datesByRound.set(f.round, f.dates)
    else if (prev.join(',') !== f.dates.join(',')) throw new Error(`schedule: round dates differ ${f.round}`)
  })
  for (let r = 1; r <= 38; r++) {
    const dates = datesByRound.get(r), next = datesByRound.get(r + 1)
    if ((clubsByRound.get(r)?.size ?? 0) !== 20) throw new Error(`schedule: round ${r} clubs != 20`)
    if (r < 38 && (!dates || !next || dates[dates.length - 1]! >= next[0]!)) throw new Error(`schedule: round dates not increasing ${r}`)
  }
  for (const [key, { round, home, away }] of pairs) if (round <= 19) {
    const rev = pairs.get(`${away}>${home}`)
    if (!rev || rev.round !== round + 19) throw new Error(`schedule: missing return ${key}`)
  }
}
