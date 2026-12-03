// Empacotado automaticamente por scripts/update-data.mjs; agregado reconciliado com os resultados.
export interface ProjectionClub {
  id: string
  club: string
  initials: string
  position: number
  points: number
  played: number
  wins: number
  draws: number
  losses: number
  goalsFor: number
  goalsAgainst: number
}

export interface RemainingFixture {
  round: string
  home: string
  away: string
  cbfRef: string
}

export const currentClubs: ProjectionClub[] = [
  { id: 'flamengo', club: 'Flamengo', initials: 'FLA', position: 1, points: 82, played: 38, wins: 24, draws: 10, losses: 4, goalsFor: 76, goalsAgainst: 33 },
  { id: 'palmeiras', club: 'Palmeiras', initials: 'PAL', position: 2, points: 75, played: 38, wins: 21, draws: 12, losses: 5, goalsFor: 65, goalsAgainst: 30 },
  { id: 'cruzeiro', club: 'Cruzeiro', initials: 'CRU', position: 3, points: 72, played: 38, wins: 22, draws: 6, losses: 10, goalsFor: 63, goalsAgainst: 52 },
  { id: 'fluminense', club: 'Fluminense', initials: 'FLU', position: 4, points: 63, played: 38, wins: 18, draws: 9, losses: 11, goalsFor: 58, goalsAgainst: 45 },
  { id: 'bahia', club: 'Bahia', initials: 'BAH', position: 5, points: 60, played: 38, wins: 16, draws: 12, losses: 10, goalsFor: 54, goalsAgainst: 48 },
  { id: 'athletico-pr', club: 'Athletico Paranaense', initials: 'CAP', position: 6, points: 58, played: 38, wins: 16, draws: 10, losses: 12, goalsFor: 57, goalsAgainst: 51 },
  { id: 'santos', club: 'Santos FC', initials: 'SAN', position: 7, points: 56, played: 38, wins: 15, draws: 11, losses: 12, goalsFor: 58, goalsAgainst: 53 },
  { id: 'bragantino', club: 'Red Bull Bragantino', initials: 'RBB', position: 8, points: 53, played: 38, wins: 15, draws: 8, losses: 15, goalsFor: 48, goalsAgainst: 43 },
  { id: 'vasco', club: 'Vasco da Gama SAF', initials: 'VAS', position: 9, points: 53, played: 38, wins: 15, draws: 8, losses: 15, goalsFor: 52, goalsAgainst: 52 },
  { id: 'atletico-mg', club: 'Atlético Mineiro', initials: 'CAM', position: 10, points: 52, played: 38, wins: 14, draws: 10, losses: 14, goalsFor: 46, goalsAgainst: 45 },
  { id: 'sao-paulo', club: 'São Paulo', initials: 'SAO', position: 11, points: 49, played: 38, wins: 13, draws: 10, losses: 15, goalsFor: 44, goalsAgainst: 43 },
  { id: 'corinthians', club: 'Corinthians', initials: 'COR', position: 12, points: 47, played: 38, wins: 12, draws: 11, losses: 15, goalsFor: 47, goalsAgainst: 44 },
  { id: 'coritiba', club: 'Coritiba SAF', initials: 'CFC', position: 13, points: 47, played: 38, wins: 12, draws: 11, losses: 15, goalsFor: 44, goalsAgainst: 55 },
  { id: 'vitoria', club: 'Vitória', initials: 'VIT', position: 14, points: 44, played: 38, wins: 12, draws: 8, losses: 18, goalsFor: 44, goalsAgainst: 60 },
  { id: 'gremio', club: 'Grêmio', initials: 'GRE', position: 15, points: 44, played: 38, wins: 11, draws: 11, losses: 16, goalsFor: 42, goalsAgainst: 50 },
  { id: 'mirassol', club: 'Mirassol', initials: 'MIR', position: 16, points: 44, played: 38, wins: 11, draws: 11, losses: 16, goalsFor: 42, goalsAgainst: 50 },
  { id: 'botafogo', club: 'Botafogo', initials: 'BOT', position: 17, points: 43, played: 38, wins: 11, draws: 10, losses: 17, goalsFor: 48, goalsAgainst: 64 },
  { id: 'internacional', club: 'Internacional', initials: 'INT', position: 18, points: 41, played: 38, wins: 10, draws: 11, losses: 17, goalsFor: 44, goalsAgainst: 52 },
  { id: 'remo', club: 'Remo', initials: 'REM', position: 19, points: 32, played: 38, wins: 7, draws: 11, losses: 20, goalsFor: 42, goalsAgainst: 67 },
  { id: 'chapecoense', club: 'Chapecoense', initials: 'CHA', position: 20, points: 25, played: 38, wins: 5, draws: 10, losses: 23, goalsFor: 37, goalsAgainst: 74 },
]

export const remainingFixtures: RemainingFixture[] = []

export { historicalSeasons } from './historicalSeasons'

/**
 * IDs ESPN dos 20 clubes — base dos escudos oficiais em
 * https://a.espncdn.com/i/teamlogos/soccer/500/{id}.png (CDN pública ESPN).
 */
export const ESPN_TEAM_IDS: Readonly<Record<string, number>> = {"flamengo":819,"palmeiras":2029,"cruzeiro":2022,"fluminense":3445,"athletico-pr":3458,"bahia":9967,"atletico-mg":7632,"bragantino":6079,"santos":2674,"sao-paulo":2026,"botafogo":6086,"coritiba":3456,"vasco":3454,"mirassol":9169,"vitoria":3457,"internacional":1936,"corinthians":874,"gremio":6273,"remo":4936,"chapecoense":9318}

export function espnLogoUrl(clubId: string): string | undefined {
  const id = ESPN_TEAM_IDS[clubId]
  return id ? 'https://a.espncdn.com/i/teamlogos/soccer/500/' + id + '.png' : undefined
}

/** Escudo pelo nome de exibição (usado onde não há slug, ex. standings da Visão Geral). */
export function espnLogoUrlByClub(clubName: string): string | undefined {
  const club = currentClubs.find((entry) => entry.club === clubName)
  return club ? espnLogoUrl(club.id) : undefined
}
