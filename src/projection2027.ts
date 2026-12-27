import { clubs2027 as clubNames2027, fixtures2027 } from './seasons'
import {
  runMonteCarloProjection,
  runTemporalBacktest,
  type SimulationClub,
  type ProjectionSeasonPackage,
  type ProjectionRunOptions,
} from './projection'
import type { RawProjectionResult } from './projectionDerived'
import type { RemainingFixture } from './projectionData'
import {
  runFeatureBacktest,
  runXgBlendAblation,
  productionTrainingMatches,
  productionXgMatches,
  historicalModelMatches,
} from './modelBacktest'
import {
  blendExpectedGoals,
  expectedGoalsForVariant,
  expectedGoalsFromXg,
  historicalGoalAverages,
  type ExpectedGoals,
} from './matchModel'
import {
  SIMULATION_COUNT,
  SIMULATION_SEED,
  XG_BLEND_WEIGHT,
  LEGACY_LIBERTADORES_SCENARIO,
  type LibertadoresScenario,
} from './projectionConfig'
import {
  PROJECTION_2027_TRAINING_REFERENCE_YEAR,
  projection2027ClubMeta,
} from './projection2027Meta'
import { deriveProjection2027Result, type Projection2027Result } from './projection2027Derived'

/**
 * Projeção pré-temporada da Série A 2027.
 *
 * Reutiliza o MESMO motor Monte Carlo da projeção 2026
 * (`runMonteCarloProjection`, 500.000 simulações, semente fixa
 * `SIMULATION_SEED`, histograma de posições e derivação das 16 combinações de
 * vagas G-5…G-9). A diferença é só o pacote de entrada:
 *
 * - 20 clubes zerados (0 pontos, 0 jogos) e as 380 fixtures de
 *   `data/serie-a-2027.json` (tabela básica CBF), sem nenhum resultado 2027 e
 *   sem H2H inicial;
 * - λ de cada confronto congelado no modelo vigente ao fim de 2026: treino
 *   2012–2025 + 2026 final (`productionTrainingMatches`), ano de referência
 *   2026 (última temporada encerrada), encolhimento k escolhido por
 *   walk-forward (`productionShrinkageMatches`); blend xG de peso
 *   `XG_BLEND_WEIGHT` **onde os dois clubes têm cobertura** de xG em 2026;
 * - promovidos (sem 2026 na Série A) usam o prior histórico decaído quando
 *   existe (Fortaleza, Juventude) ou a média da liga quando não há histórico
 *   modelável (Novorizontino, Vila Nova).
 */

export { PROJECTION_2027_SEASON, PROJECTION_2027_TRAINING_REFERENCE_YEAR } from './projection2027Meta'

/** Clubes 2027 com estado inicial zerado (pré-temporada). */
export function buildSeason2027Clubs(clubs: Record<string, string> = clubNames2027): SimulationClub[] {
  return Object.entries(clubs).map(([id, club]) => ({
    id,
    club,
    position: 0,
    points: 0,
    played: 0,
    wins: 0,
    goalsFor: 0,
    goalsAgainst: 0,
  }))
}

/** As 380 fixtures da tabela básica 2027 no formato do motor (rodada, casa, fora, ref). */
export function buildSeason2027Fixtures(
  fixtures: readonly { ref: string; round: number; home: string; away: string }[] = fixtures2027,
): RemainingFixture[] {
  return fixtures.map((fixture) => ({
    round: String(fixture.round),
    home: fixture.home,
    away: fixture.away,
    cbfRef: fixture.ref,
  }))
}

const season2027Clubs = buildSeason2027Clubs()
const season2027Fixtures = buildSeason2027Fixtures()

function validateSeason2027Package(
  clubs: readonly SimulationClub[],
  fixtures: readonly RemainingFixture[],
): void {
  const clubIds = new Set(clubs.map(({ id }) => id))
  if (clubIds.size !== clubs.length) throw new Error('Pacote 2027 tem clubes duplicados.')
  const expectedFixtures = clubs.length * (clubs.length - 1)
  if (fixtures.length !== expectedFixtures) {
    throw new Error(`Pacote 2027 tem ${fixtures.length} jogos; esperado ${expectedFixtures} (ida e volta entre ${clubs.length} clubes).`)
  }
  const seen = new Set<string>()
  for (const fixture of fixtures) {
    if (!clubIds.has(fixture.home) || !clubIds.has(fixture.away)) {
      throw new Error(`Fixture 2027 com clube desconhecido: ${fixture.home}–${fixture.away}`)
    }
    if (fixture.home === fixture.away) throw new Error(`Fixture 2027 com clube contra si mesmo: ${fixture.home}`)
    const key = `${fixture.home}>${fixture.away}`
    if (seen.has(key)) throw new Error(`Par casa–fora duplicado no pacote 2027: ${key}`)
    seen.add(key)
  }
}

validateSeason2027Package(season2027Clubs, season2027Fixtures)

export const clubs2027Projection: readonly SimulationClub[] = season2027Clubs
export const fixtures2027Projection: readonly RemainingFixture[] = season2027Fixtures

/** Clubes com pelo menos uma partida 2026 com xG no dataset de produção. */
function xgCoveredClubs(): Set<string> {
  const covered = new Set<string>()
  for (const match of productionXgMatches) {
    covered.add(match.home)
    covered.add(match.away)
  }
  return covered
}

let cachedExpectedGoals: readonly ExpectedGoals[] | null = null

/**
 * λ casa/fora dos 380 confrontos 2027, na ordem de `fixtures2027Projection`:
 * modelo de gols congelado em 2026 (ref. 2026, k walk-forward) + blend xG
 * (peso `XG_BLEND_WEIGHT`) somente quando os dois clubes têm cobertura de xG.
 * Promovidos sem cobertura seguem só no modelo de gols (prior histórico ou
 * média da liga, conforme `projection2027ClubMeta`).
 */
export function season2027ExpectedGoals(
  fixtures: readonly RemainingFixture[] = season2027Fixtures,
): ExpectedGoals[] {
  if (fixtures === season2027Fixtures && cachedExpectedGoals !== null) return [...cachedExpectedGoals]
  const backtest = runFeatureBacktest()
  const variant = backtest.productionUsesH2H ? 'combined' : 'home-away'
  const shrinkageMatches = backtest.productionShrinkageMatches
  const ablation = runXgBlendAblation()
  const coveredClubs = xgCoveredClubs()
  const useXg = XG_BLEND_WEIGHT > 0 && ablation.eligible

  const expected = fixtures.map((fixture): ExpectedGoals => {
    const goals = expectedGoalsForVariant(
      fixture.home,
      fixture.away,
      productionTrainingMatches,
      PROJECTION_2027_TRAINING_REFERENCE_YEAR,
      variant,
      shrinkageMatches,
    )
    if (!useXg || !coveredClubs.has(fixture.home) || !coveredClubs.has(fixture.away)) return goals
    const xg = expectedGoalsFromXg(fixture.home, fixture.away, productionXgMatches, shrinkageMatches)
    return blendExpectedGoals(goals, xg, XG_BLEND_WEIGHT)
  })
  if (fixtures === season2027Fixtures) cachedExpectedGoals = expected
  return [...expected]
}

/** Metadados 2027 (promovidos/prior) na ordem do pacote. */
export function season2027ClubMeta() {
  return projection2027ClubMeta()
}

export interface Projection2027RunOptions extends Pick<ProjectionRunOptions, 'simulations' | 'seed' | 'backtestSimulations'> {
  scenario?: LibertadoresScenario
}

export function runProjection2027Raw(options: Projection2027RunOptions = {}): RawProjectionResult {
  const simulations = options.simulations ?? SIMULATION_COUNT
  const seed = options.seed ?? SIMULATION_SEED
  if (!Number.isInteger(simulations) || simulations < 1) throw new Error('O número de simulações deve ser um inteiro positivo.')
  const seedValue = seed
  if (!Number.isInteger(seedValue)) throw new Error('A semente da projeção deve ser um inteiro.')

  const featureBacktest = runFeatureBacktest()
  const packageInput: ProjectionSeasonPackage = {
    clubs: season2027Clubs,
    fixtures: season2027Fixtures,
    expectedGoals: season2027ExpectedGoals(),
    // Pré-temporada: nenhum confronto 2027 disputado, então o critério de
    // desempate por confronto direto começa zerado.
    initialHeadToHead: new Map(),
    leagueAverageGoals: historicalGoalAverages(historicalModelMatches()),
    trainingGoalAverages: historicalGoalAverages(productionTrainingMatches),
    // O backtest mede o MESMO modelo (2012–2025 + 2026), não a temporada 2027:
    // é a validação walk-forward vigente exibida junto ao método.
    backtest: runTemporalBacktest({ tableSimulations: options.backtestSimulations }),
    featureBacktest,
  }
  return runMonteCarloProjection(simulations, seedValue, packageInput)
}

export function runProjection2027(options: Projection2027RunOptions = {}): Projection2027Result {
  return deriveProjection2027Result(
    runProjection2027Raw(options),
    options.scenario ?? LEGACY_LIBERTADORES_SCENARIO,
  )
}
