# Projeções pré-temporada 2027 (Q1)

Relatório da rodada Q1 do pivô para o Brasileirão Série A 2027: simulação
pré-temporada dos 380 jogos da tabela básica CBF 2027 pelo mesmo motor Monte
Carlo da projeção 2026, com o λ congelado no modelo vigente ao fim de 2026.

- Base: `feat/br27-v2` (worktree `br27-v2`, sobre `main` `57e43b3` + P1/P2 + U1/U2).
- Data da rodada: 2026-12-27 (horário de Brasília).
- Sem push e sem merge; `data/` intacto (somente leitura de `data/serie-a-2027.json`).

## Entradas

| Item | Valor |
|---|---|
| Pacote 2027 | `data/serie-a-2027.json` — tabela básica CBF, `sha256` `b5706aefcd4bc7a0fb8cfa47750a74555987db3042bb1e398856c826edddef20`, emitida em 2026-12-19, coletada em 2026-12-27 (reedição CBF de 22/12, mesmo PDF/`sha256`; `url` atualizada para `…_1_f2b73b09d5.pdf`) |
| Clubes | 20 |
| Partidas | 380 (ida e volta; pares ordenados casa–fora únicos validados em `seasons.ts`) |
| Resultados 2027 | nenhum — clubes iniciam com 0 pontos, 0 jogos, 0 vitórias, 0 gols; H2H inicial vazio |
| Treino do λ | 2012–2025 (Football-Data, `modelableHistoricalSeasons`) + 2026 final (`currentSeasonResults` no corte `ANALYTICAL_CUTOFF_UTC`, 380 jogos) |
| Ano de referência do λ | 2026 (última temporada encerrada) |
| Motor | `runMonteCarloProjection` (`src/projection.ts`), 500.000 simulações, semente `SIMULATION_SEED` = 20261104 |
| xG | `productionXgMatches` (365scores 2026) com `XG_BLEND_WEIGHT` = 0,15 |

## Decisões de método

1. **λ congelado no fim de 2026.** Cada um dos 380 confrontos recebe
   `expectedGoalsForVariant(home, away, productionTrainingMatches, 2026, variant, k)`,
   com `variant = 'home-away'` (P1/P2 não adotaram H2H em produção) e `k =
   runFeatureBacktest().productionShrinkageMatches` (escolhido por walk-forward).
   É exatamente o modelo de produção vigente ao término da Série A 2026 — a
   pré-temporada 2027 não inventa um ano de referência 2027 sem jogos (que
   faria o prior histórico decair 2026 por meia-vida e encolheria todos os
   clubes para a média).
2. **Blend xG onde houver cobertura.** O blend linear de 0,15 só é aplicado
   quando (a) a ablação walk-forward `runXgBlendAblation().eligible` está
   satisfeita e (b) **os dois clubes** do confronto têm ao menos uma partida
   2026 com xG em `productionXgMatches`. Confronto com promovido (sem xG 2026)
   permanece só no modelo de gols.
3. **Promovidos e prior.** Os quatro clubes sem 2026 na Série A são
   `fortaleza`, `juventude`, `novorizontino` e `vila-nova`, derivados de
   `history2027` (participantes de 2026), não de lista literal. Fortaleza
   (266 jogos em 2012–2025) e Juventude (152) usam o prior histórico decaído
   (`historicalPriorRate`, meia-vida de 2,5 temporadas, regularização de 20
   jogos); Novorizontino e Vila Nova não têm histórico modelável e caem na
   média da liga como prior, com o mesmo encolhimento. Todos entram zerados em
   2026, sem partidas na temporada encerrada.
4. **Reuso do motor e dos cenários.** `runMonteCarloProjection` é a mesma
   função que `runProjectionRaw` (2026) usa: um histograma de posições 1–20
   por clube, uma única passada de 500 mil temporadas, as 16 combinações
   `lineCounts` e a derivação de G-5…G-9 por `deriveProjectionResult`. O
   backtest/featureBacktest publicados no artefato medem o mesmo modelo
   (2012–2025 + 2026), não a temporada 2027.
5. **Sem fabricar dado.** Nada de resultado 2027, odds ou preenchimento manual:
   as probabilidades vêm só do pacote estático e do motor determinístico.

## Saída por clube (500.000 simulações, cenário legado G-6)

Colunas em %: título, Libertadores (1º–6º acumulada; 4 diretas + 2 na pré),
Sul-Americana (7º–12º), rebaixamento (17º–20º). Pontos esperados = média das
500 mil temporadas simuladas.

| Clube | Pts esp. | Título | Libertadores | Sul-Americana | Rebaixamento | Observação |
|---|---:|---:|---:|---:|---:|---|
| Flamengo | 72,4 | 53,7 | 97,2 | 2,6 | <0,1 | |
| Palmeiras | 69,2 | 33,2 | 93,8 | 5,6 | 0,1 | |
| Cruzeiro | 56,7 | 2,7 | 48,8 | 34,2 | 4,9 | |
| Fluminense | 56,4 | 2,5 | 47,3 | 34,9 | 5,1 | |
| Athletico-PR | 53,2 | 1,0 | 31,7 | 38,4 | 10,6 | |
| Atlético-MG | 52,5 | 0,8 | 28,3 | 38,1 | 12,6 | |
| Corinthians | 52,4 | 0,8 | 28,0 | 38,2 | 12,7 | |
| Bahia | 52,4 | 0,9 | 28,4 | 37,9 | 12,7 | |
| São Paulo | 52,2 | 0,7 | 26,9 | 39,0 | 12,6 | |
| Santos | 52,0 | 0,8 | 26,9 | 37,4 | 14,1 | |
| Red Bull Bragantino | 51,8 | 0,6 | 25,2 | 38,3 | 14,1 | |
| Mirassol | 50,8 | 0,5 | 21,5 | 37,2 | 16,9 | |
| Novorizontino | 50,3 | 0,4 | 19,7 | 36,4 | 18,7 | promovido · prior = média da liga (0 jogos 2012–2025) |
| Vila Nova | 50,3 | 0,4 | 19,8 | 36,3 | 18,7 | promovido · prior = média da liga (0 jogos 2012–2025) |
| Fortaleza | 50,2 | 0,4 | 19,4 | 36,2 | 19,0 | promovido · prior histórico decaído (266 jogos 2012–2025) |
| Vasco da Gama | 48,9 | 0,3 | 15,8 | 33,5 | 24,1 | |
| Grêmio | 47,9 | 0,2 | 12,3 | 31,4 | 28,1 | |
| Vitória | 43,3 | <0,1 | 4,1 | 18,4 | 50,7 | |
| Coritiba | 42,7 | <0,1 | 3,7 | 16,8 | 54,3 | |
| Juventude | 39,5 | <0,1 | 1,4 | 9,3 | 70,1 | promovido · prior histórico decaído (152 jogos 2012–2025) |

Fechamentos verificados no artefato: no G-6, Σ título = 1, Σ Libertadores =
6, Σ diretas = 4, Σ Sul-Americana = 6, Σ rebaixamento = 4; no G-9, Σ
Libertadores = 9 e Σ diretas = 6 (mesmo bruto, sem re-simular). Os cenários
G-5…G-9 são selecionáveis na UI.

O aviso de **janela provisória** acompanha a seção: as datas da tabela básica
são janelas não confirmadas, horários e locais estão pendentes, e o calendário
não tem resultado algum de 2027.

## Artefato e determinismo

- Gerado por `npm run projections:2027` (≈ 50 s): `public/projecoes-2027.json`,
  150,7 KB, `schemaVersion` 2 (mesmo contrato de `public/projecoes.json`),
  `sha256` do arquivo `175f01cf0b70420badd82e7bb8e5dbb7531121e02db7be601e423aad91af6908`.
- `inputHash` = `2ba337e3aefc757b` (`computeProjection2027InputHash`, FNV-1a de
  64 bits sobre pacote 2027 + treino 2026 + corte + captura de xG).
- `generatedAt` = `2026-12-27T00:00:00Z` (data de captura do pacote 2027,
  atualizada pela reedição da tabela básica em 22/12 — mesmo conteúdo),
  nunca o relógio: duas execuções reais de 500 mil simulações produziram o
  mesmo sha256 (`175f01cf…`, verificado por `cmp`/sha256 após `--out` avulso;
  a geração anterior, pacote coletado em 2026-12-23, era `f36f2a03…` com
  `inputHash` `ac952f732d45858f`).
- O cliente valida forma com `parseProjectionsSnapshotEntry` e hash com
  `computeProjection2027InputHash`; divergência cai no Web Worker
  (`{ type: 'run', season: 2027 }`), que roda o mesmo motor.
- Testes focados: `src/projection2027.test.ts`,
  `scripts/generate-projections-2027.test.mjs`,
  `src/Projection2027Section.test.tsx`, além de `src/Calendar2027.test.tsx`.

## Verificações de gate desta rodada

| Verificação | Resultado |
|---|---|
| `npm test` (suíte completa) | **68 arquivos, 791 testes passam** |
| `GITHUB_PAGES=true npm run build` | ok (`tsc -b` + Vite, worker `projection.worker-*.js` emitido) |
| `npm run smoke:pages` | ok — assets, favicon e worker resolvem sob `/brasileirao-2026/`, `404.html` presente |
| Testes focados Q1 | `src/projection2027.test.ts`, `scripts/generate-projections-2027.test.mjs`, `src/Projection2027Section.test.tsx`, `src/Calendar2027.test.tsx`: verdes |
| Artefato real (500k) | válido no parser de snapshot, `inputHash` confere, somas G-6 (1/6/4/6/4) e G-9 (9/6/4) exatas; duas gerações idênticas byte a byte |
| UI claro/escuro 1440/360 | conferido em Chromium headless (1440×4200 e 360×5200, claro e `--force-dark-mode`): tabela completa no desktop, sem overflow da página no mobile, aviso de janela provisória e legenda de deslize visíveis; primeira coluna fixa e contêiner rolável a 360 px |
| `data/` | intacto (nenhum arquivo modificado) |

## Custo e consumo (orçamento US$5 OpenCode Go)

A implementação foi executada pela sessão Hermes `dev-pessoal`
(`modelo opencode-go/deepseek-v4.1-flash` #high), **sem abrir sessão
OpenCode-CLI/admissão** nesta rodada. Consumo medido na base da sessão Hermes
(`session_model_usage`) em 2026-12-27T02:26Z, medição parcial (sessão ainda
aberta no fechamento do relatório; duração decorrida ≈ 1.682 s):

| Métrica | Valor |
|---|---:|
| Chamadas de API | 78 |
| input | 237.006 |
| output | 95.012 |
| reasoning | 46.432 |
| cache read | 15.707.136 |
| cache write | 0 |
| custo estimado/atual | US$ 0,00 |

O plano Go não cobra por requisição (`estimated_cost_usd = 0`,
`actual_cost_usd = 0`); o teto de **US$ 5,00** da rodada não foi atingido nem
debitado. Nenhuma retentativa de provedor, fallback ou subagente OpenCode foi
usado.

## Limitações

- As probabilidades são condicionais ao calendário provisório e ao modelo
  congelado em 2026; lesões, janela de transferências, técnico e mudança de
  regulamento não são simulados.
- O blend xG de 0,15 segue o peso de produção (revisão planejada em 2027, com
  duas temporadas de xG); promovidos sem xG 2026 ficam fora do blend.
- O backtest publicado no artefato 2027 valida 2012–2025 + 2026; não existe
  ainda avaliação walk-forward de acertos da própria temporada 2027.
