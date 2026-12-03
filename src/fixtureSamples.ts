import { cbfOfficialSchedule } from './cbfOfficialSchedule'
import type { RemainingFixture } from './projectionData'

/**
 * Amostras de partidas pendentes para testes determinísticos.
 *
 * A temporada 2026 está encerrada no pacote (`remainingFixtures` vazio), então
 * nenhum teste de comportamento pode depender de "o que ainda falta nesta
 * rodada". Estas amostras usam pares e refs reais da tabela básica CBF — o
 * par ordenado continua único — e existem só para exercitar rodadas, λ e a
 * curva de pontos com dados não degenerados.
 */
export function pendingFixturesFromSchedule(count: number): RemainingFixture[] {
  return cbfOfficialSchedule.slice(0, count).map(([cbfRef, round, home, away]) => ({
    round: String(round),
    home,
    away,
    cbfRef,
  }))
}

/** Duas rodadas completas (20 jogos): menor amostra que ainda troca de rodada. */
export const twoRoundPendingFixtures: readonly RemainingFixture[] = pendingFixturesFromSchedule(20)

/**
 * Quatro rodadas completas + 8 jogos (48 jogos): mesma ordem de grandeza do
 * pacote em disputa, suficiente para a curva de pontos ter faixas parciais.
 */
export const densePendingFixtures: readonly RemainingFixture[] = pendingFixturesFromSchedule(48)
