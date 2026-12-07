import { memo } from 'react'
import LiveChart from '../components/LiveChart'
import { SLOTS, type Slot, type TelemetryMessage } from '../contract'
import type { ReadResult } from '../hooks/streamLogic'
import { SLOT_SHORT } from '../lanes'
import ModuleFrame from './ModuleFrame'
import type { Module } from './modules'

const WINDOW_CHOICES = [10, 30, 60, 120, 300]

interface GraphTileProps {
  mod: Module
  stale: boolean
  fieldsBySlot: Record<Slot, readonly string[]>
  getMessagesSince: (cursor: number) => ReadResult<TelemetryMessage>
  onSource: (id: string, slot: Slot, field: string | null) => void
  onWindow: (id: string, seconds: number) => void
}

function GraphTile({ mod, stale, fieldsBySlot, getMessagesSince, onSource, onWindow }: GraphTileProps) {
  const fields = fieldsBySlot[mod.slot]
  const fieldChoices = mod.field !== null && !fields.includes(mod.field) ? [mod.field, ...fields] : fields
  const windowChoices = WINDOW_CHOICES.includes(mod.windowS) ? WINDOW_CHOICES : [mod.windowS, ...WINDOW_CHOICES]

  const controls = (
    <>
      <select
        aria-label={`${mod.id} slot`}
        value={mod.slot}
        onChange={(e) => onSource(mod.id, e.target.value as Slot, null)}
      >
        {SLOTS.map((s) => (
          <option key={s} value={s}>
            {SLOT_SHORT[s]}
          </option>
        ))}
      </select>
      <select
        aria-label={`${mod.id} field`}
        value={mod.field ?? ''}
        onChange={(e) => onSource(mod.id, mod.slot, e.target.value === '' ? null : e.target.value)}
      >
        <option value="">auto</option>
        {fieldChoices.map((f) => (
          <option key={f} value={f}>
            {f}
          </option>
        ))}
      </select>
      <select
        aria-label={`${mod.id} time window`}
        value={mod.windowS}
        onChange={(e) => onWindow(mod.id, Number(e.target.value))}
      >
        {windowChoices.map((s) => (
          <option key={s} value={s}>
            {s}s
          </option>
        ))}
      </select>
    </>
  )

  return (
    <ModuleFrame
      id={mod.id}
      rect={mod.rect}
      stale={stale}
      label={`graph of ${SLOT_SHORT[mod.slot]} ${mod.field ?? 'auto'}`}
      controls={controls}
    >
      <LiveChart
        slot={mod.slot}
        field={mod.field}
        windowSeconds={mod.windowS}
        getMessagesSince={getMessagesSince}
        compact
      />
    </ModuleFrame>
  )
}

export default memo(GraphTile)
