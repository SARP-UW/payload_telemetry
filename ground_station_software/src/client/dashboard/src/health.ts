// How connection and link health are shown. Pure, no React.

import type { ConnectionStatus } from './hooks/useWebSocket'

export type Tone = 'good' | 'warn' | 'bad' | 'neutral'

// Missing-packet thresholds for the link health colours.
export const LOSS_WARN_PCT = 1 // dev default [confirm with team]
export const LOSS_BAD_PCT = 5 // dev default [confirm with team]

export function connectionInfo(status: ConnectionStatus): { label: string; tone: Tone } {
  switch (status) {
    case 'open':
      return { label: 'Live', tone: 'good' }
    case 'connecting':
      return { label: 'Connecting…', tone: 'warn' }
    case 'reconnecting':
      return { label: 'Reconnecting…', tone: 'bad' }
  }
}

export function lossTone(pct: number): Tone {
  if (pct >= LOSS_BAD_PCT) return 'bad'
  if (pct >= LOSS_WARN_PCT) return 'warn'
  return 'good'
}
