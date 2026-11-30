/**
 * Where each map really is on its minimap image: the box of its playable
 * outline, in image units (0…1, u to the right, v downwards).
 *
 * The board frames a map by its callouts (`calloutViewport`), and a callout
 * is the middle of its place, not its edge: on Sunset the square that held
 * every callout stopped 8 m short of the end of A Elbow and 10 m short of the
 * back of the defenders' spawn. The outline closes that gap.
 *
 * Read from the game's own minimap pictures (13.10,
 * `/Game/UI/InGame/Minimap/Maps/<Map>/TX_Map_*_Revealed*`, which share the
 * framing of valorant-api's display icons): the box of everything drawn in
 * them, Bind's teleporter lines left out. Everywhere players have stood in
 * the saved replays lies inside these boxes. A map that is not listed (a Team
 * Deathmatch map, a new one) is framed by its callouts alone, as before.
 */

/** `[u0, v0, u1, v1]`: the left, top, right and bottom of the outline. */
export type MapExtent = readonly [u0: number, v0: number, u1: number, v1: number]

const EXTENTS: Readonly<Record<string, MapExtent>> = {
  // Abyss
  '224b0a95-48b9-f703-1bd8-67aca101a61f': [0.0303, 0.0117, 0.9697, 0.9854],
  // Ascent
  '7eaecc1b-4337-bbf6-6ab9-04b8f06b3319': [0.04, 0.0459, 0.9678, 0.915],
  // Bind
  '2c9d57ec-4431-9c5e-2939-8f9ef6dd5cba': [0.1387, 0.0117, 0.9395, 0.958],
  // Breeze
  '2fb9a4fd-47b8-4e7d-a969-74b4046ebd53': [0.0312, 0.0312, 0.9688, 0.9512],
  // Corrode
  '1c18ab1f-420d-0d8b-71d0-77ad3c439115': [0.0312, 0.0791, 0.9854, 0.9209],
  // Fracture
  'b529448b-4d60-346e-e89e-00a4c527a405': [0.0215, 0.0674, 0.9248, 0.9277],
  // Haven
  '2bee0dc9-4ffe-519b-1cbd-7fbe763a6047': [0.0342, 0.083, 0.9688, 0.9219],
  // Icebox
  'e2ad5c54-4114-a870-9641-8ea21279579a': [0.0625, 0.0771, 0.999, 0.9043],
  // Lotus
  '2fe4ed3a-450a-948b-6d6b-e89a78e680a9': [0.0547, 0.1182, 0.9316, 0.8975],
  // Pearl
  'fd267378-4d1d-484f-ff52-77821ed10dc2': [0.0029, 0.0352, 0.9951, 0.9629],
  // Split
  'd960549e-485c-e861-8d71-aa9d1aed12a2': [0.0518, 0.0449, 0.9248, 0.9736],
  // Summit
  '756da597-416b-c0f2-f47b-afbdf28670bc': [0.0381, 0.0166, 0.9961, 0.9814],
  // Sunset
  '92584fbe-486a-b1b2-9faa-39b0f486b498': [0.0449, 0.0088, 0.9717, 0.9883],
}

/** The outline of a map by its uuid, in any case; null for a map with none listed. */
export function mapExtent(uuid: string | null | undefined): MapExtent | null {
  return uuid ? EXTENTS[uuid.toLowerCase()] ?? null : null
}

/** The uuids of every map with an outline, for tests. */
export const EXTENT_MAPS: readonly string[] = Object.keys(EXTENTS)
