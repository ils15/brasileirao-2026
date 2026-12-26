import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { HeroSection } from './HeroSection'
import { buildLeaderForm } from './leaderForm'
import { currentClubs } from './projectionData'
import { standings } from './data'
import { renderWithRouter as render } from './test-utils'

const RESULT_LABEL = { V: 'vitória', E: 'empate', D: 'derrota' } as const

describe('HeroSection', () => {
  it('mostra chips dos últimos 5 e sparkline derivados de buildLeaderForm', () => {
    render(<HeroSection leader={standings[0]!} />)

    const leaderClub = currentClubs.find((club) => club.club === standings[0]!.club) ?? currentClubs[0]!
    const form = buildLeaderForm(leaderClub.id)

    expect(screen.getByText('ÚLTIMOS 5')).toBeInTheDocument()

    const chips = screen.getByRole('list', { name: new RegExp(`Últimos ${form.recent.length} jogos do líder`) })
    expect(chips.querySelectorAll('.leader-form-chip')).toHaveLength(form.recent.length)
    expect(form.recent.length).toBeLessThanOrEqual(5)

    for (const match of form.recent) {
      const expectedLabel = `Rodada ${match.round}: ${RESULT_LABEL[match.result]}, ${match.points} ${match.points === 1 ? 'ponto' : 'pontos'}`
      const chip = screen.getByLabelText(expectedLabel)
      expect(chip).toHaveTextContent(match.result)
      expect(chip.className).toContain(`leader-form-chip--${match.result.toLowerCase()}`)
    }

    const finalPoints = form.byRound[form.byRound.length - 1]!.cumulative
    const sparkline = screen.getByRole('img', {
      name: `Pontos acumulados do líder por rodada: ${finalPoints} pontos ao fim de ${form.byRound.length} rodadas`,
    })
    expect(sparkline.tagName.toLowerCase()).toBe('svg')
    expect(sparkline.querySelector('polyline')?.getAttribute('points')?.trim().split(/\s+/)).toHaveLength(form.byRound.length)
  })
})
