import { describe, expect, it } from 'vitest'
import {
  cutoffLabel,
  cutoffSummaryLine,
  deriveFreshnessState,
  deriveSeasonState,
  formatBrazilDateTime,
  latestPlayedKickoff,
  sourceStripCopy,
} from './seasonFacts'

describe('deriveSeasonState', () => {
  it('declara a temporada encerrada com calendário completo e nenhum confronto pendente', () => {
    expect(deriveSeasonState({ playedCount: 380, scheduledCount: 380, remainingCount: 0 })).toBe('complete')
  })

  it('mantém a temporada em andamento enquanto houver confronto pendente', () => {
    expect(deriveSeasonState({ playedCount: 370, scheduledCount: 380, remainingCount: 10 })).toBe('in-progress')
  })

  it('é conservador diante de contagens parciais ou inconsistentes', () => {
    // Nada agendado, contagem que não fecha e "tudo disputado" com pendente.
    expect(deriveSeasonState({ playedCount: 0, scheduledCount: 0, remainingCount: 0 })).toBe('in-progress')
    expect(deriveSeasonState({ playedCount: 370, scheduledCount: 380, remainingCount: 5 })).toBe('in-progress')
    expect(deriveSeasonState({ playedCount: 380, scheduledCount: 380, remainingCount: 1 })).toBe('in-progress')
    expect(deriveSeasonState({ playedCount: 381, scheduledCount: 380, remainingCount: 0 })).toBe('in-progress')
  })
})

describe('latestPlayedKickoff', () => {
  it('considera apenas kickoffs com fuso explícito e escolhe o mais recente', () => {
    const kickoff = latestPlayedKickoff([
      { kickoff: '2026-08-15T22:00' }, // Football-Data: sem fuso, nunca vira data final
      { kickoff: '2026-08-15T20:30Z' },
      { kickoff: '2026-08-15T21:30+00:00' },
      { kickoff: '2026-08-14T20:00-03:00' },
    ])
    expect(kickoff).toBe('2026-08-15T21:30+00:00') // data-fixa: fixture sintética de kickoff
  })

  it('retorna null quando nenhum kickoff declara fuso', () => {
    const zoneless = [{ kickoff: '2026-08-15T21:30' }, { kickoff: '2026-08-14T20:00' }]
    expect(latestPlayedKickoff(zoneless)).toBeNull()
  })

  it('ignora datas inválidas em vez de quebrar a derivação', () => {
    const kickoffs = [{ kickoff: 'não-é-dataZ' }, { kickoff: '2026-08-15T21:30Z' }]
    expect(latestPlayedKickoff(kickoffs)).toBe('2026-08-15T21:30Z') // data-fixa: fixture sintética de kickoff
  })
})

describe('formatBrazilDateTime', () => {
  it('converte um instante UTC para o horário de Brasília de forma determinística', () => {
    expect(formatBrazilDateTime('2026-08-15T22:00Z')).toBe('15/08/2026 · 19:00 BRT') // data-fixa: fixture sintética de kickoff
  })
})

describe('deriveFreshnessState', () => {
  it('dá precedência à temporada encerrada, mesmo com corte antigo', () => {
    expect(deriveFreshnessState({ seasonState: 'complete', daysSinceCutoff: 30 })).toBe('complete')
  })

  it('marca atraso a partir de 2 dias sem o corte avançar', () => {
    expect(deriveFreshnessState({ seasonState: 'in-progress', daysSinceCutoff: 2 })).toBe('stale')
    expect(deriveFreshnessState({ seasonState: 'in-progress', daysSinceCutoff: 7 })).toBe('stale')
  })

  it('mantém a cadência corrente em 0 ou 1 dia', () => {
    expect(deriveFreshnessState({ seasonState: 'in-progress', daysSinceCutoff: 0 })).toBe('current')
    expect(deriveFreshnessState({ seasonState: 'in-progress', daysSinceCutoff: 1 })).toBe('current')
  })
})

describe('sourceStripCopy', () => {
  const base = {
    cutoffLabel,
    lastMatchLabel: '15/08/2026 · 19:00 BRT', // data-fixa: fixture sintética de kickoff
    playedCount: 380,
    scheduledCount: 380,
  }

  it('temporada encerrada: anuncia o fim, cita a data final e não promete atualização', () => {
    const copy = sourceStripCopy({ ...base, freshness: 'complete', daysSinceCutoff: 4 })

    expect(copy.badge).toBe('Temporada encerrada')
    expect(copy.headline).toContain('Temporada encerrada')
    expect(copy.headline).toContain('15/08/2026 · 19:00 BRT') // data-fixa: fixture sintética de kickoff
    expect(copy.headline).toContain('380 de 380 jogos disputados')
    expect(copy.cutoffLine).toBe(`Pacote gerado em ${cutoffLabel}`)
    expect(copy.cutoffLine).toContain('Pacote gerado em')
    expect(copy.cutoffLine).not.toMatch(/até/)
    expect(copy.nextValue).not.toMatch(/2 horas/)
    expect(JSON.stringify(copy)).not.toMatch(/2 horas/)
  })

  it('atualização atrasada: nomeia o atraso e não exibe "Próxima verificação"', () => {
    const copy = sourceStripCopy({ ...base, playedCount: 370, scheduledCount: 380, freshness: 'stale', daysSinceCutoff: 5 })

    expect(copy.badge).toBe('Atualização atrasada')
    expect(copy.headline).toMatch(/atualização automática está atrasada/)
    expect(copy.nextValue).toMatch(/atrasada/)
    expect(JSON.stringify(copy)).not.toMatch(/Próxima verificação/)
    expect(JSON.stringify(copy)).not.toMatch(/a cada 2 horas/)
  })

  it('temporada em andamento: mantém a cadência de duas horas', () => {
    const copy = sourceStripCopy({ ...base, playedCount: 370, scheduledCount: 380, freshness: 'current', daysSinceCutoff: 1 })

    expect(copy.badge).toBe('Snapshot automático')
    expect(copy.headline).toMatch(/atualização automática a cada 2 horas/)
    expect(copy.nextLabel).toBe('Próxima verificação')
    expect(copy.nextValue).toBe('a cada 2 horas')
  })

  it('descreve geração no estado completo e cobertura nos estados em andamento', () => {
    const complete = sourceStripCopy({ ...base, freshness: 'complete' })
    expect(complete.cutoffLine).toBe(`Pacote gerado em ${cutoffLabel}`)
    expect(complete.cutoffLine).not.toMatch(/até/)
    expect(complete.headline).toContain('dados finais de 15/08/2026 · 19:00 BRT') // data-fixa: fixture sintética de kickoff

    for (const freshness of ['current', 'stale'] as const) {
      const copy = sourceStripCopy({ ...base, freshness })
      expect(copy.cutoffLine).toBe(cutoffSummaryLine)
      expect(copy.cutoffLine).toBe(`Resultados e análises até ${cutoffLabel}`)
      expect(copy.cutoffLine).not.toMatch(/2 horas/)
    }
  })
})
