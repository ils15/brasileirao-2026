import { useCallback, useEffect, useState } from 'react'

export type ThemeMode = 'system' | 'light' | 'dark'

/** Mesma chave do script de boot no `index.html` — dono do tema é um só. */
const THEME_STORAGE_KEY = 'br2026-theme'
const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)'

export function getSavedThemeMode(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY)
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  } catch {
    return 'system'
  }
}

/**
 * `system` vira o tema concreto do SO: o CSS só conhece `light` e `dark`,
 * então não existe bloco de tokens duplicado para o modo automático.
 */
export function resolveConcreteTheme(mode: ThemeMode, systemPrefersDark: boolean): 'light' | 'dark' {
  if (mode !== 'system') return mode
  return systemPrefersDark ? 'dark' : 'light'
}

/**
 * Dono do tema no React. O modo salvo pode ser `system`; o `data-theme`
 * aplicado ao `<html>` é sempre concreto. O script de boot no `index.html`
 * resolve do mesmo jeito antes do primeiro paint (sem flash), e este hook
 * re-resolve quando o SO troca de esquema com a aba aberta.
 */
export function useThemeMode(): { mode: ThemeMode; setMode: (mode: ThemeMode) => void } {
  const [mode, setModeState] = useState<ThemeMode>(getSavedThemeMode)
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(
    () => Boolean(window.matchMedia?.(DARK_MEDIA_QUERY)?.matches),
  )

  useEffect(() => {
    const media = window.matchMedia?.(DARK_MEDIA_QUERY)
    if (!media) return
    const onChange = (event: MediaQueryListEvent): void => setSystemPrefersDark(event.matches)
    // MediaQueryList antigo (e o jsdom) pode não expor addEventListener.
    media.addEventListener?.('change', onChange)
    return () => media.removeEventListener?.('change', onChange)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = resolveConcreteTheme(mode, systemPrefersDark)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode)
    } catch {
      // Storage restrito: a preferência vale para esta visita.
    }
  }, [mode, systemPrefersDark])

  const setMode = useCallback((next: ThemeMode) => setModeState(next), [])
  return { mode, setMode }
}
