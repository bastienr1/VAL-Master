// What the map decides of Veto's abilities (docs/plays-editor-v2.md §2.41): the match file does not say whom the Chokehold's wave caught, nor
// whom a pulse suppressed: who has a wall in between is not. Checked against the 3D page's raw replay of 0f3f6aa8
// (C:\Claude-tools\map-3d\checks\veto_shapes_vs_page.ts). Pure.
import { inSight } from './tejoMap.js';

/** Who the wave caught: everyone in its reach with nothing between them and the trap. */
export const caught = (ray, at, who) => who.filter(h => inSight(ray, at, h));

/** When a device did nothing, as [from, to]: the pulses a wall kept off him left out, what overlaps joined. */
export function offSpans(ray, off) {
  const spans = [];
  for (const o of off) {
    if (o.by && !inSight(ray, o.by.at, o.by.hold)) continue;
    const last = spans[spans.length - 1];
    if (last && o.from <= last[1]) last[1] = Math.max(last[1], o.to); else spans.push([o.from, o.to]);
  }
  return spans;
}
