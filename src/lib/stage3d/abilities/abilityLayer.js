// The ability layer (docs/plays-editor-v2.md §2.39): the game's abilities drawn on the 3D stage with their
// own models, at the heights the replay file gives, as the 3D test page draws them. One agent at a time:
// Raze, then Sova, then Clove, then Cypher, then Reyna, then Chamber, then Clove's Meddle, then Fade, then Omen, then Phoenix, then KAY/O, then Deadlock,
// then Reyna's Devour, then Killjoy, then Gekko, then Hush, then Yoru, then Sage, then Jett, then Brimstone, then Neon, then Tejo, then Veto, then Skye, then Miks, then Vyse, then Breach, then Waylay; each next agent adds its pools and its draw beside theirs. Made by the stage
// (`stage.addLayer`), it asks `source` each frame what to draw: the replay's time and the shapes up then,
// or null for nothing.

import { createFx } from './fx.js';
import { createRaze, RAZE_MODELS, RAZE_ROLES } from './raze.js';
import { createSova, SOVA_KINDS, SOVA_MODELS, SOVA_ROLES } from './sova.js';
import { createClove, CLOVE_KINDS, CLOVE_MODELS, CLOVE_ROLES } from './clove.js';
import { createCypher, CYPHER_KINDS, CYPHER_MODELS, CYPHER_ROLES } from './cypher.js';
import { createReyna, REYNA_KINDS, REYNA_MODELS, REYNA_ROLES } from './reyna.js';
import { createChamber, CHAMBER_KINDS, CHAMBER_MODELS, CHAMBER_ROLES } from './chamber.js';
import { createMeddle, MEDDLE_KINDS, MEDDLE_MODELS, MEDDLE_ROLES } from './meddle.js';
import { createFade, FADE_KINDS, FADE_MODELS, FADE_ROLES } from './fade.js';
import { createOmen, OMEN_KINDS, OMEN_MODELS, OMEN_ROLES } from './omen.js';
import { createPhoenix, PHOENIX_KINDS, PHOENIX_MODELS, PHOENIX_ROLES } from './phoenix.js';
import { createKayo, KAYO_KINDS, KAYO_MODELS, KAYO_ROLES } from './kayo.js';
import { createDeadlock, DEADLOCK_KINDS, DEADLOCK_MODELS, DEADLOCK_ROLES } from './deadlock.js';
import { createDevour, DEVOUR_KINDS, DEVOUR_MODELS, DEVOUR_ROLES } from './devour.js';
import { createKilljoy, KILLJOY_KINDS, KILLJOY_MODELS, KILLJOY_ROLES } from './killjoy.js';
import { createGekko, GEKKO_KINDS, GEKKO_MODELS, GEKKO_ROLES } from './gekko.js';
import { createHush, HUSH_KINDS, HUSH_MODELS, HUSH_ROLES } from './hush.js';
import { createYoru, YORU_KINDS, YORU_MODELS, YORU_ROLES } from './yoru.js';
import { createSage, SAGE_KINDS, SAGE_MODELS, SAGE_ROLES } from './sage.js';
import { createJett, JETT_KINDS, JETT_MODELS, JETT_ROLES } from './jett.js';
import { createBrimstone, BRIMSTONE_KINDS, BRIMSTONE_MODELS, BRIMSTONE_ROLES } from './brimstone.js';
import { createNeon, NEON_KINDS, NEON_MODELS, NEON_ROLES } from './neon.js';
import { createTejo, TEJO_KINDS, TEJO_MODELS, TEJO_ROLES } from './tejo.js';
import { createVeto, VETO_KINDS, VETO_MODELS, VETO_ROLES } from './veto.js';
import { createSkye, SKYE_KINDS, SKYE_MODELS, SKYE_ROLES } from './skye.js';
import { createMiks, MIKS_KINDS, MIKS_MODELS, MIKS_ROLES } from './miks.js';
import { createVyse, VYSE_KINDS, VYSE_MODELS, VYSE_ROLES } from './vyse.js';
import { createBreach, BREACH_KINDS, BREACH_MODELS, BREACH_ROLES } from './breach.js';
import { createWaylay, WAYLAY_KINDS, WAYLAY_MODELS, WAYLAY_ROLES } from './waylay.js';
import { loadAbilityAssets } from './assets.js';

const RAZE_KINDS = ['paint', 'satchel', 'boombot', 'rocket'];

/**
 * Everything the layer needs from the pack, loaded once per opened pack: each agent's models and textures
 * on their own. A pack made before an agent was added lacks theirs: that agent is left out (`kinds` says
 * what can be drawn), and their abilities stay the 2D symbols. Without Raze's, the pack is not used.
 */
export async function loadLayerAssets(pack) {
  const raze = await loadAbilityAssets(pack, RAZE_MODELS, RAZE_ROLES);
  const sova = await loadAbilityAssets(pack, SOVA_MODELS, SOVA_ROLES).catch(error => {
    console.warn('Sova is not in this abilities pack; his abilities stay on the floor.', error);
    return null;
  });
  const clove = await loadAbilityAssets(pack, CLOVE_MODELS, CLOVE_ROLES).catch(error => {
    console.warn('Clove is not in this abilities pack; her Ruse stays on the floor.', error);
    return null;
  });
  const cypher = await loadAbilityAssets(pack, CYPHER_MODELS, CYPHER_ROLES).catch(error => {
    console.warn('Cypher is not in this abilities pack; his abilities stay on the floor.', error);
    return null;
  });
  const reyna = await loadAbilityAssets(pack, REYNA_MODELS, REYNA_ROLES).catch(error => {
    console.warn('Reyna is not in this abilities pack; her Leer stays on the floor.', error);
    return null;
  });
  const chamber = await loadAbilityAssets(pack, CHAMBER_MODELS, CHAMBER_ROLES).catch(error => {
    console.warn('Chamber is not in this abilities pack; his abilities stay on the floor.', error);
    return null;
  });
  // Clove's Meddle on its own: a pack made before it still draws her Ruse.
  const meddle = await loadAbilityAssets(pack, MEDDLE_MODELS, MEDDLE_ROLES).catch(error => {
    console.warn('Meddle is not in this abilities pack; it stays on the floor.', error);
    return null;
  });
  const fade = await loadAbilityAssets(pack, FADE_MODELS, FADE_ROLES).catch(error => {
    console.warn('Fade is not in this abilities pack; her abilities stay on the floor.', error);
    return null;
  });
  const omen = await loadAbilityAssets(pack, OMEN_MODELS, OMEN_ROLES).catch(error => {
    console.warn('Omen is not in this abilities pack; his abilities stay on the floor.', error);
    return null;
  });
  const phoenix = await loadAbilityAssets(pack, PHOENIX_MODELS, PHOENIX_ROLES).catch(error => {
    console.warn('Phoenix is not in this abilities pack; his abilities stay on the floor.', error);
    return null;
  });
  const kayo = await loadAbilityAssets(pack, KAYO_MODELS, KAYO_ROLES).catch(error => {
    console.warn('KAY/O is not in this abilities pack; his abilities stay on the floor.', error);
    return null;
  });
  const deadlock = await loadAbilityAssets(pack, DEADLOCK_MODELS, DEADLOCK_ROLES).catch(error => {
    console.warn('Deadlock is not in this abilities pack; her abilities stay on the floor.', error);
    return null;
  });
  // Reyna's Devour on its own: a pack made before it still draws her Leer.
  const devour = await loadAbilityAssets(pack, DEVOUR_MODELS, DEVOUR_ROLES).catch(error => {
    console.warn('Devour is not in this abilities pack; it stays on the floor.', error);
    return null;
  });
  const killjoy = await loadAbilityAssets(pack, KILLJOY_MODELS, KILLJOY_ROLES).catch(error => {
    console.warn('Killjoy is not in this abilities pack; her abilities stay on the floor.', error);
    return null;
  });
  const gekko = await loadAbilityAssets(pack, GEKKO_MODELS, GEKKO_ROLES).catch(error => {
    console.warn('Gekko is not in this abilities pack; his abilities stay on the floor.', error);
    return null;
  });
  const hush = await loadAbilityAssets(pack, HUSH_MODELS, HUSH_ROLES).catch(error => {
    console.warn('Hush is not in this abilities pack; her abilities stay on the floor.', error);
    return null;
  });
  const yoru = await loadAbilityAssets(pack, YORU_MODELS, YORU_ROLES).catch(error => {
    console.warn('Yoru is not in this abilities pack; his abilities stay on the floor.', error);
    return null;
  });
  const sage = await loadAbilityAssets(pack, SAGE_MODELS, SAGE_ROLES).catch(error => {
    console.warn('Sage is not in this abilities pack; her abilities stay on the floor.', error);
    return null;
  });
  const jett = await loadAbilityAssets(pack, JETT_MODELS, JETT_ROLES).catch(error => {
    console.warn('Jett is not in this abilities pack; her abilities stay on the floor.', error);
    return null;
  });
  const brimstone = await loadAbilityAssets(pack, BRIMSTONE_MODELS, BRIMSTONE_ROLES).catch(error => {
    console.warn('Brimstone is not in this abilities pack; his abilities stay on the floor.', error);
    return null;
  });
  const neon = await loadAbilityAssets(pack, NEON_MODELS, NEON_ROLES).catch(error => {
    console.warn('Neon is not in this abilities pack; her abilities stay on the floor.', error);
    return null;
  });
  const tejo = await loadAbilityAssets(pack, TEJO_MODELS, TEJO_ROLES).catch(error => {
    console.warn('Tejo is not in this abilities pack; his abilities stay on the floor.', error);
    return null;
  });
  const veto = await loadAbilityAssets(pack, VETO_MODELS, VETO_ROLES).catch(error => {
    console.warn('Veto is not in this abilities pack; his abilities stay on the floor.', error);
    return null;
  });
  const skye = await loadAbilityAssets(pack, SKYE_MODELS, SKYE_ROLES).catch(error => {
    console.warn('Skye is not in this abilities pack; her abilities stay on the floor.', error);
    return null;
  });
  const miks = await loadAbilityAssets(pack, MIKS_MODELS, MIKS_ROLES).catch(error => {
    console.warn('Miks is not in this abilities pack; his abilities stay on the floor.', error);
    return null;
  });
  const vyse = await loadAbilityAssets(pack, VYSE_MODELS, VYSE_ROLES).catch(error => {
    console.warn('Vyse is not in this abilities pack; her abilities stay on the floor.', error);
    return null;
  });
  const breach = await loadAbilityAssets(pack, BREACH_MODELS, BREACH_ROLES).catch(error => {
    console.warn('Breach is not in this abilities pack; his abilities stay on the floor.', error);
    return null;
  });
  const waylay = await loadAbilityAssets(pack, WAYLAY_MODELS, WAYLAY_ROLES).catch(error => {
    console.warn('Waylay is not in this abilities pack; her abilities stay on the floor.', error);
    return null;
  });
  return {
    raze,
    sova,
    clove,
    cypher,
    reyna,
    chamber,
    meddle,
    fade,
    omen,
    phoenix,
    kayo,
    deadlock,
    devour,
    killjoy,
    gekko,
    hush,
    yoru,
    sage,
    jett,
    brimstone,
    neon,
    tejo,
    veto,
    skye,
    miks,
    vyse,
    breach,
    waylay,
    kinds: new Set([...RAZE_KINDS, ...(sova ? SOVA_KINDS : []), ...(clove ? CLOVE_KINDS : []), ...(cypher ? CYPHER_KINDS : []), ...(reyna ? REYNA_KINDS : []), ...(chamber ? CHAMBER_KINDS : []), ...(meddle ? MEDDLE_KINDS : []), ...(fade ? FADE_KINDS : []), ...(omen ? OMEN_KINDS : []), ...(phoenix ? PHOENIX_KINDS : []), ...(kayo ? KAYO_KINDS : []), ...(deadlock ? DEADLOCK_KINDS : []), ...(devour ? DEVOUR_KINDS : []), ...(killjoy ? KILLJOY_KINDS : []), ...(gekko ? GEKKO_KINDS : []), ...(hush ? HUSH_KINDS : []), ...(yoru ? YORU_KINDS : []), ...(sage ? SAGE_KINDS : []), ...(jett ? JETT_KINDS : []), ...(brimstone ? BRIMSTONE_KINDS : []), ...(neon ? NEON_KINDS : []), ...(tejo ? TEJO_KINDS : []), ...(veto ? VETO_KINDS : []), ...(skye ? SKYE_KINDS : []), ...(miks ? MIKS_KINDS : []), ...(vyse ? VYSE_KINDS : []), ...(breach ? BREACH_KINDS : []), ...(waylay ? WAYLAY_KINDS : [])]),
    dispose() { raze.dispose(); sova?.dispose(); clove?.dispose(); cypher?.dispose(); reyna?.dispose(); chamber?.dispose(); meddle?.dispose(); fade?.dispose(); omen?.dispose(); phoenix?.dispose(); kayo?.dispose(); deadlock?.dispose(); devour?.dispose(); killjoy?.dispose(); gekko?.dispose(); hush?.dispose(); yoru?.dispose(); sage?.dispose(); jett?.dispose(); brimstone?.dispose(); neon?.dispose(); tejo?.dispose(); veto?.dispose(); skye?.dispose(); miks?.dispose(); vyse?.dispose(); breach?.dispose(); waylay?.dispose(); },
  };
}

/** The layer's maker for `stage.addLayer`: `assets` from loadLayerAssets, `source()` → { t, shapes } | null. */
export function abilityLayer(assets, source) {
  return stage => {
    const fx = createFx(stage);
    const agents = {};
    const raze = createRaze(fx, assets.raze);
    for (const kind of RAZE_KINDS) agents[kind] = raze;
    if (assets.sova) {
      const sova = createSova(fx, assets.sova, stage.sonar);
      for (const kind of SOVA_KINDS) agents[kind] = sova;
    }
    if (assets.clove) {
      const clove = createClove(fx, assets.clove, stage);
      for (const kind of CLOVE_KINDS) agents[kind] = clove;
    }
    if (assets.cypher) {
      const cypher = createCypher(fx, assets.cypher, stage, raze.streamerBehind);
      for (const kind of CYPHER_KINDS) agents[kind] = cypher;
    }
    if (assets.reyna) {
      const reyna = createReyna(fx, assets.reyna, raze.streamerBehind);
      for (const kind of REYNA_KINDS) agents[kind] = reyna;
    }
    if (assets.chamber) {
      const chamber = createChamber(fx, assets.chamber, stage);
      for (const kind of CHAMBER_KINDS) agents[kind] = chamber;
    }
    if (assets.meddle) {
      const meddle = createMeddle(fx, assets.meddle);
      for (const kind of MEDDLE_KINDS) agents[kind] = meddle;
    }
    if (assets.fade) {
      const fade = createFade(fx, assets.fade, stage);
      for (const kind of FADE_KINDS) agents[kind] = fade;
    }
    if (assets.omen) {
      const omen = createOmen(fx, assets.omen, stage);
      for (const kind of OMEN_KINDS) agents[kind] = omen;
    }
    if (assets.phoenix) {
      const phoenix = createPhoenix(fx, assets.phoenix, stage);
      for (const kind of PHOENIX_KINDS) agents[kind] = phoenix;
    }
    if (assets.kayo) {
      const kayo = createKayo(fx, assets.kayo, stage);
      for (const kind of KAYO_KINDS) agents[kind] = kayo;
    }
    if (assets.deadlock) {
      const deadlock = createDeadlock(fx, assets.deadlock, stage);
      for (const kind of DEADLOCK_KINDS) agents[kind] = deadlock;
    }
    if (assets.devour) {
      const devour = createDevour(fx, assets.devour);
      for (const kind of DEVOUR_KINDS) agents[kind] = devour;
    }
    if (assets.killjoy) {
      const killjoy = createKilljoy(fx, assets.killjoy, stage);
      for (const kind of KILLJOY_KINDS) agents[kind] = killjoy;
    }
    if (assets.gekko) {
      const gekko = createGekko(fx, assets.gekko, stage);
      for (const kind of GEKKO_KINDS) agents[kind] = gekko;
    }
    if (assets.hush) {
      const hush = createHush(fx, assets.hush, stage);
      for (const kind of HUSH_KINDS) agents[kind] = hush;
    }
    if (assets.yoru) {
      const yoru = createYoru(fx, assets.yoru, stage);
      for (const kind of YORU_KINDS) agents[kind] = yoru;
    }
    if (assets.sage) {
      const sage = createSage(fx, assets.sage, stage);
      for (const kind of SAGE_KINDS) agents[kind] = sage;
    }
    if (assets.jett) {
      const jett = createJett(fx, assets.jett, stage);
      for (const kind of JETT_KINDS) agents[kind] = jett;
    }
    if (assets.brimstone) {
      const brimstone = createBrimstone(fx, assets.brimstone, stage);
      for (const kind of BRIMSTONE_KINDS) agents[kind] = brimstone;
    }
    if (assets.neon) {
      const neon = createNeon(fx, assets.neon, stage);
      for (const kind of NEON_KINDS) agents[kind] = neon;
    }
    if (assets.tejo) {
      const tejo = createTejo(fx, assets.tejo, stage);
      for (const kind of TEJO_KINDS) agents[kind] = tejo;
    }
    if (assets.veto) {
      const veto = createVeto(fx, assets.veto, stage);
      for (const kind of VETO_KINDS) agents[kind] = veto;
    }
    if (assets.skye) {
      const skye = createSkye(fx, assets.skye, stage);
      for (const kind of SKYE_KINDS) agents[kind] = skye;
    }
    if (assets.miks) {
      const miks = createMiks(fx, assets.miks, stage);
      for (const kind of MIKS_KINDS) agents[kind] = miks;
    }
    if (assets.vyse) {
      const vyse = createVyse(fx, assets.vyse, stage);
      for (const kind of VYSE_KINDS) agents[kind] = vyse;
    }
    if (assets.breach) {
      const breach = createBreach(fx, assets.breach, stage);
      for (const kind of BREACH_KINDS) agents[kind] = breach;
    }
    if (assets.waylay) {
      const waylay = createWaylay(fx, assets.waylay, stage);
      for (const kind of WAYLAY_KINDS) agents[kind] = waylay;
    }
    // Each shape is drawn on its own: one that throws is left out from then on (said once in the console),
    // and the rest of the replay goes on. Thrown out of update(), the error would stop the stage's loop.
    const broken = new Set();
    return {
      update() {
        fx.begin();
        const now = source();
        if (now) for (const shape of now.shapes) {
          const agent = agents[shape.kind];
          if (!agent || broken.has(shape.effect)) continue;
          try { agent.draw(shape, now.t); }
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
