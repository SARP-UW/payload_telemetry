import type { ResultTone } from './CommandBar'
import { HELP } from './commandParser'

export interface LogEntry {
  id: number
  time: number // Date.now()
  text: string
  tone: ResultTone
}

// Fixed line count so the overlay never needs to scroll.
const LOG_LINES = 12

interface InfoOverlayProps {
  mode: 'help' | 'log'
  log: readonly LogEntry[]
}

/** Help or log panel drawn over the bottom of the canvas; does not affect layout. */
function InfoOverlay({ mode, log }: InfoOverlayProps) {
  if (mode === 'help') {
    return (
      <div className="overlay" role="dialog" aria-label="Command help">
        <table>
          <tbody>
            {HELP.map(([syntax, text]) => (
              <tr key={syntax}>
                <td className="syntax">{syntax}</td>
                <td>{text}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="overlay-note">
          Keys: / focus bar · ↑↓ history · Esc close · on a focused module: arrows move, Shift+arrows resize, Delete
          removes. Drag a module by its header; resize from the bottom-right corner.
        </p>
      </div>
    )
  }

  const lines = log.slice(-LOG_LINES)
  return (
    <div className="overlay" role="dialog" aria-label="Output log">
      <table>
        <tbody>
          {lines.length === 0 && (
            <tr>
              <td className="t-info">No output.</td>
            </tr>
          )}
          {lines.map((entry) => (
            <tr key={entry.id}>
              <td className="time">{new Date(entry.time).toLocaleTimeString([], { hour12: false })}</td>
              <td className={`t-${entry.tone}`}>{entry.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default InfoOverlay
