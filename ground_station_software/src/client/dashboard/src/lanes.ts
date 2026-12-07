import type { PacketField, Slot, UserSlot } from './contract'

// Lane contents provisional [confirm with team]
// Typed as PacketField so a field rename in contract.ts is a compile error here.

export const RESERVED_CHART_FIELDS: PacketField[] = ['altitude', 'velocity']

// Reserved GPS fields. Charts skip these when the message has no GPS fix.
export const GPS_FIELDS: { lat: PacketField; lon: PacketField; alt: PacketField } = {
  lat: 'latitude',
  lon: 'longitude',
  alt: 'altitude',
}

export const USER_SLOTS: UserSlot[] = ['user1', 'user2']

// Compact labels for dense views (module headers, status strip).
export const SLOT_SHORT: Record<Slot, string> = {
  reserved: 'RSV',
  user1: 'U1',
  user2: 'U2',
}
