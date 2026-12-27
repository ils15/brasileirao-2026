# Ingestão de dados reais 2027 (R1)

Relatório da rodada R1 do pivô para a Série A 2027: conferência da Tabela
Básica CBF, sonda da Tabela Detalhada e adaptação do pipeline de dados para a
temporada 2027 (com no-op seguro de pré-temporada).

- Base: `feat/br27-v2` (worktree `br27-v2`), main `94d45ca`.
- Data da rodada: 2026-12-27 (Brasília).
- Sem push e sem merge.
- `data/` alterado apenas em `data/serie-a-2027.json` (metadados de reedição
  documentados abaixo); snapshot bruto idêntico byte a byte.

## 1. Tabela Básica 2027 — reedição CBF de 22/12/2026

A CBF republicou a tabela básica no CMS público (`championship-documents`,
slug `campeonato-brasileiro/serie-a/2027`) em 22/12/2026 20:06 UTC, como
documento **"Complemento de Tabela"**:

- URL nova: `https://stcbfsiteprdimgbrs.blob.core.windows.net/img-site/cdn/Tabela_Basica_Brasileiro_Serie_A_2027_1_f2b73b09d5.pdf`
- URL antiga no pacote: `…/Tabela_Basica_Brasileiro_Serie_A_2027_f920fb0603.pdf`
  (ainda referenciada no HTML da notícia de 19/12, sem o sufixo `_1`).
- Tamanho: 801.607 bytes (idêntico ao snapshot versionado).
- SHA-256: `b5706aefcd4bc7a0fb8cfa47750a74555987db3042bb1e398856c826edddef20`
  — **o mesmo** do PDF antigo e do snapshot
  `data/source-snapshots/cbf-basic-fixtures-2027.pdf` (`cmp` byte a byte).
- Conclusão: é reedição válida do mesmo conteúdo (380 jogos, 20 clubes,
  janelas de datas inalteradas), não uma nova tabela. Nada de confronto ou
  data mudou.

Coleta e registro:

- Novo coletor `scripts/collect-2027-table.mjs` (`npm run collect:2027`)
  consulta o CMS da CBF, baixa o PDF da Tabela Básica, compara o SHA-256 com
  o snapshot versionado e só então atualiza os metadados. Conteúdo diferente
  **falha alto** (não há parser de PDF no projeto; publicar fixtures novas
  exigiria revisão manual) e não escreve nada.
- Execução real em 2026-12-27 gravou em `data/serie-a-2027.json` somente:
  - `url` → nova URL `…_1_f2b73b09d5.pdf`;
  - `collected` → `2026-12-27`.
- Preservados: `sha256` (idêntico), `issued` (`2026-12-19`), `article`,
  `clubs`, as 380 `fixtures` e o snapshot bruto.
- Validação de calendário (`validateScheduleRows`, 380 jogos/20 clubes, pares
  únicos, returno espelhado) e `node scripts/collect-season.mjs --check`
  (`matches:380, fixtures:380, clubs:20`) passam depois da atualização.
- `data/serie-a-2027.json` mudou de sha de arquivo (`305c59c2…`), mas o
  `sha256` de conteúdo do PDF não mudou. Como `collected` entra no
  `computeProjection2027InputHash`, o artefato `public/projecoes-2027.json`
  foi regenerado (500 mil simulações): `inputHash` passou de
  `ac952f732d45858f` para `2ba337e3aefc757b` e o `generatedAt` determinístico
  para `2026-12-27T00:00:00Z`.

## 2. Tabela Detalhada 2027 — ainda não publicada

Verificado em 2026-12-27:

- CMS da CBF (`championship-documents`, slug 2027) lista apenas 3 documentos:
  `REC - Brasileiro Série A 2027` (22/12), `PGA - Brasileiro Série A 2027`
  (22/12) e `Tabela Básica - Brasileirão Série A 2027` (22/12,
  `Complemento de Tabela`). **Não existe documento "Tabela Detalhada"**.
- A página da competição (`/futebol-brasileiro/tabelas/campeonato-brasileiro/serie-a/2027?documento=Tabela%20Detalhada`)
  abre a aba de tabela detalhada, mas todas as partidas exibem
  **Data: Não definido** e **Local: Não definido** (ex.: Ref 001, Rodada 1,
  Fluminense x Mirassol). Data-base e janela de datas são as da tabela
  básica 2027.
- Portanto **nada foi incorporado**: datas, horários e estádios confirmados
  não existem oficialmente ainda.

Caminho preparado para quando a CBF publicar:

1. **Onde checar**:
   - `npm run collect:2027 -- --dry-run` (ou `node scripts/collect-2027-table.mjs --check`)
     — o relatório JSON traz `detailed.published`; hoje `false`.
   - CMS: `https://cms.cbf.com.br/api/championship-documents?filters[slug][$eq]=campeonato-brasileiro/serie-a/2027&populate=*&pagination[pageSize]=100`
     (procurar documento cujo `type`/`title` contenha "Tabela Detalhada").
   - Aba da competição: `https://www.cbf.com.br/futebol-brasileiro/tabelas/campeonato-brasileiro/serie-a/2027?documento=Tabela%20Detalhada`
     — passa a mostrar data/horário/estádio por jogo.
   - Endpoint interno usado pela aba (pistas no chunk da página):
     `https://www.cbf.com.br/api/cbf/jogos/tabela-detalhada/campeonato/<idDaCompeticao>`
     (confirmar o id no HTML/rede antes de automatizar).
2. **Onde guardar**: `data/serie-a-2027-detalhada.json` (constante
   `SEASON_2027_DETAILED_PATH` em `scripts/lib/season2027Table.mjs`), com
   `year: 2027`, `kind: "detailed"`, `url`, `sha256`, `collected` e
   `fixtures: [{ ref, round, home, away, kickoff, stadium }]` — mesmos
   `ref/round/home/away` da tabela básica.
3. **Como validar antes de entrar no app**:
   `validateDetailedTable({ table, detailed })` em
   `scripts/lib/season2027Table.mjs` exige 380 entradas na mesma ordem da
   tabela básica, `kickoff` ISO com fuso explícito
   (`Z` ou `±HH:MM`) e `stadium` não vazio; rejeita divergência de ref,
   rodada, mando, kickoff sem fuso, estádio vazio ou par duplicado.
   Snapshot bruto deve ir para `data/source-snapshots/` com SHA-256 no módulo
   que consumir a tabela detalhada (ainda não existe na UI; o componente
   `Calendar2027` usa as janelas da tabela básica).

## 3. Pipeline adaptado para 2027

### Detecção de temporada ativa

`scripts/lib/seasonCalendar.mjs` (puro):

- `fixtureDateRange` / `resultDateRange` derivam as janelas de datas das
  fixtures 2027 e dos resultados 2026.
- `resolveActiveSeason({ today, seasons })`: antes da 1ª temporada →
  `pre-season`; dentro de uma janela → `in-season`; entre o fim de uma
  temporada e o início da próxima → **próxima temporada, `pre-season`**;
  depois do fim da última janela → `complete`.
- Em 2026-12-27, com 2026 encerrada (último kickoff 2026-12-03) e a tabela
  básica 2027 publicada (primeira janela 2027-01-27), a temporada ativa é
  **2027 em pré-temporada**.
- `scripts/update-data.mjs` resolve a temporada logo após ler o pacote 2026;
  se for 2027, delega para `runSeason2027Update` antes do guard terminal de
  2026, sem tocar nos módulos/log/snapshots de 2026.

### Pré-temporada 2027 = no-op seguro

`scripts/update-data-2027.mjs`, na fase `pre-season`:

- imprime `::notice::PRÉ-TEMPORADA 2027 sem jogos até 2027-01-27; nada a coletar.`;
- **não** faz fetch, não lê/escreve snapshot, não altera módulo, log ou JSON;
- sai com código 0 (com qualquer combinação de `--dry-run`, `--offline`,
  `--force`). O teste de integração roda com preload que lança em qualquer
  `fetch` e confirma arquivos inalterados.

### Temporada 2027 em andamento (caminho exercitado em fixture)

- Calendário: 380 fixtures de `data/serie-a-2027.json`, validadas por
  `validateScheduleRows`.
- Fontes primárias: `football-data-BR.csv` filtrando `Season=2027`
  (fim de exclusão conservador do dia corrente) + scoreboards ESPN por dia
  (`bra.1/scoreboard?dates=AAAAMMDD`), com slug dos 4 clubes promovidos
  adicionado (`fortaleza`, `juventude`, `novorizontino`, `vila-nova`).
- Merge/validação: `mergeResults({ seasonLabel: '2027' })`,
  `computeRemaining`, `validateIntegrity` (380 = disputados + pendentes; par
  fora do calendário aborta sem publicar).
- Módulo gerado: `src/season2027Results.ts`
  (`Season2027Match`, `SEASON_2027_PACK_GENERATED_AT`,
  `SEASON_2027_CUTOFF_UTC/_LOCAL`, `SEASON_2027_SOURCE` com hashes/URLs e
  `season2027Results`), no mesmo formato de `parsePackagedResults`.
- Log público: `docs/atualizacoes-2027.md` (cabeçalho + entradas por
  resultado novo, fechamento 380; executado apenas quando há resultado novo).
- Snapshots: `data/source-snapshots/football-data-BR.csv` e
  `data/source-snapshots/espn-scoreboard-2027-*.json`.
- Gate e commit: `--test` (default `npm run test:data`) antes de
  `git add src/season2027Results.ts data/source-snapshots docs/atualizacoes-2027.md`
  e commit; `--no-commit` e `--dry-run` disponíveis. `--offline` só usa
  snapshots locais.
- Allowlist de dados (`scripts/lib/commitGate.mjs`, `update-data.yml`,
  `update-data.mjs`) inclui `src/season2027Results.ts` e
  `docs/atualizacoes-2027.md`; o teste de workflow compara as listas.
- Em 27/12/2026 nada foi coletado de 2027: o módulo ainda não existe e a
  pré-temporada sai antes de qualquer fetch.

### Fora de escopo/limitações registradas

- Fontes secundárias de 2027 (xG/cartões 365scores e artilharia ESPN) não
  foram ligadas: os módulos atuais são de 2026 (`advancedStats2026.ts`,
  `scorers2026.ts`). Quando houver jogos 2027, precisam de módulos/pré-requisitos
  próprios; o fluxo 2027 hoje atualiza apenas resultados e log.
- `check-data-freshness.mjs` continua lendo apenas os módulos de 2026 e
  reporta `TEMPORADA_ENCERRADA` pela ótica de 2026; adaptar o alarme para a
  temporada ativa fica para a rodada de operação 2027.
- `public/projecoes-2027.json` continua sendo a projeção pré-temporada
  congelada no modelo de 2026; o updater 2027 não regenera projeções durante
  a temporada.
- Captura individual de horários/locais confirmados depende da Tabela
  Detalhada (item 2).

## 4. Testes e verificação

| Verificação | Resultado |
|---|---|
| `npx vitest run scripts/lib/seasonCalendar.test.mjs scripts/lib/season2027Pipeline.test.mjs scripts/lib/season2027Table.test.mjs scripts/collect-2027-table.test.mjs scripts/update-data-2027.test.mjs` | 5 arquivos, 19 testes verdes |
| Testes existentes afetados (`update-data-terminal`, `collect-season`, `dataPipeline`, `commitGate`, `workflow`) | verdes |
| Coletor online real (`npm run collect:2027 -- --today=2026-12-27`) e `--check` | `changed:true` na 1ª; `changed:false` na 2ª; `sha256` preservado; `detailed.published:false` |
| `node scripts/collect-season.mjs --check` | `{matches:380, fixtures:380, clubs:20}` |
| `npm run projections:2027` | 500.000 simulações; `inputHash 2ba337e3aefc757b`; `generatedAt 2026-12-27T00:00:00Z`; `sha256 175f01cf0b70420badd82e7bb8e5dbb7531121e02db7be601e423aad91af6908` |
| Segunda geração 2027 para `--out` avulso + `cmp` | idêntica byte a byte (`175f01cf…`, 150,7 KB) |
| `npm test` (suíte completa) | **73 arquivos, 811 testes passam** |
| `GITHUB_PAGES=true npm run build && npm run smoke:pages` | build ok (`tsc -b` + Vite, worker `projection.worker-*.js`) e smoke ok sob `/brasileirao-2026/` |
| `node scripts/update-data.mjs --dry-run --offline --no-projections --today=2026-12-27` no repo real | `::notice::PRÉ-TEMPORADA 2027 sem jogos até 2027-01-27; nada a coletar.` (sem rede, sem escrita) |
| `git diff` em `data/` | só `data/serie-a-2027.json` (`url`, `collected`); snapshot bruto inalterado |

## 5. Custo e consumo (orçamento US$5 OpenCode)

Execução pela sessão Hermes `dev-pessoal` sem abrir sessão OpenCode-CLI
adicional. Consumo medido na base da sessão Hermes
(`session_model_usage`) em 2026-12-27T11:48Z, medição parcial (sessão ainda
aberta no fechamento do relatório):

| Métrica | Valor |
|---|---:|
| Chamadas de API | 74 |
| input | 199.984 |
| output | 70.726 |
| reasoning | 29.073 |
| cache read | 11.624.704 |
| cache write | 0 |
| custo estimado/atual | US$ 0,00 |

O plano Go não cobra por requisição (`estimated_cost_usd = 0`,
`actual_cost_usd = 0`); o teto de **US$ 5,00** da rodada não foi atingido nem
debitado. Nenhuma retentativa de provedor, fallback ou subagente OpenCode foi
usado.
