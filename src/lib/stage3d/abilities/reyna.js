// Reyna in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Leer (C:\Claude-tools\map-3d\index.html,
// 2026-12-08), drawn from the shapes reynaShapes.ts makes out of the replay file. The eye is the game's own
// (Vampire_C_EyeGlobe, from the abilities pack, with its veins and the tar's streaks); the effects round it are
// rebuilt from the game's numbers, as the page does:
//
// Leer: Vampire_C_Orb and its projectile, birth and death systems. The effect runs at 1.75 times the game's
// clock (CustomTimeDilation), so the game's effect times are divided by 1.75 here. Thrown, it is a small eye
// trailing tar; born where it stops, two swirls close in round it with its flashes and shockwave, the eye
// swells in and stares at the camera, pulsing; when it goes, two dark poofs and a pink flash. The tar and the
// swirls are Raze's streamer in Leer's colours, the poofs her puffs: Raze is always in a pack that is used.

import {
  Fn, texture, vec2, vec3, vec4, mix, clamp, smoothstep, max, pow, positionLocal, userData, uv as meshUV,
} from 'three/tsl';
import { add3, sub3, mul3, crossJ, normJ, axes, lerp, clampJ, curve, rnd, seedOf, easeOut3, trackAt } from './fx.js';

/** The pack's model Reyna needs, and the textures by role. */
export const REYNA_MODELS = ['leer-eyeglobe'];
export const REYNA_ROLES = ['tear', 'tar90'];
/** The shapes' kinds Reyna draws. */
export const REYNA_KINDS = ['leer'];

const LEER = { dilation: 1.75, eyeM: 0.226 * 1.5 * 1.676, flight: 0.78 / (1.5 * 1.676) };
const PINK = [1, 0.35, 0.85], VIOLET = [0.6, 0.18, 0.95], DEEP = [0.2, 0.02, 0.32];

/**
 * Reyna's draws on the effects kit `fx`, with the pack's `assets`; `streamerBehind` is Raze's (the tar behind
 * the thrown eye). Her swirls and poofs use Raze's streamer and puff pools.
 */
export function createReyna(fx, assets, streamerBehind) {
  const { untone, overlay, take, place, glow, ribbon, facingSquare, grown, eyeRight, eyeUp, eyeBack, eyeAt } = fx;
  const tex = assets.tex, models = assets.models;

  /**
   * Leer's eye on the game's EyeGlobe (a half ball along x, 22.6 cm; u round it, v from the middle out), turned
   * to the eye: Vampire_C_EyeGlobe's dark globe with the tear-away veins running out in its violet (ColorB) and
   * its outline (power 10); the iris glow and the slit pupil (E_Glow and IdelEye, pulsing as the game spawns
   * them); the shine (Eye_Shine, up and to the left); the tar's black streaks round it (TarGlide, Wraith_4Xtile90).
   */
  function leerEyeMaterial(tear, tar) {
    const m = overlay();
    const clock = userData('clock', 'float'), alpha = userData('alpha', 'float'), pupil = userData('pupil', 'float'), iris = userData('iris', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), u = st.x, v = st.y;
      const p = positionLocal.yz.div(22.6);   // across the eye: y to the right, z up
      const veins = clamp(texture(tear, vec2(u, v.mul(0.6).sub(clock))).r.mul(3), 0, 1).mul(smoothstep(0.12, 0.8, v));
      let c = mix(vec3(0.07, 0.015, 0.13), vec3(0.78, 0.3, 1), veins.mul(0.85));
      c = mix(c, vec3(0.88, 0.42, 1), clamp(pow(v, 10).mul(2), 0, 1));
      const r = p.length(), glowing = smoothstep(0.1, 0.42, r.div(iris)).oneMinus();
      c = mix(c, vec3(1, 0.36, 0.86), glowing);
      c = mix(c, vec3(1, 0.86, 0.98), pow(glowing, 3).mul(0.55));
      const slit = vec2(p.x.div(pupil.mul(0.055)), p.y.div(pupil.mul(0.2))).length();
      c = mix(c, vec3(0.03, 0, 0.05), smoothstep(0.7, 1, slit).oneMinus());
      c = mix(c, vec3(1), smoothstep(0.02, 0.15, p.sub(vec2(-0.34, 0.36)).length()).oneMinus().mul(0.75));
      const streak = texture(tar, vec2(u.mul(2).add(clock.mul(0.15)), v.mul(0.8).sub(clock.mul(0.5)))).r;
      const tarA = smoothstep(0.5, 0.95, v).mul(smoothstep(0.4, 0.8, streak));
      c = mix(c, vec3(0.025, 0, 0.045), tarA.mul(0.9));
      return vec4(untone(c), max(smoothstep(0.9, 1, v).oneMinus(), tarA).mul(alpha));
    })();
    return m;
  }

  fx.simplePool('leerEye', models['leer-eyeglobe'].geometry, leerEyeMaterial(tex.tear, tex.tar90), () => ({ clock: 0, alpha: 1, pupil: 1, iris: 1 }));

  /** Leer's eye at `at`, `r` metres across its rim, turned to the eye; `clock` in the effect's own seconds. */
  function drawLeerEye(at, r, clock, alpha) {
    const k = r / 22.6, toEye = normJ(sub3(eyeAt(), at));
    const mesh = place(take('leerEye'), axes(mul3(eyeBack.toArray(), k), mul3(eyeRight.toArray(), k), mul3(eyeUp.toArray(), k), add3(at, mul3(toEye, r * 0.3))));
    // IdelEye and E_Glow: a new one every 0.2 s, living 0.25 s and swelling to twice its size before it goes.
    const a = (clock % 0.2) / 0.25, prev = a + 0.8, size = x => (x >= 1 ? 0 : curve([1, 2.003, 0], x));
    const pulse = Math.max(size(a), size(prev));
    Object.assign(mesh.userData, { clock, alpha, pupil: 0.55 + 0.45 * pulse, iris: 0.6 + 0.4 * pulse });
  }

  /** Reyna's Leer: thrown as a small eye trailing tar, born where it stops (swirl, flashes), the eye, then its death poof. */
  function drawLeer(g, t, seed) {
    const D = LEER.dilation;
    if (t < g.open) {
      const now = trackAt(g.track, t);
      if (!now) return;
      const grow = grown(0.35, 10, now.p, 6), clock = (t - g.launch) / 1000 * D;
      glow(now.p, 0.22 * grow, [1, 0.8, 1], PINK, DEEP, 0.55);
      drawLeerEye(now.p, LEER.eyeM * LEER.flight * grow, clock, 1);
      streamerBehind(g, g.launch, t, t, 300, () => 0.1 * grow, { head: VIOLET, mid: DEEP, tail: [0.06, 0, 0.1] }, 0.85);
      return;
    }
    const at = g.at, grow = grown(LEER.eyeM * 2, 22, at, 4);
    if (t >= g.close) {
      // Vampire_C_Orb_Death: two dark poofs (1.5 m and 1 m, growing to 1.84×), the pink flash, embers.
      const e = (t - g.close) / 1000 * D;
      for (const [size, life, i] of [[1.5, 0.45, 0], [1, 0.4, 1]]) {
        const pl = e / life;
        if (pl >= 1) continue;
        const r = size / 2 * lerp(0.2, 1.843, Math.sqrt(pl)) * Math.min(grow, 2), spin = rnd(seed, 500 + i) * 6.283;
        const mesh = place(take('puff'), facingSquare(r, r, at, 0, r * 0.5));
        mesh.userData.turn.set(Math.cos(spin), Math.sin(spin));
        mesh.userData.hot.set(...VIOLET); mesh.userData.edge.set(...DEEP);
        Object.assign(mesh.userData, { alpha: 1 - pl, dissolve: pl * 0.8 });
      }
      const fl = e / 0.2;
      if (fl < 1) glow(at, 0.2 * curve([0, 6.821, 0], fl) * Math.min(grow, 2), [1, 0.85, 1], PINK, DEEP, 0.9);
      return;
    }
    const e = (t - g.open) / 1000 * D;   // the effect's own clock
    // GlowBackground: the dim violet glow behind it all.
    glow(at, 1.1 * grow, VIOLET, DEEP, [0.05, 0, 0.08], 0.35 * clampJ(e / 0.3, 0, 1));
    // The birth: the swirls (Vampire_C_Ribbon_Birth, 0.8 s) closing in round where it is born, the core till 0.5 s.
    if (e < 0.8) {
      const f = normJ(sub3(eyeAt(), at)), right = normJ(crossJ(eyeUp.toArray(), f)), upv = crossJ(f, right);
      for (let j = 0; j < 2; j++) {
        const points = [], half = [], head = e / 0.8, phase = j * Math.PI + rnd(seed, 520) * 6.283;
        for (let i = 0; i <= 24; i++) {
          const q = Math.max(0, head - i / 24 * 0.6), ang = phase + q * 3 * Math.PI, rad = lerp(1.8, 0.35, q) * Math.min(grow, 2);
          points.push(add3(at, add3(mul3(right, Math.cos(ang) * rad), mul3(upv, Math.sin(ang) * rad))));
          half.push(0.09 * Math.min(grow, 2) * (1 - i / 26));
        }
        ribbon('streamer', points, half, { head: [1, 0.75, 0.95], mid: PINK, tail: VIOLET, alpha: Math.min(1, 2 * (1 - head)), clock: e, length: 4, from: 0, reach: 1 });
      }
    }
    if (e < 0.5) drawLeerEye(at, LEER.eyeM * LEER.flight * grow, e, 1);
    // Birth_Glow_Burst: a flash at once (16 cm, swelling 12.5×) and a bigger one at 0.65 s (40 cm); the shockwave at 0.7 s.
    for (const [startE, size, alpha] of [[0, 0.16, 0.7], [0.65, 0.4, 0.7]]) {
      const fl = (e - startE) / 0.2;
      if (fl >= 0 && fl < 1) glow(at, size / 2 * curve([1, 12.514, 0], fl) * Math.min(grow, 2), [1, 0.85, 1], PINK, DEEP, alpha);
    }
    const sw = (e - 0.7) / 0.2;
    if (sw >= 0 && sw < 1) glow(at, 1.7 * (0.6 + 0.4 * sw) * Math.min(grow, 2), [1, 0.6, 0.95], PINK, VIOLET, 0.5 * (1 - sw));
    // The eye: from 0.72 s, swelling in from half its size.
    if (e >= 0.5) {
      const k = e < 0.72 ? 0.5 * clampJ((e - 0.5) / 0.22, 0, 1) : lerp(0.5, 1, easeOut3((e - 0.72) / 0.25));
      drawLeerEye(at, LEER.eyeM * Math.max(k, LEER.flight) * grow, e, 1);
    }
  }

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      if (shape.kind === 'leer') drawLeer(shape, t, seedOf(`effect:${shape.effect}`));
    },
  };
}
