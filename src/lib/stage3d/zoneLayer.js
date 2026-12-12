// The callout grids on the 3D stage (docs/plays-editor-v2.md §2.40): each picked callout's grid lies on the
// real floor, ramps and platforms included, where the canvas's one flat floor would slide off the walls.
// Made by the stage (`stage.addLayer`), it asks `source` each frame for the grids to show.

import * as THREE from 'three/webgpu';
import { Fn, attribute, min, positionLocal, uniform, userData, vec3, vec4 } from 'three/tsl';
import { ZONE_GRID_M, roomTop } from '../calloutZones.ts';
import { zoneMesh } from './zoneMesh.ts';

/** A grid line's width (m), and the least it shows on screen (px). */
const LINE_M = 0.1, LINE_PX = 2, LINE_MOST = 6;
const LOOK = {
  on: { fill: 0.22, lines: 1 },
  hover: { fill: 0.12, lines: 0.6 },
};

/** The layer's maker for `stage.addLayer`: `source()` gives the marks (`key`, `loops` and `rooms` in metres, `color`, `look`). */
export function zoneLayer(source) {
  return kit => {
    const width = uniform(LINE_M);
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    const material = () => {
      const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true });
      m.colorNode = Fn(() => vec4(kit.untone(min(tint, vec3(0.92))), alpha))();
      return m;
    };
    const fillMaterial = material(), lineMaterial = material();
    lineMaterial.positionNode = positionLocal.add(attribute('side', 'vec3').mul(width));
    /** A zone's two geometries, kept by its key: built once a map. */
    const shapes = new Map();
    const shapeOf = mark => {
      let shape = shapes.get(mark.key);
      if (!shape) {
        const xs = mark.loops.flat().map(p => p[0]), ys = mark.loops.flat().map(p => p[1]);
        const floor = kit.surfaceUnder([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], (x, y) => roomTop(mark.rooms, x, y));
        const { lines, fill } = zoneMesh(mark.loops, ZONE_GRID_M, floor);
        const lineGeometry = new THREE.BufferGeometry(), fillGeometry = new THREE.BufferGeometry();
        lineGeometry.setAttribute('position', new THREE.BufferAttribute(lines.position, 3));
        lineGeometry.setAttribute('side', new THREE.BufferAttribute(lines.side, 3));
        lineGeometry.setIndex(new THREE.BufferAttribute(lines.index, 1));
        fillGeometry.setAttribute('position', new THREE.BufferAttribute(fill.position, 3));
        fillGeometry.setIndex(new THREE.BufferAttribute(fill.index, 1));
        fillGeometry.computeBoundingSphere();
        lineGeometry.boundingSphere = fillGeometry.boundingSphere;
        shape = { lineGeometry, fillGeometry, centre: fillGeometry.boundingSphere.center.toArray() };
        shapes.set(mark.key, shape);
      }
      return shape;
    };
    let shown = null, meshes = [];
    const clear = () => { for (const mesh of meshes) kit.scene.remove(mesh); meshes = []; };
    const show = marks => {
      clear();
      marks.forEach((mark, i) => {
        const shape = shapeOf(mark), look = LOOK[mark.look] ?? LOOK.on;
        const n = parseInt(mark.color.slice(1), 16);
        const rgb = new THREE.Vector3((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
        const add = (geometry, mat, a, order) => {
          const mesh = new THREE.Mesh(geometry, mat);
          mesh.userData = { tint: rgb, alpha: a, centre: shape.centre };
          // Under the abilities (they count up from 1), the lines over every fill.
          mesh.renderOrder = order;
          kit.scene.add(mesh);
          meshes.push(mesh);
        };
        add(shape.fillGeometry, fillMaterial, look.fill, -0.9 + i * 1e-4);
        add(shape.lineGeometry, lineMaterial, look.lines, -0.5 + i * 1e-4);
      });
    };
    return {
      update() {
        const marks = source();
        if (marks !== shown) { shown = marks; show(marks); }
        if (meshes.length > 0) width.value = LINE_M * kit.grown(LINE_M, LINE_PX, meshes[0].userData.centre, LINE_MOST);
      },
      dispose() {
        clear();
        for (const { lineGeometry, fillGeometry } of shapes.values()) { lineGeometry.dispose(); fillGeometry.dispose(); }
        shapes.clear();
        fillMaterial.dispose(); lineMaterial.dispose();
      },
    };
  };
}
