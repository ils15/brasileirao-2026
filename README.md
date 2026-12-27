# painel-brasileirao

Painel analítico e preditivo do Campeonato Brasileiro Série A: a **temporada corrente é 2027** (pré-temporada — calendário da tabela básica CBF, projeções Monte Carlo, elencos, estatísticas e comparação de jogadores) e a **temporada 2026 encerrada fica no arquivo histórico** em `/2026`.

[![CI](https://github.com/ils15/painel-brasileirao/actions/workflows/pages.yml/badge.svg)](https://github.com/ils15/painel-brasileirao/actions/workflows/pages.yml)
[![Demo](https://img.shields.io/badge/demo-online-brightgreen)](https://ils15.github.io/painel-brasileirao/)
[![Licença](https://img.shields.io/badge/licen%C3%A7a-MIT-green)](LICENSE)
![Node](https://img.shields.io/badge/Node-24-339933?logo=node.js&logoColor=white)

## O que é

Aplicação 100% client-side (React + TypeScript + Vite) com dados estáticos versionados no próprio repositório — não há backend nem chamadas de API em tempo de execução. A rota raiz `/` abre o painel **"O Brasileirão 2027 em números"** (pré-temporada, com base 2026 e histórico desde 2012), organizado em seis abas:

- **Visão Geral** — KPIs da pré-temporada, tabela projetada 2027, calendário e os 20 clubes
- **Tabelas & Análises** — estado "sem jogos em 2027 ainda", tabela projetada e classificação final 2026 como base do modelo
- **Jogos & Calendário** — as 380 partidas da tabela básica CBF 2027 com filtros de rodada e clube (datas são janelas provisórias)
- **Jogadores & Comparador** — elencos dos 20 clubes, estatísticas 2026 (Série A + Série B), ficha com mapas de calor/chutes e comparador mano a mano
- **Projeções & Cenários** — 500.000 simulações Monte Carlo em Web Worker (título, Libertadores, Sul-Americana e rebaixamento), cenários G-5…G-9
- **Metodologia & Auditoria** — método da pré-temporada 2027, promovidos/prior e auditoria dos dados de 2027

A temporada **2026 encerrada** continua consultável no arquivo histórico em `/2026`: classificação final, artilharia, recortes, confrontos, projeções/simulador e auditoria completos (o corte analítico de 2026 e o instante vigente de cada fonte aparecem na aba **Metodologia & Auditoria** do arquivo e em `docs/atualizacoes.md`, o log gerado a cada coleta). Nada de resultado 2027 é fabricado: o que é projeção ou base 2026 aparece rotulado nas próprias abas.

Detalhes do modelo em [docs/metodologia.md](docs/metodologia.md) e [docs/projecoes-2027.md](docs/projecoes-2027.md); painel 2027 em [docs/painel-2027.md](docs/painel-2027.md); elencos e jogadores em [docs/elencos-2027.md](docs/elencos-2027.md). Demais documentação: [auditoria de cálculos](docs/auditoria-calculos.md), [dicionário de dados](docs/dicionario-dados.md), [log de atualizações](docs/atualizacoes.md) e [histórico 2003–2011](docs/historico-2003-2011.md).

## Demo

https://ils15.github.io/painel-brasileirao/

Publicado pelo workflow `.github/workflows/pages.yml` a cada push em `main`; o
commit do atualizador automático é publicado por `update-data.yml`. Ambos usam o
mesmo build/deploy reutilizável, `.github/workflows/_pages-build-deploy.yml`.

## Instalação

Requer Node 24 (versão usada no CI) e npm.

```bash
git clone https://github.com/ils15/painel-brasileirao.git
cd painel-brasileirao
npm ci
```

## Uso

```bash
npm run dev          # servidor de desenvolvimento em http://localhost:5173/
npm run build        # tsc -b && vite build
npm run preview      # serve a build local
npm test             # vitest run
npm run test:watch   # vitest em modo watch
npm run smoke:pages  # valida caminhos de assets do build do GitHub Pages
```

Pipeline de dados:

```bash
npm run pack:history       # reconstrói src/historicalSeasons.ts (OpenFootball + Football-Data)
npm run crosscheck         # valida o histórico 2003–2011 contra a Wikipédia
npm run update:data        # atualiza snapshots de placares e reexecuta a conciliação
npm run collect:2027       # confere a Tabela Básica 2027 no CMS da CBF (SHA-256 do PDF)
npm run projections:2027   # regenera public/projecoes-2027.json (500 mil simulações)
npm run collect:squads     # coleta elencos/estatísticas/mapas do FotMob (~537 MB, manual)
```

Para build idêntico ao do Pages (base `/painel-brasileirao/`):

```bash
GITHUB_PAGES=true npm run build && npm run smoke:pages
```

Hooks de commit opcionais (rodam o gate condicional por caminho: `test:data` para
commits só de dados, suíte completa + build do Pages para o resto):

```bash
node scripts/install-hooks.mjs
```

## Estrutura

```
src/                 # aplicação React + TypeScript
  matchModel.ts      # lambdas Poisson, encolhimento e blend xG
  projection.ts      # simulação Monte Carlo
  projection.worker.ts
  projectionConfig.ts  # constantes (500k simulações, semente, zonas)
scripts/             # pipeline, auditoria e empacotamento de dados
data/                # snapshots brutos e corroboração Wikipédia
docs/                # documentação técnica
```

## Licença

- **Código-fonte** (`src/`, `scripts/`, configuração, `docs/`): [MIT](LICENSE).
- **Snapshots OpenFootball** (`data/source-snapshots/openfootball-br-2003-2011/`): [CC0-1.0](data/source-snapshots/openfootball-br-2003-2011/LICENSE.md).
- **Corroboração Wikipédia** (`data/corroboration/wikipedia/`): [CC-BY-SA-4.0](https://creativecommons.org/licenses/by-sa/4.0/).

Detalhamento por diretório em [NOTICE](NOTICE).
