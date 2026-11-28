import { runProjectionRaw } from './projection'
import { scenarioCountsFrom } from './projectionDerived'
import { computeProjectionInputHash } from './projectionInputHash'
import { CURRENT_SEASON_PACK_GENERATED_AT } from './currentSeasonResults'
import { ANALYTICAL_CUTOFF_UTC } from './sourceMetadata'

/**
 * Fixture compartilhada das suítes de snapshot e cache (`ProjectionContext.test.tsx`,
 * `projectionCache.test.ts`). Não é código de produção: nada fora dos testes importa
 * este módulo.
 *
 * Bruto real e pequeno: exercita a costura worker → derivação → documento, sem
 * depender do worker de verdade. `backtestSimulations: 1` mantém o cold start baixo.
 */
export const SNAPSHOT_FIXTURE_RAW = runProjectionRaw({ simulations: 40, seed: 1017, backtestSimulations: 1 })

/**
 * Documento no formato de `public/projecoes.json`, montado do próprio bruto.
 * O hash sai de `computeProjectionInputHash()` — o fixture já nasce correspondente
 * ao pacote; quem quer divergência passa um `inputHash` diferente.
 *
 * `generatedAt` vem da mesma constante que o gerador usa, nunca de um instante
 * literal; `pointCurve` é o agregado bruto da execução, como o schema 2 publica.
 */
export function snapshotDocument(inputHash: string = computeProjectionInputHash()): Record<string, unknown> {
  return {
    schemaVersion: 2,
    generatedAt: CURRENT_SEASON_PACK_GENERATED_AT,
    simulations: SNAPSHOT_FIXTURE_RAW.simulations,
    seed: SNAPSHOT_FIXTURE_RAW.seed,
    backtestSimulations: 1,
    analyticalCutoffUtc: ANALYTICAL_CUTOFF_UTC,
    inputHash,
    model: {
      leagueAverageGoals: SNAPSHOT_FIXTURE_RAW.leagueAverageGoals,
      trainingGoalAverages: SNAPSHOT_FIXTURE_RAW.trainingGoalAverages,
    },
    clubs: SNAPSHOT_FIXTURE_RAW.clubs.map((club) => ({
      id: club.id,
      club: club.club,
      currentPosition: club.currentPosition,
      currentPoints: club.currentPoints,
      positionCounts: [...club.positionCounts],
      scenarioCounts: scenarioCountsFrom(club.positionCounts),
      pointsStats: { ...club.pointsStats },
    })),
    pointsByPosition: SNAPSHOT_FIXTURE_RAW.pointsByPosition.map(({ points, positionCounts }) => ({
      points,
      positionCounts: [...positionCounts],
    })),
    pointCurve: {
      simulationCount: SNAPSHOT_FIXTURE_RAW.pointCurve.simulationCount,
      points: [...SNAPSHOT_FIXTURE_RAW.pointCurve.points],
      masks: SNAPSHOT_FIXTURE_RAW.pointCurve.masks.map((masks) => [...masks]),
      counts: SNAPSHOT_FIXTURE_RAW.pointCurve.counts.map((counts) => [...counts]),
    },
    backtest: SNAPSHOT_FIXTURE_RAW.backtest,
    featureBacktest: SNAPSHOT_FIXTURE_RAW.featureBacktest,
  }
}
