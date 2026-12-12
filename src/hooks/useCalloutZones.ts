import { useEffect, useState } from 'react'
import { calloutZonesUrl, parseCalloutZones, type CalloutZone } from '../lib/calloutZones'

const NONE: CalloutZone[] = []
/** Map uuid → its zones, read once a session. */
const read = new Map<string, Promise<CalloutZone[]>>()

function load(uuid: string): Promise<CalloutZone[]> {
  let zones = read.get(uuid)
  if (!zones) {
    zones = fetch(calloutZonesUrl(uuid)).then(async res => {
      if (!res.ok) throw new Error(`The callout areas could not be read (${res.status}).`)
      return parseCalloutZones(await res.json())
    })
    read.set(uuid, zones)
    // A failed read is tried again the next time they are wanted.
    zones.catch(() => read.delete(uuid))
  }
  return zones
}

/**
 * The floor each callout of a map covers (docs/plays-editor-v2.md §2.40), read
 * when `wanted`; empty until then, and for a map without them.
 */
export function useCalloutZones(mapUuid: string, wanted: boolean): CalloutZone[] {
  const [state, setState] = useState<{ uuid: string; zones: CalloutZone[] } | null>(null)
  useEffect(() => {
    if (!wanted || !mapUuid) return
    let cancelled = false
    load(mapUuid)
      .then(zones => {
        if (!cancelled) setState({ uuid: mapUuid, zones })
      })
      .catch(e => console.warn(e))
    return () => {
      cancelled = true
    }
  }, [mapUuid, wanted])
  return wanted && state?.uuid === mapUuid ? state.zones : NONE
}
