// The ability layer (docs/plays-editor-v2.md §2.39): the game's abilities drawn on the 3D stage with their
// own models, at the heights the replay file gives, as the 3D test page draws them. Raze first; each next
// agent adds its pools and its draw beside hers. Made by the stage (`stage.addLayer`), it asks `source`
// each frame what to draw: the replay's time and the shapes up then, or null for nothing.

import { createFx } from './fx.js';
import { createRaze, RAZE_MODELS, RAZE_ROLES } from './raze.js';
import { loadAbilityAssets } from './assets.js';

/** Everything the layer needs from the pack, loaded once per opened pack. */
export function loadLayerAssets(pack) {
  return loadAbilityAssets(pack, RAZE_MODELS, RAZE_ROLES);
}

/** The layer's maker for `stage.addLayer`: `assets` from loadLayerAssets, `source()` → { t, shapes } | null. */
export function abilityLayer(assets, source) {
  return stage => {
    const fx = createFx(stage);
    const raze = createRaze(fx, assets);
    // Each shape is drawn on its own: one that throws is left out from then on (said once in the console),
    // and the rest of the replay goes on. Thrown out of update(), the error would stop the stage's loop.
    const broken = new Set();
    return {
      update() {
        fx.begin();
        const now = source();
        if (now) for (const shape of now.shapes) {
          if (broken.has(shape.effect)) continue;
          try { raze.draw(shape, now.t); }
          catch (error) {
            broken.add(shape.effect);
            console.warn(`The 3D ${shape.kind} of effect ${shape.effect} could not be drawn and is left out.`, error);
          }
        }
        fx.putAway();
      },
      dispose() { fx.dispose(); },
    };
  };
}
