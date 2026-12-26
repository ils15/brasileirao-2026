import { Monitor, Moon, Sun } from 'lucide-react'
import type { JSX } from 'react'
import type { ThemeMode } from './useThemeMode'

const THEME_OPTIONS: ReadonlyArray<{ value: ThemeMode; label: string; icon: typeof Sun }> = [
  { value: 'system', label: 'Sistema', icon: Monitor },
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Escuro', icon: Moon },
]

/**
 * Controle segmentado do tema no header (substituiu o select da source-strip).
 * O modo `system` segue o esquema do SO em tempo real — ver `useThemeMode`.
 */
export function ThemeToggle({ value, onChange }: { value: ThemeMode; onChange: (mode: ThemeMode) => void }): JSX.Element {
  return (
    <div className="theme-toggle" role="group" aria-label="Tema de exibição">
      <span className="theme-toggle-label" aria-hidden="true">Tema</span>
      {THEME_OPTIONS.map(({ value: optionValue, label, icon: Icon }) => (
        <button
          key={optionValue}
          type="button"
          className={value === optionValue ? 'theme-toggle-option is-selected' : 'theme-toggle-option'}
          aria-pressed={value === optionValue}
          title={`Tema ${label.toLowerCase()}`}
          onClick={() => onChange(optionValue)}
        >
          <Icon aria-hidden="true" size={15} strokeWidth={2.2} />
          <span className="sr-only">{label}</span>
        </button>
      ))}
    </div>
  )
}
