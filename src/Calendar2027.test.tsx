import { renderWithRouter as render } from './test-utils'
import { screen, fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Calendar2027 from './Calendar2027';
import { buildCalendarSummary } from './calendarSummary';
import { clubs2027, fixtures2027 } from './seasons';

const name = (code: string) => clubs2027[code] ?? code;

describe('Calendar2027', () => {
  it('mostra o resumo derivado: próxima janela, rodadas e total por mês', () => {
    const { container } = render(<Calendar2027 />);
    const summary = buildCalendarSummary(fixtures2027);
    const strip = container.querySelector('.br27-summary');

    expect(strip).not.toBeNull();
    expect(summary.nextWindow).not.toBeNull();
    expect(strip!.textContent).toContain(`(rodada ${summary.nextWindow!.round})`);
    // Início/fim formatados a partir da menor data de início das fixtures.
    const format = (iso: string) => {
      const [year, month, day] = iso.split('-').map(Number);
      return new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(Date.UTC(year!, month! - 1, day!)));
    };
    expect(strip!.textContent).toContain(format(summary.nextWindow!.start));
    expect(strip!.textContent).toContain(format(summary.nextWindow!.end));
    expect(strip!.textContent).toContain(`${summary.roundCount} rodadas · ${summary.matchesPerRound} jogos por rodada`);

    const bars = screen.getByRole('img', {
      name: `Jogos por mês: ${summary.byMonth.map((month) => `${month.label} ${month.count}`).join(', ')}`,
    });
    expect(bars).toBeInTheDocument();
    expect(summary.byMonth.reduce((sum, month) => sum + month.count, 0)).toBe(summary.totalMatches);
    expect(summary.totalMatches).toBe(fixtures2027.length);
  });


  it('mostra estado vazio e omite os meses quando não há jogos', () => {
    render(<Calendar2027 fixtures={[]} />);

    const status = screen.getByText('Nenhum jogo para este filtro').closest('.empty-state-card');
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveTextContent(
      'Ajuste a rodada ou selecione “Todos” em Clube para ver os 380 jogos da tabela básica 2027.',
    );
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.queryByRole('img', { name: /Jogos por mês/ })).not.toBeInTheDocument();
  });

  it('seleciona outra rodada e filtra um clube em todas as rodadas', () => {
    render(<Calendar2027 />);

    expect(screen.getByRole('heading', { name: 'Rodada 1' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Rodada'), { target: { value: '2' } });
    expect(screen.getByRole('heading', { name: 'Rodada 2' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Rodada 1' })).not.toBeInTheDocument();

    const club = fixtures2027[0].home;
    const expected = fixtures2027.filter((m) => m.home === club || m.away === club);

    fireEvent.change(screen.getByLabelText('Clube'), { target: { value: club } });

    expect(screen.getByLabelText('Rodada')).toHaveValue('all');
    expect(screen.getAllByRole('listitem')).toHaveLength(expected.length);
    for (const match of expected) {
      expect(screen.getByText(`${name(match.home)} × ${name(match.away)}`)).toBeInTheDocument();
    }
  });
});
