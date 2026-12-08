/**
 * Whether this device has a map's 3D pack (docs/plays-editor-v2.md §2.36),
 * kept current as packs are added and removed in Settings → 3D packs (in this
 * tab or another).
 */

import { useEffect, useState, useSyncExternalStore } from 'react'
import { hasMapPack, mapPacksSupported, mapPacksVersion, onMapPacksChange } from '../lib/stage3d/mapPacks'

/** The browser can keep packs and run the stage (WebGPU, or WebGL2 where WebGPU is missing). */
export function stage3dSupported(): boolean {
  if (typeof window === 'undefined' || !mapPacksSupported()) return false
  return 'gpu' in navigator || typeof WebGL2RenderingContext !== 'undefined'
}

/**
 * True or false once this browser has looked; undefined before that, with no
 * map, or where 3D can't run, so the "no pack yet" button never flashes up
 * before the switch. While a change is looked at again, the map's last answer
 * holds.
 */
export function useHasMapPack(map: string | undefined): boolean | undefined {
  const version = useSyncExternalStore(onMapPacksChange, mapPacksVersion, () => 0)
  const [found, setFound] = useState<{ map: string; has: boolean } | null>(null)
  useEffect(() => {
    if (!map || !stage3dSupported()) return
    let live = true
    hasMapPack(map).then(has => {
      if (live) setFound({ map, has })
    })
    return () => {
      live = false
    }
  }, [map, version])
  return map && found?.map === map ? found.has : undefined
}
