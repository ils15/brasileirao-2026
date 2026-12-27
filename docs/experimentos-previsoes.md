# Experimentos de previsão — P2 (E1–E5)

Resultado dos cinco experimentos propostos em
[`baseline-previsoes.md`](baseline-previsoes.md) contra o baseline walk-forward de
P1 (commit `65c8024`). **Nenhuma família passou o gate comum**: as sete famílias
avaliadas (E1–E5, com E4 separada em k e peso xG e E5 em Dixon-Coles e
calibração) ficam registradas como testadas e não adotadas, e o modelo de
produção segue intacto — `src/matchModel.ts`, `src/modelBacktest.ts`,
`src/predictionBaseline.ts`, `src/projectionConfig.ts`, `src/eloModel.ts` e
`data/` não foram alterados.

- Módulo: `src/predictionExperiments.ts` (testes em `src/predictionExperiments.test.ts`)
- Script: `scripts/prediction-experiments.mjs` → `npm run experiments:predictions`
- Documento gravado (fonte dos números abaixo): `reports/experimentos-previsoes.json`
- Gate reproduzível: `node scripts/prediction-experiments.mjs --check`

Números do pacote vigente em 27/12/2026. Mudou o pacote de dados? Rode
`npm run experiments:predictions` e revise o diff.

## Protocolo e gate

Dobras idênticas ao baseline anual (`annualWalkForwardFolds`): 14 temporadas
(2012–2025), corte de 300 jogos por temporada, n = 1.121 jogos de teste. Só a
função de previsão/pós-processamento muda por candidato.

O gate é **relativo ao baseline calculado na mesma execução** (sem literais
0,61604/1,02675 no código; `EXPERIMENT_GATE_RULES` em `predictionExperiments.ts`):

1. `pairedMetricComparison(baseline, candidato).accepted === true` — ΔBrier < 0 e
   Δlog-loss < 0 (bootstrap pareado, semente `20261226`, 2.000 reamostragens) com
   IC95% inteiramente abaixo de zero nos dois critérios;
2. ECE ≤ ECE do baseline + 0,002 (= 0,00834 hoje; `eceTolerance`);
3. Brier do candidato ≤ baseline em ≥ 9 das 14 temporadas;
4. hiperparâmetro escolhido **só** pelo Brier do bloco de seleção 2012–2018
   (desempate por log-loss, depois valor) e ganho repetido no bloco 2019–2025:
   ΔBrier < 0 com `brierBootstrap.upper95 < 0`.

Barras extras: **E3** exige também `accepted` no subconjunto de promovidos
(383 jogos); **E4 (xG)** compara cada peso contra o peso de produção w = 0,15 no
baseline B (n = 370, 37 rodadas de 2026); **E5 (calibração)** exige ainda
ECE < 0,00634 (melhora estrita de calibração).

Blocos do baseline (n = 1.121):

| Bloco | Temporadas | n | Brier | log-loss | ECE |
|---|---|---|---|---|---|
| Seleção | 2012–2018 | 559 | 0,61598 | 1,02615 | 0,01355 |
| Validação | 2019–2025 | 562 | 0,61610 | 1,02734 | 0,01786 |

## Resultado

**0 de 7 famílias aceitas.** Nenhuma alteração em `src/` de produção, em
`public/projecoes.json` ou em `data/`.

| Família | Selecionado (bloco 2012–2018) | ΔBrier (IC95%) | Δlog-loss (IC95%) | ECE | Temporadas | Validação ΔBrier | Veredito |
|---|---|---|---|---|---|---|---|
| E1 decaimento | half-life histórico = 1,5 | −0,00007 [−0,00071; +0,00057] | −0,00013 [−0,00107; +0,00080] | 0,00718 | 8/14 | +0,00052 | rejeitado |
| E2 blend Elo | α = 0,1 | −0,00092 [−0,00207; +0,00020] | −0,00127 [−0,00314; +0,00053] | 0,00797 | 11/14 | −0,00143 | rejeitado |
| E3 promovidos | mult. 1,00 + 20 partidas extras | −0,00001 [−0,00042; +0,00040] | +0,00001 [−0,00061; +0,00060] | 0,00650 | 6/14 | +0,00017 | rejeitado |
| E4 k | k fixo = 15 | −0,00054 [−0,00148; +0,00041] | −0,00075 [−0,00214; +0,00061] | 0,00574 | 10/14 | −0,00003 | rejeitado |
| E4 peso xG | w = 0,33 (vs 0,15) | −0,00038 [−0,00296; +0,00231] | +0,00011 [−0,00354; +0,00377] | 0,01613 | — | — | rejeitado |
| E5 Dixon-Coles | ρ fixo = −0,10 | +0,00091 [−0,00095; +0,00280] | +0,00145 [−0,00167; +0,00463] | 0,01154 | 6/14 | +0,00234 | rejeitado |
| E5 calibração | Platt (temperatura) nested | +0,00092 [−0,00045; +0,00233] | +0,00131 [−0,00065; +0,00332] | 0,01155 | 7/14 | +0,00055 | rejeitado |

Detalhe dos porquês: nenhum candidato teve IC95% abaixo de zero simultaneamente
em Brier e log-loss; os poucos com ΔBrier negativo (E4k=15, E4 w=0,33, E2 α=0,1)
têm IC95% cruzando zero e/ou falham no bloco de validação. E1 escolheu 1,5 no
bloco de seleção e **piorou** na validação (+0,00052). Em E3 o subconjunto de
promovidos não melhorou em nenhum candidato (`promotedComparison.accepted` falso
para todos; melhor ΔBrier = −0,00026 com IC95% até +0,00120). A calibração não
melhorou o ECE (0,01155 Platt e 0,01673 isotônica contra 0,00634 do baseline).

### E1 — decaimento temporal (grade completa)

Cada candidato isola um eixo, com os demais parâmetros nos defaults de produção
(k walk-forward por dobra). Meia-vida em dias usa como referência o último
kickoff do treino da dobra (peso constante dentro da dobra).

| Candidato | Brier sel. | ΔBrier (IC95%) | Δlog-loss (IC95%) | ECE | Temp. | Val. ΔBrier (IC95%) |
|---|---|---|---|---|---|---|
| half-life histórico 1,5 | 0,61532 | −0,00007 [−0,00071; +0,00057] | −0,00013 [−0,00107; +0,00080] | 0,00718 | 8/14 | +0,00052 [−0,00057; +0,00160] |
| half-life histórico 2,5 (= baseline) | 0,61598 | 0,00000 | 0,00000 | 0,00634 | 14/14 | 0,00000 |
| half-life histórico 4 | 0,61647 | +0,00017 [−0,00026; +0,00063] | +0,00026 [−0,00037; +0,00093] | 0,00674 | 7/14 | −0,00014 [−0,00093; +0,00065] |
| half-life histórico 6 | 0,61678 | +0,00033 [−0,00037; +0,00107] | +0,00049 [−0,00055; +0,00159] | 0,00733 | 5/14 | −0,00014 [−0,00145; +0,00112] |
| jogos half-life 5 | 0,62047 | +0,00049 [−0,00469; +0,00582] | +0,00041 [−0,00717; +0,00814] | 0,01312 | 6/14 | −0,00350 [−0,01101; +0,00382] |
| jogos half-life 10 | 0,61840 | −0,00065 [−0,00430; +0,00306] | −0,00119 [−0,00644; +0,00421] | 0,00960 | 6/14 | −0,00371 [−0,00897; +0,00126] |
| jogos half-life 15 | 0,61748 | −0,00090 [−0,00360; +0,00190] | −0,00150 [−0,00542; +0,00252] | 0,00826 | 7/14 | −0,00328 [−0,00721; +0,00052] |
| jogos half-life 20 | 0,61701 | −0,00091 [−0,00307; +0,00135] | −0,00149 [−0,00464; +0,00176] | 0,00966 | 7/14 | −0,00284 [−0,00598; +0,00023] |
| dias half-life 60 | 0,61830 | −0,00065 [−0,00419; +0,00302] | −0,00117 [−0,00636; +0,00423] | 0,01179 | 6/14 | −0,00360 [−0,00904; +0,00153] |
| dias half-life 120 | 0,61702 | −0,00087 [−0,00298; +0,00135] | −0,00143 [−0,00453; +0,00182] | 0,00922 | 7/14 | −0,00278 [−0,00612; +0,00042] |
| dias half-life 180 | 0,61660 | −0,00077 [−0,00227; +0,00083] | −0,00124 [−0,00344; +0,00106] | 0,00712 | 8/14 | −0,00215 [−0,00453; +0,00015] |

Leitura: o decaimento dos jogos da temporada melhora um pouco o Brier agregado
(e o bloco de validação, com IC95% ainda tocando zero), mas **piora** o bloco de
seleção (todos os candidatos perdem do baseline em 2012–2018) e o ganho não é
significativo no agregado. O decaimento do prior histórico só ajuda via 1,5, que
não se repete na validação. Nenhum passa.

### E2 — blend Elo (grade completa)

Elo sequencial por dobra (`EloTable`, K = 32, mando +65, taxa de empates do
treino); mistura linear `(1−α)·Poisson + α·Elo`.

| α | Brier sel. | ΔBrier (IC95%) | Δlog-loss (IC95%) | ECE | Temp. | Val. ΔBrier (IC95%) |
|---|---|---|---|---|---|---|
| 0,05 | 0,61570 | −0,00053 [−0,00111; +0,00003] | −0,00076 [−0,00170; +0,00014] | 0,00678 | 11/14 | −0,00079 [−0,00167; +0,00005] |
| **0,1** | **0,61558** | −0,00092 [−0,00207; +0,00020] | −0,00127 [−0,00314; +0,00053] | 0,00797 | 11/14 | −0,00143 [−0,00318; +0,00026] |
| 0,2 | 0,61575 | −0,00125 [−0,00356; +0,00100] | −0,00155 [−0,00524; +0,00204] | 0,00672 | 11/14 | −0,00226 [−0,00574; +0,00113] |
| 0,3 | 0,61651 | −0,00099 [−0,00449; +0,00238] | −0,00084 [−0,00637; +0,00453] | 0,01138 | 10/14 | −0,00249 [−0,00769; +0,00263] |
| 0,5 | 0,61975 | +0,00131 [−0,00445; +0,00693] | +0,00359 [−0,00565; +0,01265] | 0,01243 | 6/14 | −0,00114 [−0,00978; +0,00752] |

Leitura: é o experimento com sinal mais consistente (α pequeno melhora Brier em
11/14 temporadas e o bloco de validação em todos os α ≤ 0,3), mas o IC95%
agregado ainda inclui zero nos dois critérios — não passa. O §16 (339 jogos de
2026) seguia rejeitando; aqui o Elo fica perto, porém fora.

### E3 — prior de recém-promovidos (grade completa)

Promovido = clube sem partidas em Y−1 (só quando o treino tem essa temporada;
2012 fica inerte). Subconjunto de promovidos: 383 jogos (2013–2025). Multiplicador
incide no prior histórico regularizado; partidas extras somam a
`homeAwayHistoricalPriorMatches` (20) para esses clubes.

| Candidato | Brier sel. | ΔBrier (IC95%) | Δlog-loss (IC95%) | ECE | Temp. | Promovidos n=383: ΔBrier (IC95%) | Δlog-loss (IC95%) |
|---|---|---|---|---|---|---|---|
| mult. 0,90 | 0,61592 | +0,00023 [−0,00030; +0,00078] | +0,00040 [−0,00041; +0,00122] | 0,00659 | 5/14 | +0,00068 [−0,00089; +0,00226] | +0,00117 [−0,00117; +0,00357] |
| mult. 0,95 | 0,61594 | +0,00010 [−0,00017; +0,00036] | +0,00017 [−0,00023; +0,00057] | 0,00746 | 5/14 | +0,00028 [−0,00049; +0,00106] | +0,00050 [−0,00065; +0,00167] |
| mult. 1,00 (= baseline) | 0,61598 | 0,00000 | 0,00000 | 0,00634 | 14/14 | 0,00000 | 0,00000 |
| mult. 1,05 | 0,61604 | −0,00006 [−0,00032; +0,00019] | −0,00012 [−0,00051; +0,00026] | 0,00674 | 10/14 | −0,00018 [−0,00092; +0,00057] | −0,00034 [−0,00148; +0,00077] |
| mult. 1,10 | 0,61612 | −0,00009 [−0,00059; +0,00041] | −0,00018 [−0,00096; +0,00057] | 0,00460 | 10/14 | −0,00026 [−0,00173; +0,00120] | −0,00054 [−0,00277; +0,00166] |
| +10 partidas extras | 0,61585 | −0,00002 [−0,00026; +0,00023] | −0,00001 [−0,00039; +0,00035] | 0,00680 | 8/14 | −0,00005 [−0,00074; +0,00063] | −0,00003 [−0,00106; +0,00098] |
| **+20 partidas extras** | **0,61579** | −0,00001 [−0,00042; +0,00040] | +0,00001 [−0,00061; +0,00060] | 0,00650 | 6/14 | −0,00002 [−0,00117; +0,00111] | +0,00003 [−0,00166; +0,00170] |

Leitura: o prior de promovidos não tem efeito detectável — todos os deltas são
≤ 0,0003 em valor absoluto e nenhum IC95% se afasta de zero, nem no subconjunto
de promovidos. Rejeitado.

### E4 — SHRINKAGE_MATCHES (k) e peso xG

**k casa/fora (14 dobras, n = 1.121):**

| Candidato | Brier sel. | ΔBrier (IC95%) | Δlog-loss (IC95%) | ECE | Temp. | Val. ΔBrier (IC95%) |
|---|---|---|---|---|---|---|
| k fixo = 0 | 0,62718 | +0,01598 [+0,00873; +0,02362] | +0,02866 [+0,01657; +0,04150] | 0,04310 | 4/14 | +0,02073 |
| k fixo = 2 | 0,62222 | +0,01007 [+0,00451; +0,01586] | +0,01751 [+0,00860; +0,02707] | 0,02980 | 4/14 | +0,01389 |
| k fixo = 4 | 0,61916 | +0,00624 [+0,00205; +0,01068] | +0,01068 [+0,00410; +0,01787] | 0,02134 | 5/14 | +0,00929 |
| k fixo = 6 | 0,61726 | +0,00371 [+0,00061; +0,00701] | +0,00631 [+0,00149; +0,01153] | 0,01477 | 5/14 | +0,00612 |
| k fixo = 8 | 0,61611 | +0,00201 [−0,00021; +0,00444] | +0,00347 [−0,00005; +0,00728] | 0,01035 | 5/14 | +0,00389 |
| k fixo = 10 | 0,61543 | +0,00088 [−0,00073; +0,00257] | +0,00158 [−0,00088; +0,00420] | 0,00735 | 7/14 | +0,00229 |
| k fixo = 12 | 0,61507 | +0,00012 [−0,00104; +0,00129] | +0,00034 [−0,00136; +0,00210] | 0,00651 | 9/14 | +0,00114 |
| **k fixo = 15** | **0,61491** | −0,00054 [−0,00148; +0,00041] | −0,00075 [−0,00214; +0,00061] | 0,00574 | 10/14 | −0,00003 [−0,00126; +0,00127] |
| k fixo = 20 | 0,61519 | −0,00092 [−0,00251; +0,00066] | −0,00141 [−0,00369; +0,00085] | 0,01321 | 9/14 | −0,00106 |
| k fixo = 25 | 0,61577 | −0,00085 [−0,00311; +0,00145] | −0,00135 [−0,00463; +0,00188] | 0,01463 | 4/14 | −0,00150 |
| k fixo = 30 | 0,61643 | −0,00059 [−0,00339; +0,00231] | −0,00098 [−0,00512; +0,00310] | 0,01412 | 4/14 | −0,00162 |
| kSample (política) | 0,61611 | +0,00206 [−0,00022; +0,00451] | +0,00354 [−0,00001; +0,00745] | 0,01099 | 5/14 | +0,00398 |
| kEarly (política) | 0,61634 | +0,00073 [−0,00017; +0,00163] | +0,00120 [−0,00013; +0,00254] | 0,00500 | 5/14 | +0,00111 |

Políticas (fórmulas no JSDoc do módulo): `kSample = clamp(round(0,5 × média de
jogos do clube no mando na temporada do corte), 2, 30)` → 8 em todas as dobras
(7 em 2024); `kEarly = max(2, round(k da dobra × progresso))` com
`progresso = média de jogos do clube no corte / 38` → 8 a 16 por temporada.
k muito baixo (≤ 8) piora significativamente Brier/log-loss/ECE; a região 10–30
é plana e o k walk-forward de produção (20 na última dobra) fica dentro do
ruído. O escolhido (15) nem repete ganho na validação (−0,00003). Rejeitado;
k de produção segue o walk-forward (`productionShrinkageMatches = 20`).

**Peso do blend xG (baseline B, n = 370, 37 rodadas de 2026), todos contra o peso
de produção w = 0,15 (Brier 0,61222 · log-loss 1,01969 · ECE 0,01344):**

| w | Brier | ΔBrier vs 0,15 (IC95%) | Δlog-loss vs 0,15 (IC95%) | ECE | accepted |
|---|---|---|---|---|---|
| 0 | 0,61324 | +0,00102 [−0,00119; +0,00318] | +0,00093 [−0,00222; +0,00406] | 0,01973 | não |
| 0,25 | 0,61189 | −0,00033 [−0,00177; +0,00116] | −0,00010 [−0,00216; +0,00195] | 0,01307 | não |
| **0,33** | **0,61184** | −0,00038 [−0,00296; +0,00231] | +0,00011 [−0,00354; +0,00377] | 0,01613 | não |
| 0,5 | 0,61237 | +0,00015 [−0,00487; +0,00536] | +0,00141 [−0,00561; +0,00854] | 0,02307 | não |
| 0,67 | 0,61377 | +0,00155 [−0,00599; +0,00937] | +0,00389 [−0,00654; +0,01455] | 0,01704 | não |
| 0,75 | 0,61474 | +0,00253 [−0,00623; +0,01153] | +0,00545 [−0,00655; +0,01767] | 0,01487 | não |
| 1 | 0,61908 | +0,00687 [−0,00551; +0,01931] | +0,01205 [−0,00486; +0,02926] | 0,01943 | não |

Nenhum w é aceito contra 0,15 (IC95% inclui zero em todos). A decisão de manter
w = 0,15 segue como documentado (revisão em 2027, com duas temporadas de xG).

### E5 — Dixon-Coles (ρ) e calibração

**Dixon-Coles (ρ aplicado em `poissonResultProbabilities`):**

| Candidato | Brier sel. | ΔBrier (IC95%) | Δlog-loss (IC95%) | ECE | Temp. | Val. ΔBrier (IC95%) |
|---|---|---|---|---|---|---|
| **ρ = −0,10** | **0,61545** | +0,00091 [−0,00095; +0,00280] | +0,00145 [−0,00167; +0,00463] | 0,01154 | 6/14 | +0,00234 |
| ρ = −0,05 | 0,61550 | +0,00024 [−0,00070; +0,00118] | +0,00035 [−0,00123; +0,00196] | 0,01077 | 6/14 | +0,00094 |
| ρ = 0 (= baseline) | 0,61598 | 0,00000 | 0,00000 | 0,00634 | 14/14 | 0,00000 |
| ρ = +0,05 | 0,61688 | +0,00020 [−0,00074; +0,00114] | +0,00044 [−0,00121; +0,00205] | 0,00762 | 7/14 | −0,00049 |
| ρ estimado por dobra | 0,61601 | −0,00008 [−0,00095; +0,00073] | −0,00016 [−0,00169; +0,00121] | 0,00953 | 9/14 | −0,00019 |

ρ estimado (MLE em `estimateDixonColesRho`, grade −0,15 a +0,10): 2012 −0,115 ·
2013 −0,080 · 2014 −0,040 · 2015 0 · 2016 +0,015 · 2017 +0,045 · 2018 +0,020 ·
2019 +0,030 · 2020 +0,020 · 2021 +0,015 · 2022 +0,010 · 2023 +0,010 · 2024
+0,010 · 2025 +0,015 (média −0,003). Nenhum ρ passa: o efeito é pequeno, o
escolhido piora na validação e o ECE fica acima da barra. ρ de produção continua 0.

**Calibração nested walk-forward** (para o ano Y o ajuste usa só previsões
baseline de anos < Y; 2012 = identidade):

| Método | Brier sel. | ΔBrier (IC95%) | Δlog-loss (IC95%) | ECE | ECE < 0,00634 | Temp. | Val. ΔBrier (IC95%) |
|---|---|---|---|---|---|---|---|
| **Platt (temperatura)** | **0,61727** | +0,00092 [−0,00045; +0,00233] | +0,00131 [−0,00065; +0,00332] | 0,01155 | não | 7/14 | +0,00055 |
| Isotônica (PAV) | 0,63488 | +0,01236 [+0,00628; +0,01843] | +0,44129 [+0,23417; +0,66938] | 0,01673 | não | 5/14 | +0,00585 |

Temperaturas escolhidas por ano (T > 1 esfria logits): 2012 1,00 · 2013 1,40 ·
2014 1,10 · 2015 1,05 · 2016 1,10 · 2017 1,05 · 2018 1,10 · 2019 1,10 · 2020 1,05
· 2021 1,05 · 2022 1,00 · 2023 1,00 · 2024 1,00 · 2025 1,05. A isotônica nested
degrada muito porque os blocos PAV ajustados em poucos jogos (2013 tem só 80)
são ruidosos e a renormalização das três marginais distorce as probabilidades. O
baseline já é bem calibrado (ECE 0,00634); nenhuma pós-calibração melhora Brier,
log-loss **ou** ECE. Rejeitado; sem pós-processamento em produção.

## Testados e não adotados (registro)

- **E1** — half-life histórico {1,5; 2,5; 4; 6}; jogos {5; 10; 15; 20}; dias
  {60; 120; 180}: 11 candidatos, nenhum passou.
- **E2** — blend Elo α {0,05; 0,1; 0,2; 0,3; 0,5}: 5 candidatos, nenhum passou.
- **E3** — multiplicador {0,90; 0,95; 1,00; 1,05; 1,10} e partidas extras {10; 20}:
  7 candidatos; nenhum passou o gate nem o subconjunto de promovidos.
- **E4** — k fixo {0; 2; 4; 6; 8; 10; 12; 15; 20; 25; 30} + políticas kSample e
  kEarly: 13 candidatos, nenhum passou; w xG {0; 0,25; 0,33; 0,5; 0,67; 0,75; 1}
  vs 0,15: 7 candidatos, nenhum aceito.
- **E5** — ρ {−0,10; −0,05; 0; +0,05} + estimado: 5 candidatos, nenhum passou;
  Platt e isotônica nested: 2 candidatos, nenhum melhorou ECE.

## Decisões de implementação

- O gate é calculado contra o baseline da execução (`baselineAnnualForecasts`);
  a única constante de tolerância é `EXPERIMENT_GATE_RULES.eceTolerance = 0,002`.
  Todos os limites do doc de P1 (0,61604 / 1,02675 / 0,00834 / 9 de 14) são
  consequências dos dados atuais, não literais do código.
- **E1 dias**: a referência de decaimento em dias é o último kickoff do treino da
  dobra (`referenceKickoff` opcional sobrepõe); o peso é constante para a dobra
  inteira. Implementado assim para manter o candidato isolado e determinístico.
- **E3**: a flag de promovido só existe quando o treino tem partidas de Y−1
  (2012 inerte, igual ao baseline); por isso o subconjunto tem 383 jogos, 2013–2025.
- **E4**: kSample/kEarly são políticas por dobra (fórmulas no JSDoc de
  `shrinkagePolicyKs`), não hiperparâmetros livres; o valor escolhido no bloco de
  seleção é comparado no bloco de validação como qualquer outro candidato.
- **E5 calibração**: nested estrito (ano Y ajusta só com baseline de anos < Y),
  mais restritivo que o "treino 2012–2018 ajusta, validação 2019–2025 mede" do
  doc de P1; ainda assim permite o gate comum sobre n = 1.121. Grade de T:
  0,05 a 5,00 em passos de 0,05; PAV determinístico por desfecho, renormalizado.
- E5 xG/calibração e E4 xG não alteram `public/projecoes.json` nem o app: o
  baseline, `runFeatureBacktest` e `runXgBlendAblation` seguem sendo a fonte.

## Custo e consumo (orçamento US$5 OpenCode Go)

Implementação executada via launcher limitado (`oc-bounded.py`, agente `hermes`,
modelo `opencode-go/deepseek-v4.1-flash` #high), em 2 admissões:

| Sessão | Etapa | Duração | input | output | reasoning | cache read | cache write | custo (sessão) |
|---|---|---|---|---|---|---|---|---|
| `ses_d4b00132effe2CFDayr9Qrsx2w` | módulo + testes | 534 s | 67.543 | 25.926 | 66.383 | 1.904.128 | 2.855 | US$ 0,00 |
| `ses_d4af5db82ffegCk2list3DTGRF` | script + testes + JSON | 120 s | 53.018 | 10.676 | 8.787 | 545.792 | 2.563 | US$ 0,00 |
| **Total** | | 654 s | **120.561** | **36.602** | **75.170** | **2.449.920** | **5.418** | **US$ 0,00** |

O campo `cost` das sessões do provedor `opencode-go` vem zerado (plano Go, sem
cobrança por requisição) — o teto de US$5 não foi atingido nem debitado nesta
rodada; o consumo real acima é o de tokens. Nenhuma retentativa, nenhum fallback
de provedor, nenhum filho de sessão. O trabalho de coordenação, revisão, testes e
documentação foi executado pela sessão Hermes `dev-pessoal` (fora do provedor
OpenCode).

## Limitações

- 2026 fica fora das dobras anuais (o blend xG só tem validação por rodada, no
  baseline B de n = 370).
- O gate compara 50 candidatos contra o mesmo baseline: não há correção formal de
  múltiplas comparações, mas o critério já é conservador (IC95% pareado inteiramente
  abaixo de zero nos dois critérios, ECE, temporadas e validação fora da amostra
  de seleção) e nenhum candidato chega perto de passar.
- E1 dias com referência fixa na dobra subestima (ou achata) o efeito de dias
  dentro do período de teste; uma variante por partida não foi testada.
- Os resultados valem para o pacote de dados vigente (`npm run baseline:predictions
  --check` para conferir o baseline; `npm run experiments:predictions --check` para
  este relatório).
