// The game's ability models and textures out of the abilities pack (abilityPack.ts), as three.js
// geometry and textures (docs/plays-editor-v2.md §2.39): the page's gameModel() and gameTexture(), reading
// the pack on this device instead of a folder on a server. A model keeps Unreal's axes and centimetres
// (ref), its UVs and its sections; a texture is the PNG as the page used it (no colour space: the effects
// untone their own colours), repeating where the page's table says.

import * as THREE from 'three/webgpu';

const loadImage = blob =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('A picture in the abilities pack could not be read.')); };
    img.src = url;
  });

/** The models and textures named, from the opened pack; throws a sentence when the pack lacks one. */
export async function loadAbilityAssets(pack, modelNames, roleNames) {
  const models = {}, tex = {};
  await Promise.all(modelNames.map(async name => {
    const meta = pack.header.models[name];
    if (!meta) throw new Error(`The abilities pack has no ${name} model: import a newer one in Settings → 3D packs.`);
    const [ref, uv, indices, bone] = await Promise.all(['ref', 'uv', 'indices', 'bone'].map(part => pack.modelPart(name, part)));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ref), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
    g.computeVertexNormals();
    for (const s of meta.sections) g.addGroup(s.first, s.triangles * 3, s.material);
    // Baked poses (the Prowler's run, leap and bite): each frame every vertex's place, by the pose's name.
    const poses = {};
    await Promise.all(Object.keys(meta.parts).filter(part => part.startsWith('pose.')).map(async part => {
      poses[part.slice(5)] = new Float32Array(await pack.modelPart(name, part));
    }));
    // A rig (Killjoy's devices): each bone's way through each movement.
    const moves = meta.rig ? new Float32Array(await pack.modelPart(name, 'rig')) : null;
    models[name] = { meta, geometry: g, bone: bone ? new Uint8Array(bone) : null, poses, rig: meta.rig ?? null, moves };
  }));
  await Promise.all(roleNames.map(async role => {
    const found = pack.role(role);
    if (!found) throw new Error(`The abilities pack has no ${role} texture: import a newer one in Settings → 3D packs.`);
    const t = new THREE.Texture(await loadImage(found.png));
    t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8;
    t.wrapS = t.wrapT = found.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.needsUpdate = true;
    tex[role] = t;
  }));
  return {
    models,
    tex,
    dispose() {
      for (const m of Object.values(models)) m.geometry.dispose();
      for (const t of Object.values(tex)) t.dispose();
    },
  };
}
