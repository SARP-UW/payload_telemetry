import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PACKET_FIELDS, SLOTS, type Slot, type TelemetryMessage } from '../contract'
import { formatValue } from '../format'
import { connectionInfo, lossTone } from '../health'
import { lossPercent } from '../hooks/streamLogic'
import { useWebSocket } from '../hooks/useWebSocket'
import { SLOT_SHORT } from '../lanes'
import GraphTile from './GraphTile'
import {
  defaultWorkspace,
  parseWorkspace,
  sameLayout,
  serializeWorkspace,
  setSource,
  setWindow,
  STORAGE_KEY,
  type OpResult,
  type WorkspaceState,
} from './modules'

/** The saved workspace if it still has the fixed four-tile layout; otherwise the default. */
function loadWorkspace(): WorkspaceState {
  const fallback = defaultWorkspace()
  try {
    const saved = parseWorkspace(localStorage.getItem(STORAGE_KEY))
    return saved && sameLayout(saved, fallback) ? saved : fallback
  } catch {
    return fallback // storage blocked: start from the default layout
  }
}

const keysOf = (msg: TelemetryMessage | null) => Object.keys(msg?.data ?? {}).join('\n')

/**
 * Full-screen workspace: four fixed graph tiles in a 2x2 grid, plus a
 * one-line status bar. Never scrolls.
 */
function Workspace() {
  const {
    status,
    latestBySlot,
    receivedBySlot,
    rateBySlot,
    srcGapsBySlot,
    received,
    invalid,
    gaps,
    getMessagesSince,
  } = useWebSocket()

  const [ws, setWs] = useState<WorkspaceState>(loadWorkspace)

  // The workspace after the latest change, updated synchronously by update().
  // React state can lag it by a render; this never does.
  const wsRef = useRef<WorkspaceState>(ws)

  /**
   * The only way the workspace changes: run op on the latest workspace (not
   * the one from the last render), keep the result, and return it.
   * Changes made in the same frame build on each other instead of the last
   * one winning.
   */
  const update = useCallback((op: (state: WorkspaceState) => OpResult): OpResult => {
    const r = op(wsRef.current)
    if (r.ok) {
      wsRef.current = r.state
      setWs(r.state)
    }
    return r
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, serializeWorkspace(ws))
    } catch {
      // Storage unavailable: the layout just isn't remembered.
    }
  }, [ws])

  // Field lists for the selects; user slot fields are whatever has arrived.
  const u1Keys = keysOf(latestBySlot.user1)
  const u2Keys = keysOf(latestBySlot.user2)
  const fieldsBySlot = useMemo<Record<Slot, readonly string[]>>(
    () => ({
      reserved: [...PACKET_FIELDS],
      user1: u1Keys ? u1Keys.split('\n') : [],
      user2: u2Keys ? u2Keys.split('\n') : [],
    }),
    [u1Keys, u2Keys],
  )

  // ---------- module operations ----------

  const onSource = useCallback(
    (id: string, slot: Slot, field: string | null) => {
      update((s) => setSource(s, id, slot, field))
    },
    [update],
  )

  const onWindow = useCallback(
    (id: string, seconds: number) => {
      update((s) => setWindow(s, id, seconds))
    },
    [update],
  )

  // ---------- render ----------

  const connection = connectionInfo(status)
  const stale = status !== 'open'

  return (
    <div className="ws">
      <div className="canvas">
        {ws.modules.map((mod) => (
          <GraphTile
            key={mod.id}
            mod={mod}
            stale={stale}
            fieldsBySlot={fieldsBySlot}
            getMessagesSince={getMessagesSince}
            onSource={onSource}
            onWindow={onWindow}
          />
        ))}
      </div>

      <footer className="bar">
        <div className="status">
          <span className={`t-${connection.tone}`} role="status">
            {connection.label.toUpperCase()}
          </span>
          {SLOTS.map((slot) => {
            const missing = lossPercent(receivedBySlot[slot], srcGapsBySlot[slot])
            return (
              <span key={slot} title={`${SLOT_SHORT[slot]}: rate and missing packets`}>
                {SLOT_SHORT[slot]} {formatValue(rateBySlot[slot], 1)}/s{' '}
                <span className={`t-${lossTone(missing)}`}>{formatValue(missing, 1)}%</span>
              </span>
            )
          })}
          <span className="t-info" title="Messages received · invalid · server-to-browser drops">
            {received} msg · {invalid} inv · {gaps} drop
          </span>
        </div>
      </footer>
    </div>
  )
}

export default Workspace
