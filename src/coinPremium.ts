// v161: premium jetpack coin from the supplied artwork. Diameter 0.84 m, faces +Z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function makeCoinGeometry(): THREE.BufferGeometry {
  // textured 3D coin: the artwork on both faces, the gold of its rim on the edge
  const front = new THREE.CircleGeometry(0.42, 40).translate(0, 0, 0.06);
  const back = new THREE.CircleGeometry(0.42, 40).translate(0, 0, 0.06).rotateY(Math.PI);
  const side = new THREE.CylinderGeometry(0.41, 0.41, 0.12, 40, 1, true).rotateX(Math.PI / 2);
  const uv = side.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.05);
  const g = mergeGeometries([front, back, side]);
  g.computeBoundingSphere();
  return g;
}

export function makeCoinMaterial(): THREE.Material {
  const map = new THREE.TextureLoader().load('tex/coin_star.webp');
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshBasicMaterial({ map, alphaTest: 0.4, fog: false });
}
