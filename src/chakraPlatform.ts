import * as THREE from 'three';

/** v66: the hero's platform. Local units: 1.4 m radius, top face at y 0.4 (the same size convention as models/stage.glb). */
export function makeChakraPlatform(): THREE.Group {
  const g = new THREE.Group();
  const tex = new THREE.TextureLoader().load('tex/chakra_top.webp');
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const std = (color: number, emissive: number, metal = 0.55, rough = 0.35) => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 0.6, metalness: metal, roughness: rough });
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], y: number) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; g.add(m); return m; };
  const flat = (m: THREE.Mesh) => { m.rotation.x = Math.PI / 2; return m; };
  put(new THREE.CylinderGeometry(1.44, 1.5, 0.24, 72), std(0x0b1d52, 0x06123a), 0.12); // dark plinth
  flat(put(new THREE.TorusGeometry(1.46, 0.045, 12, 96), std(0xffc83a, 0x8a5600, 0.8, 0.25), 0.25)); // gold ring
  put(new THREE.CylinderGeometry(1.36, 1.42, 0.12, 72), std(0x1d56d8, 0x0d3aa0), 0.3); // blue step
  const top = put(new THREE.CylinderGeometry(1.32, 1.32, 0.05, 96), [
    std(0x1d56d8, 0x0d3aa0),
    new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.55, metalness: 0.15, roughness: 0.5, transparent: false }),
    std(0x0b1d52, 0x06123a),
  ], 0.375); // the baked Chakra on top (top cap = material 1)
  top.rotation.y = 0;
  flat(put(new THREE.TorusGeometry(1.33, 0.03, 12, 96), new THREE.MeshBasicMaterial({ color: 0x9ff4ff }), 0.4)); // cyan edge glow
  const halo = flat(put(new THREE.TorusGeometry(1.62, 0.035, 12, 96), new THREE.MeshBasicMaterial({ color: 0x4fd8ff, transparent: true, opacity: 0.55, depthWrite: false }), 0.03));
  halo.name = 'halo';
  return g;
}
