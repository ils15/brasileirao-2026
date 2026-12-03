import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  classifyMergeOutcome,
  computeRemaining,
  computeStandings,
  formatBrazilLocalIso,
  mergeResults,
  overduePending,
  parseEspnScoreboard,
  parseFootballDataCsv,
  parseCbfSchedule,
  parsePackagedResults,
  planCollectionRun,
  planSecondarySources,
  renderCurrentSeasonResults,
  renderProjectionData,
  shouldRefreshSecondary,
  summarizeEspnFootballDataCoverage,
  validateIntegrity,
} from './dataPipeline.mjs'
import { secondaryRefreshDue } from './freshness.mjs'

const schedule = [
  { ref: '001', round: 1, home: 'a', away: 'b' },
  { ref: '002', round: 1, home: 'c', away: 'd' },
  { ref: '003', round: 2, home: 'b', away: 'c' },
  { ref: '004', round: 2, home: 'd', away: 'a' },
]

describe('formatBrazilLocalIso', () => {
  it('converts a UTC cutoff to the matching Brasília wall time and offset', () => {
    expect(formatBrazilLocalIso('2026-11-07T00:58:14Z')).toBe('2026-11-06T21:58:14-03:00') // data-fixa: fixture sintética
  })
})

describe('hashes das fontes do pacote atual', () => {
  it('confere os hashes publicados contra os snapshots locais retidos', () => {
    const currentSource = readFileSync('src/currentSeasonResults.ts', 'utf8')
    const sha256 = (content) => createHash('sha256').update(content).digest('hex')
    const sourceBlock = (name) => currentSource.match(new RegExp(`${name}: \\{([\\s\\S]*?)\\n  \\}`))?.[1]
    const value = (block, key) => block.match(new RegExp(`${key}: '([^']+)'`))?.[1]
    const footballData = sourceBlock('footballData')
    const espn = sourceBlock('espn')
    const cbf = sourceBlock('cbfStandings')

    expect(sha256(readFileSync(value(footballData, 'file')))).toBe(value(footballData, 'sha256'))
    expect(sha256(readFileSync(value(cbf, 'file')))).toBe(value(cbf, 'sha256'))

    const espnContent = value(espn, 'file').split(' | ').map((file) => readFileSync(file, 'utf8')).join('|')
    expect(sha256(espnContent)).toBe(value(espn, 'sha256'))
  })
})

describe('parseFootballDataCsv', () => {
  const csv = [
    '\uFEFFCountry,League,Season,Date,Time,Home,Away,HG,AG,Res',
    'Brazil,Serie A,2026,05/11/2026,22:30,Flamengo RJ,Palmeiras,2,1,H',
    'Brazil,Serie A,2026,06/11/2026,19:00,Sao Paulo,Gremio,,,',
    'Brazil,Serie A,2026,07/11/2026,21:00,Coritiba,Vitoria,0,0,D',
    'Brazil,Serie A,2025,10/12/2025,18:00,Flamengo RJ,Cruzeiro,3,0,H',
  ].join('\n')

  it('converte nomes CSV em slugs, mont kickoff sem fuso e referencia csv-line 1-based com header', () => {
    const matches = parseFootballDataCsv(csv, { seasonYear: 2026, cutoffDate: '2026-11-07' })
    expect(matches).toEqual([
      { home: 'flamengo', away: 'palmeiras', homeGoals: 2, awayGoals: 1, kickoff: '2026-11-05T22:30', source: 'football-data', sourceRef: 'csv-line-2' },
    ])
  })

  it('exclui o dia-limite inteiro (fuso desconhecido) e linhas sem placar', () => {
    // cutoff 05/11: o jogo de 05/11 fica fora; 06/11 não tem placar no CSV
    const matches = parseFootballDataCsv(csv, { seasonYear: 2026, cutoffDate: '2026-11-05' })
    expect(matches).toHaveLength(0)
  })

  it('falha com nome de clube fora do mapa em vez de empacotar silenciosamente', () => {
    const broken = [
      'Country,League,Season,Date,Time,Home,Away,HG,AG,Res',
      'Brazil,Serie A,2026,05/11/2026,22:30,Nome Desconhecido,Palmeiras,1,0,H',
    ].join('\n')
    expect(() => parseFootballDataCsv(broken, { seasonYear: 2026, cutoffDate: '2026-11-07' })).toThrow(/sem slug conhecido/)
  })
})

describe('metadados de atribuição ESPN contra Football-Data', () => {
  it('gera denominador empacotado e ausências por placar sem inflar duplicatas/sobreposições', () => {
    const csv = [
      'Country,League,Season,Date,Time,Home,Away,HG,AG,Res',
      'Brazil,Serie A,2026,01/11/2026,18:00,Flamengo RJ,Palmeiras,1,0,H',
      'Brazil,Serie A,2026,01/11/2026,18:00,Flamengo RJ,Palmeiras,1,0,H',
      'Brazil,Serie A,2026,02/11/2026,18:00,Sao Paulo,Gremio,2,2,D',
      'Brazil,Serie A,2026,03/11/2026,18:00,Bahia,Cruzeiro,0,0,D',
    ].join('\n')
    const footballDataResults = parseFootballDataCsv(csv, { seasonYear: 2026, cutoffDate: '2026-11-04' })
    const packedResults = [
      { home: 'flamengo', away: 'palmeiras', homeGoals: 1, awayGoals: 0, source: 'espn' },
      { home: 'flamengo', away: 'palmeiras', homeGoals: 1, awayGoals: 0, source: 'espn' },
      // Mesmo par, placar diferente: sobreposição de jogo não é correspondência do placar.
      { home: 'sao-paulo', away: 'gremio', homeGoals: 3, awayGoals: 2, source: 'espn' },
      { home: 'bahia', away: 'cruzeiro', homeGoals: 0, awayGoals: 0, source: 'espn' },
      { home: 'gremio', away: 'sao-paulo', homeGoals: 0, awayGoals: 0, source: 'football-data' },
    ]

    const coverage = summarizeEspnFootballDataCoverage(packedResults, footballDataResults)
    const generated = renderCurrentSeasonResults({
      results: packedResults,
      metadata: { generatedAt: 'test', rows2026: 0, sha256: 'test', espnFiles: '', espnSha256: 'test', ...coverage },
    })

    expect(coverage).toEqual({ espnCount: 4, espnMissingFromFootballDataCount: 1 })
    expect(generated).toContain('completedMatches: 4')
    expect(generated).toContain('withoutFootballDataScore: 1')
  })
})

describe('parseEspnScoreboard', () => {
  const scoreboard = {
    events: [
      {
        id: '401899001',
        date: '2026-11-12T22:30Z',
        status: { type: { state: 'post' } },
        competitions: [{ competitors: [
          { homeAway: 'home', team: { displayName: 'Flamengo RJ' }, score: '1' },
          { homeAway: 'away', team: { displayName: 'Coritiba' }, score: '1' },
        ] }],
      },
      {
        id: '401899002',
        date: '2026-11-12T23:59Z',
        status: { type: { state: 'in' } },
        competitions: [{ competitors: [
          { homeAway: 'home', team: { displayName: 'Bahia' }, score: '0' },
          { homeAway: 'away', team: { displayName: 'Cruzeiro' }, score: '2' },
        ] }],
      },
      {
        id: '401899003',
        date: '2026-11-13T00:30Z',
        status: { type: { state: 'post' } },
        competitions: [{ competitors: [
          { homeAway: 'home', team: { displayName: 'Gremio' }, score: '3' },
          { homeAway: 'away', team: { displayName: 'Vasco' }, score: '0' },
        ] }],
      },
    ],
  }

  it('mantém apenas concluídos com kickoff ≤ corte UTC', () => {
    const matches = parseEspnScoreboard(JSON.stringify(scoreboard), { cutoffUtc: '2026-11-13T06:00:00Z' })
    expect(matches).toEqual([
      { home: 'flamengo', away: 'coritiba', homeGoals: 1, awayGoals: 1, kickoff: '2026-11-12T22:30Z', source: 'espn', sourceRef: '401899001' },
      { home: 'gremio', away: 'vasco', homeGoals: 3, awayGoals: 0, kickoff: '2026-11-13T00:30Z', source: 'espn', sourceRef: '401899003' },
    ])
  })
})

describe('mergeResults', () => {
  const existing = [{ home: 'a', away: 'b', homeGoals: 1, awayGoals: 0, kickoff: '2026-11-01T20:00', source: 'espn', sourceRef: 'x1' }]
  const incoming = [
    { home: 'c', away: 'd', homeGoals: 2, awayGoals: 2, kickoff: '2026-11-02T19:00', source: 'espn', sourceRef: 'x2' },
    { home: 'a', away: 'b', homeGoals: 9, awayGoals: 9, kickoff: '2026-11-02T20:00', source: 'espn', sourceRef: 'x3' },
    { home: 'a', away: 'zz', homeGoals: 1, awayGoals: 0, kickoff: '2026-11-02T21:00', source: 'espn', sourceRef: 'x4' },
  ]

  it('aceita pares novos do calendário, ignora existentes e rejeita fora do calendário', () => {
    const { merged, added, rejected } = mergeResults({ schedule, existing, incoming })
    expect(added).toHaveLength(1)
    expect(added[0]).toEqual(incoming[0])
    expect(merged).toHaveLength(2)
    expect(rejected).toEqual([{ match: incoming[2], reason: 'par fora do calendário CBF 2026' }])
  })
})

describe('computeStandings e computeRemaining', () => {
  const results = [
    { home: 'a', away: 'b', homeGoals: 2, awayGoals: 0 },
    { home: 'c', away: 'd', homeGoals: 1, awayGoals: 1 },
    { home: 'b', away: 'c', homeGoals: 3, awayGoals: 1 },
  ]

  it('ordena por pontos, vitórias, saldo e gols pró', () => {
    const standings = computeStandings(results, schedule)
    expect(standings.map((row) => row.id)).toEqual(['a', 'b', 'd', 'c'])
    expect(standings[0]).toMatchObject({ id: 'a', played: 1, wins: 1, goalsFor: 2, goalsAgainst: 0, points: 3, position: 1 })
    expect(standings[1]).toMatchObject({ id: 'b', played: 2, points: 3, goalsFor: 3, goalsAgainst: 3 })
    expect(standings[2]).toMatchObject({ id: 'd', played: 1, points: 1, goalDifference: 0 })
    expect(standings[3]).toMatchObject({ id: 'c', played: 2, points: 1, goalDifference: -2 })
  })

  it('pendente de rodada já encerrada é marcado como adiado', () => {
    // Rodada 2 completa (003 e 004 disputados); a rodada 1 ficou com o furo do 002
    const resultsWithHole = [
      { home: 'a', away: 'b', homeGoals: 2, awayGoals: 0 },
      { home: 'b', away: 'c', homeGoals: 3, awayGoals: 1 },
      { home: 'd', away: 'a', homeGoals: 1, awayGoals: 1 },
    ]
    const remaining = computeRemaining(resultsWithHole, schedule)
    expect(remaining).toEqual([{ round: '1 adiado', home: 'c', away: 'd', cbfRef: '002' }])
  })
})

describe('validateIntegrity', () => {
  const results = [{ home: 'a', away: 'b', homeGoals: 1, awayGoals: 0 }]

  it('exige disjunção e soma 380', () => {
    const remaining = [{ round: '1', home: 'c', away: 'd', cbfRef: '002' }, { round: '2', home: 'b', away: 'c', cbfRef: '003' }, { round: '2', home: 'd', away: 'a', cbfRef: '004' }]
    expect(validateIntegrity({ schedule, results, remaining })).toBe(true)

    const broken = [...results, { home: 'a', away: 'b', homeGoals: 0, awayGoals: 0 }]
    expect(() => validateIntegrity({ schedule, results: broken, remaining })).toThrow(/duplicado/)
  })
})

describe('planCollectionRun', () => {
  it('re-coleta no mesmo dia do corte preservando o orçamento das fontes secundárias', () => {
    expect(planCollectionRun({ today: '2026-11-15', lastCutoffDate: '2026-11-15' }))
      .toEqual({ collect: true, refreshSecondary: false })
  })

  it('faz a coleta completa quando existe dia novo desde o corte', () => {
    expect(planCollectionRun({ today: '2026-11-16', lastCutoffDate: '2026-11-15' }))
      .toEqual({ collect: true, refreshSecondary: true })
  })

  it('não coleta quando o corte empacotado é posterior ao dia corrente', () => {
    expect(planCollectionRun({ today: '2026-11-14', lastCutoffDate: '2026-11-15' }))
      .toEqual({ collect: false, refreshSecondary: false })
  })

  it('recusa dia fora do formato ISO', () => {
    expect(() => planCollectionRun({ today: '15/11/2026', lastCutoffDate: '2026-11-15' }))
      .toThrow(/Dia inválido/)
  })
})

describe('shouldRefreshSecondary', () => {
  it('dispara com resultado novo no mesmo dia UTC do corte', () => {
    expect(shouldRefreshSecondary({ today: '2026-11-15', lastCutoffDate: '2026-11-15', addedCount: 1 })).toBe(true)
  })

  it('não dispara no mesmo dia sem resultado novo (orçamento preservado)', () => {
    expect(shouldRefreshSecondary({ today: '2026-11-15', lastCutoffDate: '2026-11-15', addedCount: 0 })).toBe(false)
  })

  it('dia novo dispara mesmo sem resultado novo', () => {
    expect(shouldRefreshSecondary({ today: '2026-11-16', lastCutoffDate: '2026-11-15', addedCount: 0 })).toBe(true)
  })

  it('recusa dia fora do formato ISO ou contagem inválida', () => {
    expect(() => shouldRefreshSecondary({ today: '15/11/2026', lastCutoffDate: '2026-11-15', addedCount: 0 }))
      .toThrow(/Dia inválido/)
    expect(() => shouldRefreshSecondary({ today: '2026-11-15', lastCutoffDate: '2026-11-15', addedCount: -1 }))
      .toThrow(/addedCount inválido/)
  })
})

describe('planSecondarySources', () => {
  it('mesmo dia + resultado novo: xG/cartões e artilharia rodam, sem skip', () => {
    expect(planSecondarySources({ today: '2026-11-15', lastCutoffDate: '2026-11-15', addedCount: 2, networkAvailable: true }))
      .toEqual({ refreshAdvanced: true, refreshScorers: true, notices: [] })
  })

  it('mesmo dia sem resultado novo: só a artilharia roda e o skip é anunciado', () => {
    expect(planSecondarySources({ today: '2026-11-15', lastCutoffDate: '2026-11-15', addedCount: 0, networkAvailable: true }))
      .toEqual({
        refreshAdvanced: false,
        refreshScorers: true,
        notices: ['::notice::SECONDARY_SKIPPED reason=budget source=advanced'],
      })
  })

  it('dia novo: xG/cartões rodam mesmo sem resultado novo', () => {
    expect(planSecondarySources({ today: '2026-11-16', lastCutoffDate: '2026-11-15', addedCount: 0, networkAvailable: true }))
      .toEqual({ refreshAdvanced: true, refreshScorers: true, notices: [] })
  })

  it('sem rede: as duas fontes são puladas com marcador reason=network', () => {
    expect(planSecondarySources({ today: '2026-11-16', lastCutoffDate: '2026-11-15', addedCount: 3, networkAvailable: false }))
      .toEqual({
        refreshAdvanced: false,
        refreshScorers: false,
        notices: [
          '::notice::SECONDARY_SKIPPED reason=network source=advanced',
          '::notice::SECONDARY_SKIPPED reason=network source=scorers',
        ],
      })
  })

  it('recusa networkAvailable fora de booleano', () => {
    expect(() => planSecondarySources({ today: '2026-11-15', lastCutoffDate: '2026-11-15', addedCount: 0, networkAvailable: 'sim' }))
      .toThrow(/networkAvailable inválido/)
  })

  it('captura vencida com jogo posterior força o xG/cartões sem resultado novo', () => {
    expect(planSecondarySources({
      today: '2026-11-15',
      lastCutoffDate: '2026-11-15',
      addedCount: 0,
      networkAvailable: true,
      refreshAdvancedDue: true,
    })).toEqual({ refreshAdvanced: true, refreshScorers: true, notices: [] })
  })

  it('sem rede o refresh forçado continua pulado (nada de rede em dry-run/offline)', () => {
    expect(planSecondarySources({
      today: '2026-11-15',
      lastCutoffDate: '2026-11-15',
      addedCount: 0,
      networkAvailable: false,
      refreshAdvancedDue: true,
    }).refreshAdvanced).toBe(false)
  })

  it('recusa refreshAdvancedDue fora de booleano', () => {
    expect(() => planSecondarySources({
      today: '2026-11-15',
      lastCutoffDate: '2026-11-15',
      addedCount: 0,
      networkAvailable: true,
      refreshAdvancedDue: 'sim',
    })).toThrow(/refreshAdvancedDue inválido/)
  })
})

/**
 * Decisão do early-return do updater: sem resultado novo, a única remediação
 * possível é atualizar a fonte secundária — mas só quando o alarme teria razão
 * (captura vencida + jogo que a captura não podia ter visto). A conta é feita
 * com as mesmas peças que `update-data.mjs` usa.
 */
describe('early-return com captura secundária vencida', () => {
  const CAPTURE = '2026-11-07T15:25:20.960Z'
  const NOW = '2026-11-20T18:00:00Z'
  const NOW_FRESH = '2026-11-09T00:00:00Z'
  const packaged = (kickoff, source = 'football-data') => ({ kickoff, source })
  const ON_CAPTURE_DAY = packaged('2026-11-06T20:00')
  const AFTER_CAPTURE = packaged('2026-11-09T20:00')
  const ESPN_AFTER_CAPTURE = packaged('2026-11-19T21:30:00Z', 'espn')
  const ESPN_BEFORE_CAPTURE = packaged('2026-11-02T21:30:00Z', 'espn')

  const earlyExit = ({ fetchedAt = CAPTURE, now = NOW, packagedResults, networkAvailable = true }) => {
    const due = networkAvailable && secondaryRefreshDue({ fetchedAt, now, packagedResults })
    return !due
  }

  it('captura fresca + sem jogo novo: sai cedo como hoje', () => {
    expect(earlyExit({ now: NOW_FRESH, packagedResults: [AFTER_CAPTURE] })).toBe(true)
  })

  it('captura vencida + jogo posterior à captura: NÃO sai cedo (executa 4b)', () => {
    expect(earlyExit({ packagedResults: [AFTER_CAPTURE] })).toBe(false)
    expect(earlyExit({ packagedResults: [ESPN_AFTER_CAPTURE] })).toBe(false)
  })

  it('captura vencida + nenhum jogo posterior: sai cedo (não há o que atualizar)', () => {
    expect(earlyExit({ packagedResults: [] })).toBe(true)
    expect(earlyExit({ packagedResults: [ON_CAPTURE_DAY, ESPN_BEFORE_CAPTURE] })).toBe(true)
  })

  it('sem rede a saída cedo é preservada mesmo com captura vencida', () => {
    expect(earlyExit({ packagedResults: [AFTER_CAPTURE], networkAvailable: false })).toBe(true)
  })
})

describe('parsePackagedResults', () => {
  it('lê os resultados disputados do módulo empacotado', () => {
    const source = [
      'export const currentSeasonResults = [',
      '  { home: "flamengo", away: "palmeiras", homeGoals: 2, awayGoals: 1, kickoff: "2026-03-01", source: "espn", sourceRef: "1" },',
      '] as const',
    ].join('\n')
    expect(parsePackagedResults(source)).toEqual([
      { home: 'flamengo', away: 'palmeiras', homeGoals: 2, awayGoals: 1, kickoff: '2026-03-01', source: 'espn', sourceRef: '1' },
    ])
  })

  it('falha alto em linha de resultado não parseável', () => {
    expect(() => parsePackagedResults('  { home: "flamengo" }')).toThrow(/não parseável/)
  })
})

describe('re-coleta no mesmo dia do corte', () => {
  it('incorpora jogo que termina depois do corte via ESPN, sem fonte secundária', () => {
    const lastCutoffDate = '2026-11-15'
    const cutoffUtc = `${lastCutoffDate}T02:39:43Z`
    const plan = planCollectionRun({ today: lastCutoffDate, lastCutoffDate })

    // Só as primárias rodam: o kickoff novo entra pelo scoreboard do dia.
    expect(plan).toEqual({ collect: true, refreshSecondary: false })
    const scoreboard = {
      events: [{
        id: '401999999',
        date: `${lastCutoffDate}T22:30Z`,
        status: { type: { state: 'post' } },
        competitions: [{ competitors: [
          { homeAway: 'home', team: { displayName: 'Bahia' }, score: '2' },
          { homeAway: 'away', team: { displayName: 'Coritiba' }, score: '1' },
        ] }],
      }],
    }
    const espnMatches = parseEspnScoreboard(JSON.stringify(scoreboard), { cutoffUtc: `${lastCutoffDate}T23:59:59Z` })

    // Football-Data mantém o corte conservador do dia inteiro: no mesmo dia não entrega nada.
    const csv = [
      'Country,League,Season,Date,Time,Home,Away,HG,AG,Res',
      'Brazil,Serie A,2026,15/11/2026,19:30,Bahia,Coritiba,2,1,H',
    ].join('\n')
    expect(parseFootballDataCsv(csv, { seasonYear: 2026, cutoffDate: lastCutoffDate })).toHaveLength(0)

    const existing = [{ home: 'a', away: 'b', homeGoals: 1, awayGoals: 0, kickoff: '2026-11-14T20:00Z', source: 'espn', sourceRef: 'apr-1' }]
    const withPair = [...schedule, { ref: '005', round: 3, home: 'bahia', away: 'coritiba' }]
    const { added } = mergeResults({ schedule: withPair, existing, incoming: espnMatches })

    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({ home: 'bahia', away: 'coritiba', homeGoals: 2, awayGoals: 1, source: 'espn' })
    expect(Date.parse(added[0].kickoff)).toBeGreaterThan(Date.parse(cutoffUtc))
  })
})

describe('parseCbfSchedule', () => {
  it('extrai 380 tuplas do fonte TS real', () => {
    const source = readFileSync('src/cbfOfficialSchedule.ts', 'utf8')
    const parsed = parseCbfSchedule(source)
    expect(parsed).toHaveLength(380)
    expect(parsed[0]).toEqual({ ref: '001', round: 1, home: 'fluminense', away: 'gremio' })
  })
})

describe('overduePending', () => {
  it('marca furo de rodada anterior quando a rodada seguinte já tem resultado', () => {
    const results = [{ home: 'a', away: 'b' }, { home: 'b', away: 'c' }]
    const remaining = computeRemaining(results, schedule)
    expect(overduePending({ schedule, results, remaining }))
      .toEqual([{ round: '1', home: 'c', away: 'd', cbfRef: '002' }])
  })

  it('não marca furo da rodada corrente (jogo pode ainda acontecer)', () => {
    const results = [{ home: 'a', away: 'b' }, { home: 'c', away: 'd' }, { home: 'b', away: 'c' }]
    const remaining = computeRemaining(results, schedule)
    expect(overduePending({ schedule, results, remaining })).toEqual([])
  })
})

describe('classifyMergeOutcome', () => {
  const rejectedPair = { match: { home: 'x', away: 'y' }, reason: 'par fora do calendário CBF 2026' }

  it('publica quando há resultado novo conciliado e nenhum rejeitado', () => {
    expect(classifyMergeOutcome({ incoming: [{}], added: [{}], rejected: [] })).toBe('published')
  })

  it('sinaliza ausência total de entrada quando a coleta não trouxe candidato', () => {
    expect(classifyMergeOutcome({ incoming: [], added: [], rejected: [] })).toBe('no-input')
  })

  it('sinaliza duplicados quando toda a entrada já está empacotada', () => {
    expect(classifyMergeOutcome({ incoming: [{}, {}], added: [], rejected: [] })).toBe('duplicates-only')
  })

  it('trata qualquer rejeição como falha, mesmo com resultados publicáveis no mesmo lote', () => {
    expect(classifyMergeOutcome({ incoming: [{}, {}], added: [{}], rejected: [rejectedPair] })).toBe('rejected')
  })

  it('recusa contrato incompleto em vez de adivinhar a classificação', () => {
    expect(() => classifyMergeOutcome({ incoming: [], added: [] })).toThrow(/rejected/)
  })
})

describe('pacote final da temporada (380 disputados + 0 pendentes)', () => {
  // Todos os pares ordenados de 20 clubes = 380 jogos, sem repetição.
  const teams = Array.from({ length: 20 }, (_, index) => `clube-${index}`)
  const fullSchedule = teams.flatMap((home) =>
    teams
      .filter((away) => away !== home)
      .map((away) => ({ ref: `${home}:${away}`, round: 38, home, away })),
  )
  const fullResults = fullSchedule.map(({ home, away }) => ({
    home,
    away,
    homeGoals: 1,
    awayGoals: 0,
    kickoff: '2026-12-02T00:30:00Z',
    source: 'espn',
    sourceRef: `${home}:${away}`,
  }))

  it('validateIntegrity aceita calendário completo com 380 resultados e nenhum pendente', () => {
    expect(fullSchedule).toHaveLength(380)
    expect(validateIntegrity({ schedule: fullSchedule, results: fullResults, remaining: [] })).toBe(true)
  })

  it('classifyMergeOutcome trata 380 duplicados como pacote final sem publicação', () => {
    const { merged, added, rejected } = mergeResults({
      schedule: fullSchedule,
      existing: fullResults,
      incoming: fullResults,
    })
    expect(merged).toHaveLength(380)
    expect(added).toHaveLength(0)
    expect(classifyMergeOutcome({ incoming: fullResults, added, rejected })).toBe('duplicates-only')
  })

  it('renderProjectionData com remaining: [] gera array vazio estável', () => {
    const rendered = renderProjectionData({ standings: [], remaining: [], displayNameFor: {} })
    expect(rendered).toContain('export const remainingFixtures: RemainingFixture[] = []')
  })
})
