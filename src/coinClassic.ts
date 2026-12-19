// The classic round gold coin: a revolved profile (raised rim, slightly recessed face) painted with vertex colours.
// Face looks towards +Z, diameter 0.84 m, thickness 0.14 m, centred on the origin: a drop-in replacement for coinGeo.ts.
import * as THREE from 'three';

const PROFILE: Array<[number, number]> = [
  [0, -0.045], [0.31, -0.045], [0.33, -0.07], [0.42, -0.07], [0.42, 0.07], [0.33, 0.07], [0.31, 0.045], [0, 0.045],
];

export function makeClassicCoinGeometry(): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(PROFILE.map(([r, h]) => new THREE.Vector2(r, h)), 28);
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const faceIn = new THREE.Color(0xfff2a6);
  const faceOut = new THREE.Color(0xffc82e);
  const rimTop = new THREE.Color(0xffd94d);
  const slope = new THREE.Color(0xe39a14);
  const side = new THREE.Color(0xc27f0c);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getZ(i));
    const h = Math.abs(pos.getY(i));
    if (r <= 0.315 && h < 0.05) c.copy(faceIn).lerp(faceOut, Math.min(1, r / 0.31));
    else if (r >= 0.415) c.copy(side);
    else if (h > 0.065) c.copy(rimTop);
    else c.copy(slope);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.rotateX(Math.PI / 2); // axis along Z: the face looks at the player
  return g;
}
