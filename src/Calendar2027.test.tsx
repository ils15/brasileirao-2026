import { renderWithRouter as render } from './test-utils'
import { screen, fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Calendar2027 from './Calendar2027';
import { clubs2027, fixtures2027 } from './seasons';

const name = (code: string) => clubs2027[code] ?? code;

describe('Calendar2027', () => {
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
