import type { ReactNode } from 'react'
import { rectStyle, type Rect } from './layoutLogic'

interface ModuleFrameProps {
  id: string
  rect: Rect
  label: string // what the module shows, for the screen-reader name
  stale: boolean
  controls: ReactNode // header controls after the id
  children: ReactNode // module body
}

/**
 * The shell every module shares: a header with the id, the module's own
 * controls and the STALE flag, then the body. Modules sit in a fixed layout:
 * no dragging, resizing or removing.
 */
export default function ModuleFrame({ id, rect, label, stale, controls, children }: ModuleFrameProps) {
  return (
    <section className="module" style={rectStyle(rect)} aria-label={`${id}: ${label}`}>
      <header className="mod-head">
        <span className="mod-id">{id}</span>
        {controls}
        {stale && <span className="mod-stale">STALE</span>}
      </header>

      <div className="mod-body">{children}</div>
    </section>
  )
}
