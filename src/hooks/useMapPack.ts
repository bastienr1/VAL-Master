/**
 * Whether this device has a map's 3D pack (docs/plays-editor-v2.md §2.36),
 * kept current as packs are added and removed in Settings → 3D maps.
 */

import { useEffect, useState, useSyncExternalStore } from 'react'
import { hasMapPack, mapPacksSupported, mapPacksVersion, onMapPacksChange } from '../lib/stage3d/mapPacks'

/** The browser can keep packs and run the stage (WebGPU, or WebGL2 where WebGPU is missing). */
export function stage3dSupported(): boolean {
  if (typeof window === 'undefined' || !mapPacksSupported()) return false
  return 'gpu' in navigator || typeof WebGL2RenderingContext !== 'undefined'
}

export function useHasMapPack(map: string | undefined): boolean {
  const version = useSyncExternalStore(onMapPacksChange, mapPacksVersion, () => 0)
  const [found, setFound] = useState<{ key: string; has: boolean } | null>(null)
  const key = `${map ?? ''}:${version}`
  useEffect(() => {
    if (!map || !stage3dSupported()) return
    let live = true
    hasMapPack(map).then(has => {
      if (live) setFound({ key: `${map}:${version}`, has })
    })
    return () => {
      live = false
    }
  }, [map, version])
  return Boolean(map) && found?.key === key && found.has
}
