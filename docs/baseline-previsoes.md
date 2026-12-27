# Baseline de previsões — walk-forward (P1)

Baseline **reproduzível** do backtest walk-forward existente, sem alterar λ nem o
modelo. É o ponto de comparação dos experimentos P2: Brier H/E/F, log-loss,
calibração (reliability/ECE), por temporada e n de jogos.

- Módulo: `src/predictionBaseline.ts` (testes em `src/predictionBaseline.test.ts`)
- Script: `scripts/prediction-baseline.mjs` → `npm run baseline:predictions`
- Documento gravado (fonte dos números abaixo): `reports/baseline-previsoes.json`
- Gate: `node scripts/prediction-baseline.mjs --check` recalculado contra o arquivo

Números do pacote vigente em 26/12/2026 (base `90735fd`). Mudou o pacote de dados?
Rode `npm run baseline:predictions` e revise o diff antes de comparar experimentos.

## Protocolo

### Baseline A — walk-forward anual (2012–2025), produção casa/fora

Idêntico a `runFeatureBacktest` (`src/modelBacktest.ts`):

- 14 dobras (2012–2025), `BACKTEST_CUTOFF = 300` jogos por temporada. Treino =
  temporadas anteriores + os primeiros 300 jogos da temporada (kickoffs empatados
  nunca são separados; por isso 2016 tem 79 e 2024 tem 82 jogos de teste).
- k de encolhimento walk-forward: escolhido para cada temporada apenas com o
  Brier casa/fora dos anos anteriores, entre `SHRINKAGE_CANDIDATES` (2012 usa
  k=12 pré-fixado). k da última dobra = **20** (o mesmo `productionShrinkageMatches`).
- Previsão: `expectedGoalsForVariant(home, away, treino, ano, 'home-away', k)` e
  probabilidades H/E/F de Poisson puro (ρ = 0), sem xG. O blend xG é medido no
  baseline B (protocolo por rodada), porque 2012–2025 não tem xG.
- Referência empírica: frequências H/E/F do treino da dobra (o "baseline" do
  backtest temporal).

### Baseline B — walk-forward por rodada de 2026 (blend xG × gols)

Idêntico à ablação de `runXgBlendAblation` (`xgBlendWalkForwardFolds`): treino até
a rodada t−1 (gols da base longa + xG das rodadas anteriores), teste na rodada t;
os pesos candidatos são `XG_BLEND_CANDIDATES`. Rodada 1 fica fora (treino sem xG).
No pacote atual: 37 rodadas (2–38), 370 jogos de teste, 380 jogos cobertos, 0 sem
cobertura, k = 20, peso de produção w = 0,15.

### Métricas

- **Brier H/E/F** (multiclasse): média de $\sum_c (p_c - \mathbf{1}[c = \text{obs}])^2$,
  c ∈ {mandante, empate, visitante}. Menor é melhor (0 perfeito, 2 pior).
  Componentes por desfecho também são reportados (a soma é o Brier).
- **log-loss**: média de $-\ln p_{\text{obs}}$, com piso $\varepsilon = 10^{-15}$.
- **Reliability/ECE**: bins de largura igual em [0, 1] (10 bins), empilhando todos
  os pares (jogo, desfecho). ECE = $\sum_b \frac{n_b}{N} \lvert \text{freq. observada}_b - \text{média prevista}_b \rvert$;
  ECE por desfecho também é calculado.
- **Comparador pareado**: bootstrap por partida (2000 reamostragens, semente fixa
  `BASELINE_BOOTSTRAP_SEED = 20261226`) da diferença candidato − baseline por
  partida, IC95% percentílico. `probabilityBetter` = fração de reamostragens com
  Δ < 0.

## Números do baseline

### Agregado anual (n = 1.121 jogos, 14 temporadas)

| | Brier | Brier H | Brier E | Brier F | log-loss | ECE |
|---|---|---|---|---|---|---|
| Modelo casa/fora (k walk-forward) | **0,61604** | 0,24002 | 0,19491 | 0,18112 | **1,02675** | 0,00634 |
| Referência (frequências do treino) | 0,63276 | 0,24991 | 0,19539 | 0,18746 | 1,05052 | 0,00599 |

Δ (modelo − referência): Brier **−0,01672** (IC95% −0,02773 a −0,00578;
`probabilityBetter` 0,9995) e log-loss **−0,02378** (IC95% −0,03941 a −0,00822).
ECE por desfecho do modelo: mandante 0,02069 · empate 0,00689 · visitante 0,02548.
O modelo vence a referência em Brier e log-loss em 11 das 14 temporadas.

Blocos usados na seleção/validação dos experimentos P2:

| Bloco | Temporadas | n | Brier | log-loss | Ref. Brier | Ref. log-loss |
|---|---|---|---|---|---|---|
| Seleção 2012–2018 | 7 | 559 | 0,61598 | 1,02615 | 0,62927 | 1,04515 |
| Validação 2019–2025 | 7 | 562 | 0,61610 | 1,02734 | 0,63622 | 1,05587 |

### Por temporada

| Ano | n | Treino | k | Brier | log-loss | ECE | Ref. Brier | Ref. log-loss |
|---|---|---|---|---|---|---|---|---|
| 2012 | 80 | 300 | 12 | 0,64446 | 1,06330 | 0,04016 | 0,66072 | 1,08877 |
| 2013 | 80 | 680 | 15 | 0,60925 | 1,01308 | 0,03561 | 0,61188 | 1,01970 |
| 2014 | 80 | 1.060 | 15 | 0,59980 | 1,00758 | 0,03232 | 0,63408 | 1,05412 |
| 2015 | 80 | 1.440 | 10 | 0,61153 | 1,02037 | 0,02008 | 0,63278 | 1,05139 |
| 2016 | 79 | 1.820 | 12 | 0,59343 | 0,99125 | 0,02120 | 0,61923 | 1,03006 |
| 2017 | 80 | 2.199 | 10 | 0,67807 | 1,11078 | 0,09865 | 0,64209 | 1,06253 |
| 2018 | 80 | 2.579 | 15 | 0,57501 | 0,97624 | 0,06773 | 0,60402 | 1,00927 |
| 2019 | 80 | 2.959 | 15 | 0,60789 | 1,01581 | 0,04625 | 0,65803 | 1,08653 |
| 2020 | 80 | 3.339 | 12 | 0,63631 | 1,05261 | 0,06129 | 0,61210 | 1,02120 |
| 2021 | 80 | 3.719 | 15 | 0,58703 | 0,98579 | 0,09128 | 0,57234 | 0,96593 |
| 2022 | 80 | 4.099 | 20 | 0,61127 | 1,02654 | 0,04880 | 0,65169 | 1,07878 |
| 2023 | 80 | 4.479 | 20 | 0,62743 | 1,04266 | 0,04976 | 0,66251 | 1,09357 |
| 2024 | 82 | 4.857 | 20 | 0,64705 | 1,07197 | 0,06107 | 0,67623 | 1,11153 |
| 2025 | 80 | 5.239 | 20 | 0,59497 | 0,99489 | 0,06280 | 0,61963 | 1,03219 |

### Reliability do baseline anual (pares jogo × desfecho)

| Faixa prevista | Pares | Média prevista | Frequência observada | Gap |
|---|---|---|---|---|
| [0,0; 0,1) | 18 | 0,0840 | 0,2222 | +0,1382 |
| [0,1; 0,2) | 321 | 0,1621 | 0,1526 | −0,0094 |
| [0,2; 0,3) | 1.455 | 0,2565 | 0,2522 | −0,0043 |
| [0,3; 0,4) | 662 | 0,3414 | 0,3459 | +0,0045 |
| [0,4; 0,5) | 441 | 0,4476 | 0,4580 | +0,0105 |
| [0,5; 0,6) | 308 | 0,5436 | 0,5455 | +0,0018 |
| [0,6; 0,7) | 136 | 0,6414 | 0,6324 | −0,0090 |
| [0,7; 0,8) | 22 | 0,7352 | 0,7273 | −0,0080 |

Nenhum par previsto acima de 0,8. Bins vazios são omitidos. O ECE total é pequeno
(0,00634); o maior gap relativo está na cauda inferior, com 18 pares apenas
(ruído de amostra, não sinal de miscalibração sistemática).

### Baseline B — blend xG × gols por rodada (n = 370, 37 rodadas)

| Peso w | Brier | Brier H | Brier E | Brier F | log-loss | ECE |
|---|---|---|---|---|---|---|
| 0 (só gols) | 0,61324 | 0,2385 | 0,1979 | 0,1769 | 1,02063 | 0,01973 |
| **0,15 (produção)** | 0,61222 | 0,2378 | 0,1976 | 0,1768 | 1,01969 | 0,01344 |
| 0,25 | 0,61189 | 0,2376 | 0,1974 | 0,1769 | **1,01959** | 0,01307 |
| 0,33 | **0,61184** | 0,2375 | 0,1973 | 0,1771 | 1,01980 | 0,01613 |
| 0,5 | 0,61237 | 0,2376 | 0,1970 | 0,1777 | 1,02111 | 0,02307 |
| 0,67 | 0,61377 | 0,2382 | 0,1968 | 0,1787 | 1,02358 | 0,01704 |
| 0,75 | 0,61474 | 0,2387 | 0,1967 | 0,1794 | 1,02515 | 0,01487 |
| 1 (só xG) | 0,61908 | 0,2407 | 0,1965 | 0,1818 | 1,03175 | 0,01943 |

`bestWeight` por Brier = 0,33 (log-loss mínimo em 0,25). O peso de produção 0,15
contra w = 0: ΔBrier −0,00102 (IC95% −0,00318 a **+0,00119**; `probabilityBetter`
0,8245) e Δlog-loss −0,00093 (IC95% −0,00406 a **+0,00222**). Pelo critério
numérico abaixo, **não é significativo** (`accepted = false`): a decisão de w = 0,15
segue como está, documentada.

> Os números do §15/§18 da auditoria (339 jogos, 33 rodadas, 327 jogos de teste)
> referem-se ao corte de nov/2026; o snapshot agora cobre a temporada inteira
> (380 jogos). O protocolo é o mesmo.

## Como comparar um experimento P2

```ts
const folds = annualWalkForwardFolds()             // dobras idênticas ao backtest
const baseline = baselineAnnualForecasts(folds)    // previsões de produção (n=1121)
const candidate = scoreAnnualWalkForward((match, fold) =>
  meuLambdaCandidato(match, fold), folds)          // só troca a função de previsão
const verdict = pairedMetricComparison(baseline, candidate)
verdict.accepted // true ⇔ ΔBrier < 0 E Δlog-loss < 0 com IC95% pareado < 0 nos dois
```

Para o blend xG: `scoreXgBlendWalkForward(folds, k, pesos)` devolve as observações
por peso; compare com `pairedMetricComparison`. O relatório sai de
`runAnnualBaseline()` / `runXgBlendBaseline()`.

## Experimentos P2 propostos

**Gate comum (todos):** no walk-forward anual (n = 1.121) o candidato precisa de

1. `pairedMetricComparison(baseline, candidate).accepted === true` — Brier < 0,61604
   **e** log-loss < 1,02675, com IC95% do bootstrap pareado inteiramente abaixo de
   zero nos dois critérios (semente 20261226, 2.000 reamostragens);
2. ECE ≤ 0,00834 (baseline 0,00634 + 0,002 de tolerância);
3. Brier ≤ baseline em pelo menos 9 das 14 temporadas;
4. hiperparâmetro escolhido **só no bloco 2012–2018** (n = 559) e o ganho repetido
   no bloco de validação 2019–2025 (n = 562: Brier 0,61610, log-loss 1,02734) com
   ΔBrier < 0 e IC95% < 0.

Quem não passa fica registrado como "testado e não adotado" (como §15 e §16), sem
mexer no modelo de produção.

### E1 — Decaimento temporal (half-life)

- **Hipótese:** dar mais peso à forma recente reduz o erro. Dois eixos isolados:
  (a) meia-vida do prior histórico em `historicalPriorRate` (hoje 2,5 temporadas,
  `h2hHalfLifeYears`), grade {1,5; 2,5; 4; 6}; (b) decaimento exponencial dos jogos
  da temporada em `rateForTeam` (hoje peso 1 para todos), meia-vida em jogos
  {5, 10, 15, 20} ou em dias {60, 120, 180}.
- **Aceite:** gate comum; reportar a grade completa (Brier, log-loss, ECE).
  Referência do bloco de seleção: Brier 0,61598 / log-loss 1,02615.

### E2 — Blend Elo (`eloModel`)

- **Hipótese:** o Elo dinâmico adiciona informação de forma que o Poisson não tem.
  Candidato: mistura linear das probabilidades H/E/F `(1−α)·Poisson(casa/fora) +
  α·EloTable`, Elo treinado sequencialmente no treino de cada dobra (K=32, mando
  +65 como em `eloModel.ts`), α ∈ {0,05; 0,1; 0,2; 0,3; 0,5}.
- **Contexto:** o §16 já rejeitou o blend em 339 jogos de 2026 (monotônico pior).
- **Aceite:** gate comum; se nenhum α passar, mantém-se Elo fora da produção.
  Referência do bloco de seleção: Brier 0,61598 / log-loss 1,02615.

### E3 — Prior de recém-promovidos

- **Hipótese:** clube sem jogos na temporada anterior (proxy de promovido/retorno)
  tem força histórica mal estimada pelo prior padrão. Candidato: multiplicador de
  ataque/defesa no prior histórico para esses clubes, grade {0,90; 0,95; 1,00;
  1,05; 1,10}, ou aumentar a regularização para a média da liga nesse subconjunto.
- **Subconjunto de referência** (exclui 2012, sem temporada anterior no pacote):
  383 jogos com clube sem partidas em Y−1 — Brier 0,61593, log-loss 1,02742, ECE
  0,01227 (restante: 738 jogos, Brier 0,61610, log-loss 1,02640).
- **Aceite:** gate comum **e** no subconjunto de promovidos o Brier/log-loss cair
  contra o baseline do mesmo subconjunto com IC95% < 0.

### E4 — Reajuste de `SHRINKAGE_MATCHES` (k) e `XG_BLEND_WEIGHT`

- **k:** varrer os candidatos fixos de `SHRINKAGE_CANDIDATES` em cada dobra (sem
  seleção walk-forward) e políticas alternativas (k proporcional à amostra, k
  menor no início da temporada). Referência: k walk-forward atual = 20 (2012 = 12).
  Nota: o backtest temporal (`runTemporalBacktest`, variante de totais por equipe)
  seleciona k = 15 para 2025 — outra variante, não é o baseline desta frente.
  **Aceite:** gate comum contra o baseline casa/fora k walk-forward.
- **Peso xG:** no baseline B (n = 370), o candidato w* precisa de `accepted = true`
  contra o peso de produção w = 0,15: ΔBrier < 0 **e** Δlog-loss < 0 com IC95%
  abaixo de zero. Hoje w = 0,33 (Brier −0,00038) e w = 0,25 (log-loss −0,00010)
  não passam — os IC95% contra w = 0,15 incluem zero. O peso só deve mudar em 2027,
  com duas temporadas de xG (protocolo já previsto no §18).

### E5 — Pós-processamento das probabilidades: Dixon-Coles (ρ) e calibração

- **Dixon-Coles:** estimar ρ por dobra no treino (`estimateDixonColesRho`), grade
  fina {−0,10; −0,05; 0; +0,05}, e aplicar `poissonResultProbabilities(λ, ρ)`.
  O §15 rejeitou ρ = +0,01 em 339 jogos; reavaliar no walk-forward.
- **Calibração:** Platt multiclass (escala de temperatura nos logits) ou isotônica
  por desfecho, ajustada **fora da dobra** (nested walk-forward: treino 2012–2018
  ajusta, validação 2019–2025 mede). O ECE atual já é 0,00634, então a barra é
  dupla: gate comum **e** ECE < 0,00634 (melhora real de calibração).
- **Aceite:** cada mecanismo é aceito ou rejeitado isoladamente pelo gate comum
  (+ ECE menor no caso da calibração).

## Limitações

- É um baseline de **previsão de partida** (H/E/F). O Brier de tabela/grupos do
  `runTemporalBacktest` (Monte Carlo, sementes fixas) não é coberto aqui e segue
  no painel de Metodologia.
- 2026 não entra nas dobras anuais; o blend xG de 2026 só tem validação por rodada
  (in-sample entre rodadas, como o §18 já registra).
- O baseline não muda nenhum número publicado no app; `runFeatureBacktest` e
  `runXgBlendAblation` continuam sendo a fonte do painel.

## Resultados P2

Os experimentos E1–E5 foram executados e **nenhum passou o gate comum**; o
modelo de produção não mudou. Grade completa, vereditos, decisões e custo estão
em [`experimentos-previsoes.md`](experimentos-previsoes.md)
(`reports/experimentos-previsoes.json`, `npm run experiments:predictions`).
