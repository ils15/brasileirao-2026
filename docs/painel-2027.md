# Painel "Brasileirão 2027 em números" (V1)

Relatório da rodada V1 do pivô para a Série A 2027: a rota `/` passa a ser o
painel principal da temporada corrente (2027), com paridade de experiência em
relação ao painel 2026 e as novidades da rodada S1 (jogadores, estatísticas,
mapas e comparador). A temporada 2026 encerrada vira **arquivo histórico**
consultável em `/2026`. Sem push e sem merge; `data/` intacto.

- Base: worktree `br27-v2` (`feat/br27-v2`, sobre `069ff3c`).
- Data da rodada: 2026-12-27 (Brasília).

## 1. Decisões de arquitetura

1. **Raiz = temporada corrente, arquivo por prefixo.** `src/navigation.ts`
   passou a declarar duas listas de rotas (`CURRENT_ROUTES` para 2027 e
   `ARCHIVE_ROUTES` para 2026 sob `/2026`) e `resolveRoute(pathname)` devolve
   `{ season, route }`. A rota raiz `/` e as demais rotas sem prefixo são 2027;
   `/2026` e `/2026/...` são o arquivo. `App` monta `Painel2027` (síncrono na
   rota corrente) ou `Archive2026` (lazy, para não pesar o boot de 2027).
2. **Marca genérica "Painel Brasileirão".** `index.html`, `manifest.webmanifest`,
   `seasonHead.ts`, `ShareButton` e os cabeçalhos/rodapés passam a usar a marca
   genérica `Painel Brasileirão`: `HEAD_2027` = "Painel Brasileirão — Série A
   2027 em números" (default estático) e `HEAD_2026` = "Painel Brasileirão —
   Arquivo Série A 2026". O pill do header alterna `TEMPORADA 2027` /
   `ARQUIVO 2026` e o subtítulo da marca alterna `SÉRIE A · 2027` /
   `ARQUIVO · 2026`.
3. **Paridade pelo shell 2026.** O painel 2027 usa os mesmos componentes visuais
   do 2026 (`site-header`, hero, `kpi-strip`, `panel`, `section-heading`,
   `table-scroll`, `ZoneLegend`, `clean-disclosure`, `AsyncStatus`,
   `EmptyState`, rodapé) em claro/escuro. O escopo de tokens `.br27-scope` foi
   adicionado para os componentes 2027 herdados (calendário e projeções) dentro
   do shell, sem duplicar tokens de tema.
4. **Projeção 2027 compartilhada.** O carregamento de `projecoes-2027.json` /
   worker 2027 saiu de `Projection2027Section` para `Projection2027Context`
   (`Projection2027Provider`). Início, Tabelas e Projeções consomem o mesmo
   resultado e o mesmo cenário G-5…G-9 (um fetch/worker); a seção isolada cria o
   próprio provedor (testes e uso avulso seguem funcionando). Trocar cenário
   continua sendo derivação pura em `useMemo`.
5. **Pré-temporada sem fabricar resultado.** Nenhum placar, classificação real
   ou artilharia de 2027 é exibido como fato: a tabela de "classificação" é a
   **tabela projetada** (ordenada por pontos esperados, com legenda de zonas e
   selo `Promovido`), sempre rotulada como projeção; Tabelas abre com o estado
   "Sem jogos em 2027 ainda" e mostra a classificação final 2026 em cartão
   separado ("Base do modelo · temporada encerrada"); a faixa de fonte declara
   janelas provisórias e 0 resultados.
6. **Cortes de peso preservados.** `src/serieA2027.ts` isola o pacote 2027
   (clubes, fixtures, metadados e validação) sem importar histórico; Jogadores
   (`ElencosTab`), Projeções, Metodologia, Tabelas, Jogos e o arquivo 2026 são
   chunks lazy. `playerMaps2027` continua em chunk próprio fora do boot.

## 2. Rotas e abas

| Rota | Aba 2027 | Conteúdo |
|---|---|---|
| `/` | Visão Geral (Início) | Hero "O Brasileirão 2027 em números.", KPIs (20 clubes, 380 jogos/38 rodadas, vagas de Libertadores do cenário ativo, 0/380 jogos disputados), tabela projetada, recorte do calendário (resumo + Rodada 1), 20 clubes com filtro Todos/Promovidos/Presentes em 2026 |
| `/classificacoes` | Tabelas & Análises | Estado "Sem jogos em 2027 ainda", tabela projetada (compartilhada) e classificação final 2026 como base do modelo |
| `/jogos` | Jogos & Calendário | Calendário 2027 (380 jogos da tabela básica CBF, filtros de rodada e clube, resumo derivado, aviso de janela provisória) |
| `/elencos` | Jogadores & Comparador | `ElencosTab` da S1 (elencos, ficha com mapas, comparador mano a mano) |
| `/projecoes` | Projeções & Cenários | `Projection2027Section` (probabilidades por clube, cenários G-5…G-9, proveniência) |
| `/metodologia` | Metodologia & Auditoria | Método da pré-temporada 2027, promovidos/prior, auditoria do pacote 2027 e link para a metodologia 2026 no arquivo |
| `/2026` (+ abas) | Arquivo 2026 | Painel 2026 completo preservado (Visão Geral, Classificações, Jogos, Elencos, Projeções, Metodologia) com aviso de arquivo e link "Painel 2027" |

Âncoras legadas da versão de hash (`#estatisticas`, `#simulador`, `#dados`…)
redirecionam para a rota equivalente do arquivo 2026.

## 3. Arquivos

Novos: `src/Painel2027.tsx`, `src/Inicio2027.tsx`, `src/Hero2027.tsx`,
`src/Tabelas2027.tsx`, `src/Jogos2027Tab.tsx`, `src/Projecoes2027Tab.tsx`,
`src/Metodologia2027Tab.tsx`, `src/Projection2027Context.tsx`,
`src/Projection2027Standings.tsx`, `src/ClubMark2027.tsx`,
`src/clubs2027View.ts`, `src/serieA2027.ts`, `src/Archive2026.tsx`,
`src/Archive2026.test.tsx`.

Alterados: `src/App.tsx` (raiz por temporada + redirect de âncoras legadas),
`src/main.tsx` (sempre `<App/>`), `src/navigation.ts` (duas temporadas),
`src/AppHeader.tsx` / `src/MobileNav.tsx` (temporada), `src/Calendar2027.tsx`
(corpo da aba Jogos), `src/Projection2027Section.tsx` (consome o contexto),
`src/calendarSummary.ts` (janela formatada + import leve), `src/seasons.ts`
(re-exporta `serieA2027`), `src/ShareButton.tsx`, `src/seasonHead.ts`,
`index.html`, `public/manifest.webmanifest`, `src/styles.css`,
`src/App.test.tsx`, `src/ShareButton.test.tsx`, `scripts/html-head.test.mjs`,
`docs/ui/conventions.md`, `docs/metodologia.md`, `README.md`.

## 4. Testes e gates

| Verificação | Resultado |
|---|---|
| `npm test` (suíte completa) | **79 arquivos, 856 testes passam** |
| `GITHUB_PAGES=true npm run build` | ok (`tsc -b` + Vite; worker e `404.html` emitidos) |
| `npm run smoke:pages` | ok — assets, favicon, worker e `404.html` sob `/painel-brasileirao/` |
| `data/` | intacto (nenhum arquivo modificado) |
| Contraste/CSS/data sentinels | `scripts/contrast.test.mjs`, `css-guards.test.mjs`, `data-assertions.test.mjs`, `docs-drift.test.mjs`, `release-consistency.test.mjs` verdes |
| Visual | Chromium headless 1440/360, claro/escuro: Início, Tabelas, Jogos, Projeções, Metodologia, Jogadores e arquivo 2026 conferidos; `scrollWidth - clientWidth = 0` em todas as rotas |

Cobertura nova em `src/App.test.tsx`: head 2027, marca "PAINEL BRASILEIRÃO",
hero "O Brasileirão 2027 em números.", KPIs, seis abas 2027 (header e barra
inferior), tabela projetada rotulada como projeção (20 clubes + 4 promovidos),
filtro de clubes, estado "Sem jogos em 2027 ainda" + base 2026 em Tabelas,
proveniência e troca de cenário em Projeções, auditoria/promovidos em
Metodologia, ida e volta ao arquivo 2026 e redirecionamento de âncora legada.
`src/Archive2026.test.tsx` preserva a suíte 2026 sob `/2026`.

## 5. Limitações conhecidas

- **2027 é pré-temporada**: não há classificação real, últimos jogos, mando,
  turno/returno, sequências nem artilharia de 2027; a tabela projetada e a
  base 2026 estão rotuladas como tal.
- **Datas provisórias**: as datas da tabela básica CBF 2027 são janelas não
  confirmadas; tabela detalhada (horários/estádios) ainda não publicada.
- **Escudos dos promovidos**: Fortaleza, Juventude, Novorizontino e Vila Nova
  não têm ID ESPN no pacote 2026 e usam o fallback de iniciais (igual ao
  fallback do `TeamBadge` 2026).
- **Simulador interativo** continua exclusivo do arquivo 2026; a pré-temporada
  2027 não tem resultados para modular.
- `AGENTS.md` e `scripts/AGENTS.md` não foram atualizados (proteção de arquivo
  de instrução, mesma pendência registrada na S1).
