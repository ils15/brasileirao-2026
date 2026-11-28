import { useEffect, useRef, useState, type JSX } from 'react'
import { Check, Share2 } from 'lucide-react'

const SITE_TITLE = 'Brasileirão 2026 — Painel da Série A'
const COPIED_RESET_MS = 2_400

/**
 * Compartilhar a seção atual: rota na URL → todo link compartilhado cai na
 * vista certa. Usa a Web Share API quando existe; senão copia o link. O
 * resultado só é anunciado na cópia — o sheet nativo do `share` dispensa.
 */
export function ShareButton(): JSX.Element {
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (copiedTimer.current !== null) clearTimeout(copiedTimer.current)
  }, [])

  const share = async (): Promise<void> => {
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: SITE_TITLE, url: window.location.href })
        return
      }
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      if (copiedTimer.current !== null) clearTimeout(copiedTimer.current)
      copiedTimer.current = setTimeout(() => setCopied(false), COPIED_RESET_MS)
    } catch {
      // Abort do usuário ou clipboard bloqueado: silêncio, sem erro na tela.
    }
  }

  return (
    <button
      type="button"
      className={copied ? 'share-button is-copied' : 'share-button'}
      onClick={() => void share()}
      title="Compartilhar o link desta seção"
    >
      {copied
        ? <Check aria-hidden="true" size={16} strokeWidth={2.4} />
        : <Share2 aria-hidden="true" size={16} strokeWidth={2.2} />}
      <span className="share-button-label">{copied ? 'Link copiado!' : 'Compartilhar'}</span>
    </button>
  )
}
