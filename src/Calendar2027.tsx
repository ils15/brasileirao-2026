import { useMemo, useState } from 'react';
import { clubs2027, fixtures2027, history2027, source2027 } from './seasons';
import { buildCalendarSummary } from './calendarSummary';
import { EmptyState } from './EmptyState';
import { Projection2027Section } from './Projection2027Section';

function formatWindow(dates: string[]): string {
  if (dates.length === 0) return 'Data pendente';
  const format = (iso: string) => {
    const [year, month, day] = iso.split('-').map(Number);
    if (!year || !month || !day) return iso;
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'UTC',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(Date.UTC(year, month - 1, day)));
  };
  const first = dates[0];
  const last = dates[dates.length - 1];
  if (!first || !last || dates.length === 1) return first ? format(first) : 'Data pendente';
  return `${format(first)} – ${format(last)}`;
}

interface Calendar2027Props {
  fixtures?: typeof fixtures2027;
}

export default function Calendar2027({ fixtures = fixtures2027 }: Calendar2027Props) {
  const [round, setRound] = useState('1');
  const [club, setClub] = useState('all');

  const maxRound = useMemo(
    () => fixtures.reduce((max, match) => Math.max(max, match.round), 0),
    [fixtures],
  );
  const clubOptions = useMemo(
    () =>
      Object.entries(clubs2027).sort((a, b) =>
        a[1].localeCompare(b[1], 'pt-BR'),
      ),
    [],
  );
  const total2026 =
    history2027.find((season) => season.year === 2026)?.matches.length ?? 0;

  const summary = useMemo(() => buildCalendarSummary(fixtures), [fixtures]);
  const maxMonthCount = summary.byMonth.reduce((max, month) => Math.max(max, month.count), 0);

  const grouped = useMemo(() => {
    const filtered = fixtures.filter((match) => {
      const inRound = round === 'all' || match.round === Number(round);
      const inClub =
        club === 'all' || match.home === club || match.away === club;
      return inRound && inClub;
    });
    const byRound = new Map<number, typeof filtered>();
    for (const match of filtered) {
      const list = byRound.get(match.round) ?? [];
      list.push(match);
      byRound.set(match.round, list);
    }
    return [...byRound.entries()].sort((a, b) => a[0] - b[0]);
  }, [round, club, fixtures]);

  const clubName = (code: string) => clubs2027[code] ?? code;

  return (
    <main className="br27">
      <header className="br27-hero">
        <p className="br27-eyebrow">CBF · Tabela básica</p>
        <h1>Brasileirão Série A 2027</h1>
        <p>
          {Object.keys(clubs2027).length} clubes · {fixtures.length} jogos
        </p>
        <p>
          <a href={source2027} target="_blank" rel="noreferrer">
            Fonte: CBF
          </a>{' '}
          · <a href="?temporada=2026">Arquivo 2026 ({total2026} jogos)</a>
        </p>
      </header>

      <div className="br27-summary">
        <div className="br27-summary-copy">
          <p>
            <strong>Próxima janela:</strong>{' '}
            {summary.nextWindow
              ? `${formatWindow([summary.nextWindow.start, summary.nextWindow.end])} (rodada ${summary.nextWindow.round})`
              : 'Data pendente'}
          </p>
          <p>
            {summary.roundCount} rodadas · {summary.matchesPerRound} jogos por rodada
          </p>
        </div>
        {summary.byMonth.length > 0 && (
          <div className="br27-months">
            <p className="br27-months-title">Jogos por mês</p>
            <div
              className="br27-months-bars"
              role="img"
              aria-label={`Jogos por mês: ${summary.byMonth.map((month) => `${month.label} ${month.count}`).join(', ')}`}
            >
              {summary.byMonth.map((month) => (
                <span className="br27-month" key={month.month}>
                  <span className="br27-month-bar" aria-hidden="true">
                    <span
                      className="br27-month-fill"
                      style={{ height: `${maxMonthCount > 0 ? Math.round((month.count / maxMonthCount) * 100) : 0}%` }}
                    />
                  </span>
                  <span className="br27-month-label" aria-hidden="true">{month.label} {month.count}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <p className="br27-notice">
        Tabela básica: as datas são janelas não confirmadas e os horários e
        locais ainda estão pendentes.
      </p>

      <form
        className="br27-filters"
        onSubmit={(event) => event.preventDefault()}
      >
        <label htmlFor="br27-round">
          Rodada
          <select
            id="br27-round"
            value={round}
            onChange={(event) => setRound(event.target.value)}
          >
            <option value="all">Todas</option>
            {Array.from({ length: maxRound }, (_, index) => {
              const value = index + 1;
              return (
                <option key={value} value={value}>
                  {value}
                </option>
              );
            })}
          </select>
        </label>
        <label htmlFor="br27-club">
          Clube
          <select
            id="br27-club"
            value={club}
            onChange={(event) => {
              setClub(event.target.value);
              setRound('all');
            }}
          >
            <option value="all">Todos</option>
            {clubOptions.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </form>

      {grouped.length === 0 ? (
        <EmptyState
          title="Nenhum jogo para este filtro"
          description="Ajuste a rodada ou selecione “Todos” em Clube para ver os 380 jogos da tabela básica 2027."
        />
      ) : (
        grouped.map(([roundNumber, matches]) => (
          <section className="br27-round" key={roundNumber} aria-labelledby={`br27-r${roundNumber}`}>
            <h2 id={`br27-r${roundNumber}`}>Rodada {roundNumber}</h2>
            <ul>
              {matches.map((match) => (
                <li className="br27-match" key={match.ref}>
                  <strong>
                    {clubName(match.home)} × {clubName(match.away)}
                  </strong>
                  <span>
                    {formatWindow(match.dates)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      <Projection2027Section />
    </main>
  );
}
