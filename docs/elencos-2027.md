# Elencos, estatísticas de jogadores e comparador mano a mano (S1 · BR 2027)

Relatório da rodada S1: viabilidade, coleta real, tamanho/custo, pipeline,
módulos gerados, UI e limitações dos dados de **elencos dos 20 clubes da
Série A 2027**, **estatísticas de jogadores da temporada 2026** (Série A e
Série B) e **mapas de calor/chutes** para o comparador mano a mano.

- Base: worktree `br27-v2` (`feat/br27-v2`, main `2af0cfa`).
- Data da coleta real: 2026-12-27 (Brasília; `collectedAt` UTC em
  `SQUADS_SOURCE` = `2026-12-27T20:03:54.709Z`).
- Sem push e sem merge.

## 1. Diagnóstico de viabilidade (pergunta 1 da missão)

**Veredito: viável — completo para os 20 clubes.** A abordagem do
`ils15/analises_fut` se confirma: o FotMob entrega os dados em
`script#__NEXT_DATA__` (hoje o payload vem em `props.pageProps.fallback`) e,
além da página do jogador, expõe **arquivos públicos de estatística por liga
e temporada** em `data.fotmob.com/stats/<liga>/season/<seasonId>/<métrica>.json`,
o que permite montar a estatística de todos os jogadores sem abrir 1.500
páginas.

| Fonte | O que dá | Tamanho por requisição |
|---|---|---|
| Página do clube `fotmob.com/en-GB/teams/<id>/<slug>` | elenco atual (posição, camisa, idade, nacionalidade, altura), ids do jogador e temporadas de liga (`stats.tournamentSeasons`) | ~1,0–1,4 MB de HTML; ~7–12 KB extraídos |
| Arquivo de estatística `data.fotmob.com/stats/<liga>/season/<seasonId>/<métrica>.json` | ranking completo da liga por métrica, com jogos/minutos por jogador | 40–339 KB (JSON) |
| Página do jogador `fotmob.com/en-GB/players/<id>/<slug>` | `firstSeasonStats.heatmap.coordinates` (milhares de pontos) e `firstSeasonStats.shotmap` (x, y, xG, desfecho, dentro da área, tipo de chute) + `statsSection` | ~0,9–1,4 MB de HTML; ~30–40 KB do bloco de mapas |

Detalhes verificados em 2026-12-27:

- **Sem 403 neste ambiente**: as páginas respondem 200 a um GET com
  `User-Agent` de navegador (o `analises_fut` registrou 403 em 17/12; a
  abordagem continua a mesma — ler o HTML e o `__NEXT_DATA__`, uma requisição
  por página, sem paralelismo agressivo). O coletor usa `fetch` nativo do Node
  com `User-Agent` de Chromium, timeout de 40 s e até 2 retentativas.
- **Elenco atual**: 20 páginas de clube → 780 jogadores (27 a 53 por clube;
  goleiros 79, defensores 242, meias 245, atacantes 214). O grupo `coach` é
  descartado.
- **Estatísticas 2026**: liga 268 (Série A, `seasonId` `1000000388`) e liga
  8814 (Série B, `seasonId` `1000000394`), descobertos nas próprias páginas de
  clube (`tournamentSeasons`), não chutados. Sete métricas por liga:
  `mins_played` (jogos + minutos), `goals`, `goal_assist`, `yellow_card`,
  `red_card`, `expected_goals`, `expected_assists`. Cobertura: 749 jogadores
  na Série A 2026 + 726 na Série B 2026; **608 dos 780 jogadores dos elencos
  2027** têm registro numa das duas (os outros 172 são novos contratados/base
  que não entraram em campo em nenhuma das ligas em 2026).
- **Por que Série B**: em 2026 os quatro clubes que subiram (Fortaleza,
  Juventude, Novorizontino, Vila Nova) disputaram a Série B; sem esses
  arquivos eles ficariam sem estatística. O módulo registra `league: 'A' | 'B'`
  por jogador.
- **Mapas**: 603 dos 608 jogadores com estatística têm `firstSeasonStats`
  (10.039 chutes; 512.181 pontos de calor no total). Cinco jogadores
  (Rodinei, Bruno Duarte, Gabriel Pereira, Anthony Valencia, Pedro Lima) têm
  `statSeasons` com o rótulo `2026/2027` e o bloco de mapas não foi
  reconhecido como 2026; ficam com estatística e sem mapa, com aviso no
  coletor.
- **2027**: ainda **não existe** estatística publicada (pré-temporada; o
  `tournamentSeasons` das páginas não lista `Série A 2027`). O coletor já
  resolve o `seasonId` de qualquer ano por esses metadados, guarda snapshots
  por temporada (`stats-*-<ano>-*.json`, `player-maps-<ano>.json`) e o módulo
  sai com `seasons: ["2026"]`; quando o FotMob publicar 2027, `npm run
  collect:squads` passa a gravar `"2027"` e a UI mostra o seletor de
  temporada (`?temporada=2027`). O comparador usa a temporada selecionada
  (2026 hoje; 2027 quando houver).

### Custo e tamanho medidos (execução real de 2026-12-27)

| item | valor |
|---|---|
| requisições HTTP | 642 (20 times + 14 arquivos de estatística + 608 páginas de jogador) |
| bytes baixados | 563.132.796 B ≈ **537 MB** (79% são páginas de jogador) |
| tempo de parede | 150 s (~2,5 min) com concorrência 3 e pausa de 120 ms por página |
| falhas | 0 páginas (`playerFailures: 0`) |
| snapshots versionados | **3,42 MB** em `data/source-snapshots/fotmob/` (35 arquivos + manifesto): 14 arquivos de estatística = 2,83 MB, mapas = 412 KB, 20 elencos = 179 KB, manifesto = 14 KB |
| módulos gerados | `src/squads2027.ts` = 350,9 KB (gzip 46,0 KB) e `src/playerMaps2027.ts` = 243,8 KB (gzip 74,0 KB) — carregados só na rota lazy `/elencos` |
| custo | nenhuma dependência nova (Node 24+ fetch), nenhum serviço pago; rodada executada localmente |

## 2. Pipeline (pergunta 2 da missão)

- `scripts/collect-squads-2027.mjs` (`npm run collect:squads`):
  - flags: `--dry-run` (coleta e mede sem escrever), `--offline` (só
    snapshots locais; reproduz os módulos byte a byte), `--season=2026,2027`
    (default), `--max-player-pages=N`, `--clubs=…` (parcial, diagnóstico);
  - grava snapshots + `data/source-snapshots/fotmob/manifest.json` (URL,
    `fetchedAt`, SHA-256, bytes, e `htmlSha256`/`htmlBytes` da página
    original para times e jogadores) e regenera os dois módulos;
  - reexecução sem mudança de conteúdo **não reescreve** snapshot nem módulo
    (mesmo `collectedAt`, mesmos bytes); falha de página de jogador é
    tolerada até 2% (acima disso aborta sem escrever nada);
  - modo online nunca publica retrato parcial: se a validação falhar, nada da
    rodada é considerado válido.
- `scripts/lib/fotmob2027.mjs`: parsers e validações puras (extração do
  `__NEXT_DATA__`, elenco, arquivos de estatística, merge por liga, página do
  jogador → grade 10×6 + chutes empacotados, `validateSquads2027`).
- `scripts/lib/squads2027Module.mjs`: renderização determinística dos módulos
  TS (ordem estável, sem relógio).
- `npm run collect:squads` é manual (não entra no cron `update:data`): a
  coleta custa ~2,5 min e 537 MB de download.

### Validação (`validateSquads2027`)

Invariantes que abortam a gravação: 20 clubes exatamente iguais aos de
`data/serie-a-2027.json`; todo clube com elenco e ≥11 jogadores (e ≥1
goleiro); nenhum jogador em dois clubes; estatística com `matches ≥ 1`,
`minutes ≥ 1`, `minutes ≤ matches × 130`, métricas não negativas, liga em
`A|B`; grade do mapa com 60 células somando `heatPoints`; coordenadas de
chute em 0–100 e xG em 0–1000 (milesimal); contagem de chutes do mapa
compatível com `statsSection` (±1).

Cruzamento com o pacote atual:

- **Artilharia ESPN × FotMob**: dos 40 maiores artilheiros de `scorers2026.ts`
  (só clubes presentes em 2027), 29 casam por nome no elenco atual e 28 têm
  gols idênticos; a única diferença é **Hulk (Fluminense): 6 na ESPN × 7 no
  FotMob** — divergência de fonte registrada, não corrigida. Os demais são
  jogadores que já saíram do clube/liga (não estão no elenco atual).
- **Total de gols**: Série A 2026 no FotMob soma 973 gols de jogador; o
  pacote ESPN tem 1.011 gols, 37 contra e 974 atribuídos — diferença de 1 gol
  (mesma ordem de grandeza, coerente com a divergência do Hulk).
- **Minutos/jogos**: `mins_played` do FotMob traz `MatchesPlayed` e
  `MinutesPlayed` por jogador; 4 linhas de cartão da Série A e 2 da Série B
  aparecem sem minutos na base (jogadores que não entraram em campo) e são
  ignoradas com aviso.

### Procedência e hashes

`SQUADS_SOURCE.sha256` (no módulo): `teams` = SHA-256 combinado dos 20
snapshots de clube (`sha256(linhas "arquivo:sha" ordenadas)`), `stats` = idem
para os 14 arquivos de estatística, `maps` = SHA-256 do snapshot de mapas.
`PLAYER_MAPS_SOURCE.sha256` repete o hash dos mapas. Os valores da coleta de
2026-12-27: `teams = 6c1059b0…f894c6`, `stats = fd8fc769…14e0`,
`maps = 0b81cba9…27a60` (valores completos nos módulos e no manifesto).

## 3. UI dentro do BR 2027 (pergunta 3 da missão)

Nova rota **`/elencos`** — “Elencos & Comparador” — no mesmo shell do app
(header desktop, barra inferior mobile, tema claro/escuro, deep links via
`?vista=`, `?clube=`, `?jogador=`, `?a=`, `?b=`, `?temporada=`). É **lazy**
(`React.lazy` em `App.tsx`): nem os módulos nem o chunk entram no boot.

- **Elencos e ficha**: seletor dos 20 clubes, tabela do elenco atual agrupada
  por posição (goleiros, defensores, meio-campistas, atacantes) com camisa,
  posição, idade, jogos, minutos, gols, assistências e cartões da temporada;
  clicar num jogador abre a **ficha** (identidade, nacionalidade, altura,
  nascimento, estatísticas totais e por 90, e os dois mapas no campinho SVG).
- **Mapa de calor**: grade 10×6 sobre o campo (ataque para a direita), célula
  mais escura = mais ações, com legenda texto (“menos/média/mais”) e
  `aria-label` descrevendo o total e a zona dominante.
- **Mapa de chutes**: círculos no campinho com raio proporcional ao xG e cor
  + legenda textual por desfecho (gol, no alvo, bloqueado, para fora); filtro
  “Todos / Dentro da área / Fora da área”; nota com chutes fora da área e de
  cabeça. Cobre “chutes de fora da área” e o “campinho (pitch SVG)” do
  complemento de escopo.
- **Comparador mano a mano**: dois seletores de jogador (agrupados por clube),
  dupla padrão = dois maiores goleadores da temporada, tabela de barras com
  totais e por 90 minutos (jogos, minutos, gols, assistências, participações,
  xG, xA, cartões, gols/assistências/participações/xG/xA por 90 e minutos por
  jogo) com coluna “Vantagem” textual (`A`, `B`, `Empate`, `—`), resumo
  “A lidera X de Y métricas”, e mapas de calor e de chutes dos dois lado a
  lado. Cartões usam “Menos é melhor”; minutos por jogo é neutro.
- **Temporada**: chip “Temporada 2026 · Série A + Série B” quando só há uma;
  vira `<select>` (2026 / 2027) quando o pacote tiver as duas — estatísticas
  do ano anterior e do atual lado a lado pelo seletor.
- Estado vazio explícito: jogador sem estatística na temporada (“Sem
  estatísticas de Série A ou Série B em 2026…”), sem mapa (“Sem mapa de calor
  ou de chutes…”), clube/jogador inexistente e recorte de chutes sem
  resultados — nunca card silencioso.

Arquivos novos de UI: `src/ElencosTab.tsx`, `src/SquadExplorer.tsx`,
`src/PlayerCard.tsx`, `src/PlayerComparator.tsx`, `src/PitchMap.tsx`,
`src/squadAnalytics.ts`; rota em `src/navigation.ts`/`src/App.tsx`; CSS em
`src/styles.css` (bloco “Elencos & Comparador”, tokens de tema existentes:
nenhuma cor literal nova).

## 4. Limitações conhecidas

- **Elenco é foto do dia**: o FotMob reflete o elenco atual; transferências
  posteriores à coleta só aparecem depois de rodar `npm run collect:squads`
  de novo.
- **Estatística 2026 é por liga**: Série A para 16 clubes, Série B para os 4
  promovidos; quem não jogou nenhuma das duas fica sem registro (172
  jogadores de elenco, em geral reforços/base). Um jogador que trocou de clube
  mantém a estatística do clube/liga em que jogou em 2026 (`teamName` no
  módulo).
- **Mapas 2026** cobrem a competição principal do jogador em 2026 (Série A ou
  Série B) — não somam Copa do Brasil/estaduais. 5 jogadores com estatística
  ficaram sem mapa (rótulo `2026/2027` no FotMob).
- **Heatmap**: as coordenadas brutas (centenas de milhares de pontos) são
  agregadas no coletor em grade 10×6; os pontos originais não são
  versionados (o `htmlSha256` de cada página está no snapshot de mapas).
- **xG/xA**: valores do FotMob (Opta); podem divergir de outras fontes.
  Divergência conhecida de gols: Hulk (6 ESPN × 7 FotMob).
- **2027**: sem estatística antes do início do campeonato; o coletor e o
  módulo já suportam a segunda temporada (teste `scripts/collect-squads-2027.test.mjs`
  cobre `["2026","2027"]` com fixture sintética).
- Página de clube/jogador pode mudar de layout (Next.js) — o parser falha
  alto (`fallback sem team-…`, `__NEXT_DATA__ ausente`) em vez de preencher
  com zeros.

## 5. Como reproduzir e atualizar

```bash
npm run collect:squads               # coleta online (20 clubes + 2026 + 2027 quando houver)
npm run collect:squads -- --dry-run  # mede sem escrever
npm run collect:squads -- --offline  # regenera módulos só dos snapshots locais
npx vitest run scripts/lib/fotmob2027.test.mjs scripts/collect-squads-2027.test.mjs src/squads2027.test.ts src/squadAnalytics.test.ts src/ElencosTab.test.tsx
```

Roteiro quando a Série A 2027 começar: rodar `npm run collect:squads`; o
coletor descobre o `seasonId` de 2027 nas páginas dos clubes, baixa os 7
arquivos de estatística, abre as páginas dos jogadores de novo (mapas 2027),
adiciona `"2027"` aos módulos e a UI passa a mostrar o seletor de temporada.
