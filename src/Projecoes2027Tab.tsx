import type { JSX } from 'react'
import { Projection2027Section } from './Projection2027Section'

/** Aba Projeções & Cenários 2027 — carregada sob demanda (React.lazy). */
export function Projecoes2027Tab(): JSX.Element {
  return (
    <div className="br27-scope projecoes-2027-tab">
      <Projection2027Section />
    </div>
  )
}
