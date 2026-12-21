import { BOARDS } from './boards';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

/** A model re-centred so its origin is the middle of its footprint and its feet sit on y = 0. */
export interface Prepped {
  obj: THREE.Group;
  w: number; // size along x
  h: number; // size along y
  d: number; // size along z
  siren?: 'police' | 'ambulance'; // New City emergency traffic only
}
export interface BuildingTpl extends Prepped {
  kind: 'house' | 'city';
  /** v85: only used on this map (the New City); buildings without it belong to the Trackoo map */
  only?: 'city';
}

export function prep(scene: THREE.Object3D, scale = 1, yaw = 0): Prepped {
  const inner = new THREE.Group();
  inner.add(scene);
  inner.scale.setScalar(scale);
  inner.rotation.y = yaw;
  const wrap = new THREE.Group();
  wrap.add(inner);
  wrap.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(wrap);
  inner.position.set(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  wrap.updateMatrixWorld(true);
  return { obj: wrap, w: b.max.x - b.min.x, h: b.max.y - b.min.y, d: b.max.z - b.min.z };
}

export interface Kit {
  parts: Record<string, THREE.Object3D>;
  houses: THREE.Object3D[];
}
export const PASS_STYLES = ['city', 'subway', 'bullet']; // 'double' has no colour (all white)
export const LOCOS = ['locomotive-a', 'locomotive-b', 'locomotive-c', 'diesel-a'];
export const CARS = ['box', 'container-red', 'container-green', 'container-blue', 'tank', 'coal'];
const HOUSES = 'abcdefghijkl'.split('').map((c) => `building-type-${c}`);
// 'subway' and 'bullet' cars all have one flat roof height each, so the runner's feet rest exactly on top of them.
export const WALK_FAMILIES = ['subway', 'bullet'];
const WALK_PARTS = WALK_FAMILIES.flatMap((f) => ['a', 'b', 'c'].map((x) => `train-electric-${f}-${x}`));
const KIT_TRAIN_PARTS = [...LOCOS.map((n) => `train-${n}`), ...CARS.map((n) => `train-carriage-${n}`), ...WALK_PARTS];
// Models added later come straight from the Kenney pack (1.8x smaller than the ones already in the game)
const isSmallKit = (n: string) => /double|diesel-box|locomotive-passenger|tank-large/.test(n) || n === 'train-carriage-flatbed';
// Extra single models (public/models/extra/)
const EXTRA_BUILDINGS: [string, 'city', 'city'?][] = [
  ['city-big', 'city'],
  ['city-brown', 'city'],
  ['city-green', 'city'],
  ['city-red', 'city'],
  ['kay-building', 'city'],
  ['kenney-small', 'city'],
  // v85: four stylised low-poly houses from the supplied ghetto pack: ONLY on the New City map (facade turned to +z inside the files)
  ['ghetto-1', 'city', 'city'],
  ['ghetto-2', 'city', 'city'],
  ['ghetto-3', 'city', 'city'],
  ['ghetto-4', 'city', 'city'],
  // v89: six buildings cut from the supplied building_pack.glb (textures 256 px, 1.2 MB instead of 10.6 MB): New City only
  ['bpack-1', 'city', 'city'],
  ['bpack-2', 'city', 'city'],
  ['bpack-3', 'city', 'city'],
  ['bpack-4', 'city', 'city'],
  ['bpack-5', 'city', 'city'],
  ['bpack-6', 'city', 'city'],
];

// Kenney City Kit (Commercial + Industrial) buildings: public/models/commercial/ and public/models/industrial/
const CITY_KIT_BUILDINGS: string[] = [
  ...['a', 'b', 'd', 'g', 'i', 'k', 'm', 'skyscraper-a', 'skyscraper-c'].map((n) => `commercial/building-${n}`),
  ...['a', 'c', 'e', 'g', 'k', 'o'].map((n) => `industrial/building-${n}`),
];

/** Roadside street life (public/models/props.glb, 0.5 MB): parked cars, bus, van, bus stop, bench, hydrant, cone, dumpster, fence. */
export interface PropTpl extends Prepped {
  vehicle: boolean;
  big?: boolean; // v102: tall enough for the road convoys
  road?: boolean; // v125: false for curbside cycles/rickshaws; never scale them into road obstacles
  only?: 'city'; // New City map only
}
function lite(root: THREE.Object3D, unlit = false, lift = false) {
  // cheap Lambert materials instead of PBR (faster on phones); colour + texture are kept
  const cache = new Map<THREE.Material, THREE.Material>();
  // v107: a model saved without normals (the jetpack) renders pure black with a lit material
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry;
    if (g && !g.getAttribute('normal')) g.computeVertexNormals();
  });
  const conv = (mt: THREE.Material): THREE.Material => {
    let c = cache.get(mt);
    if (!c) {
      const s = mt as THREE.MeshStandardMaterial;
      const params = {
        map: s.map ?? null,
        color: s.map ? new THREE.Color(0xffffff) : (s.color ? s.color.clone() : new THREE.Color(0xffffff)),
        transparent: s.transparent,
        opacity: s.opacity,
        alphaTest: s.alphaTest,
        vertexColors: s.vertexColors,
        depthWrite: s.depthWrite,
        side: s.side === THREE.DoubleSide ? THREE.DoubleSide : THREE.FrontSide,
        fog: !unlit,
      };
      if (lift && !s.map && params.color.r + params.color.g + params.color.b < 0.45) params.color.set(0x6b7482); // v125: buildings never render pitch black
      if (s.map) s.map.colorSpace = THREE.SRGBColorSpace; // v125: keep imported vehicle/building textures from rendering too dark
      c = unlit ? new THREE.MeshBasicMaterial(params) : new THREE.MeshLambertMaterial(params);
      cache.set(mt, c);
    }
    return c;
  };
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = Array.isArray(m.material) ? m.material.map(conv) : conv(m.material);
  });
}

/** v128: some New City GLBs contain an untextured default material that exports as a solid red placeholder.
 * Keep authored named red paint, but replace only unnamed/default red fallback materials with a neutral city material. */
function repairNewCityFallbackMaterials(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const repair = (material: THREE.Material): THREE.Material => {
      const m = material as THREE.MeshStandardMaterial;
      const name = (m.name || '').trim().toLowerCase();
      const c = m.color;
      const isDefaultName = !name || name === 'material' || name === 'defaultmaterial' || name.includes('missing') || name.includes('placeholder');
      const isSolidRedFallback = !m.map && !!c && c.r > 0.72 && c.g < 0.18 && c.b < 0.18;
      if (isDefaultName && isSolidRedFallback) {
        return new THREE.MeshLambertMaterial({ color: 0x9aa6b2, side: m.side, fog: true });
      }
      return material;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(repair) : repair(mesh.material);
  });
}

// name in props.glb -> how to scale it: 'z' = real length in metres, 'y' = real height, 'x' = real width
const PROP_SPECS: [string, 'x' | 'y' | 'z', number, boolean, number][] = [
  // name, axis, metres, vehicle, how many times it is put in the random bag
  ['car', 'z', 4.2, true, 3],
  ['suv', 'z', 4.4, true, 2],
  ['van', 'z', 4.8, true, 2],
  ['bus', 'z', 9.5, true, 1],
  ['busstop', 'y', 2.7, false, 1],
  ['bench', 'x', 1.8, false, 1],
  ['hydrant', 'y', 0.8, false, 1],
  ['cone', 'y', 0.7, false, 2],
  ['dumpster', 'y', 1.4, false, 1],
  ['fencepiece', 'x', 1.8, false, 1],
];
/** pavement scenery from the supplied models: NYC subway entrance, stop sign, hazard barriers */
async function loadExtraProps(gl: GLTFLoader): Promise<PropTpl[]> {
  const out: PropTpl[] = [];
  const specs: [string, 'x' | 'y', number, number][] = [
    ['subway-entrance', 'x', 3.4, 2],
    ['stop-sign', 'y', 2.6, 2],
    ['barrier-large', 'x', 3.2, 1],
  ];
  await Promise.all(
    specs.map(async ([n, axis, metres, times]) => {
      try {
        const g = await gl.loadAsync(`models/extras/${n}.glb`);
        lite(g.scene);
        const p0 = prep(g.scene, 1);
        const k = metres / Math.max(1e-4, axis === 'x' ? p0.w : p0.h);
        const p = prep(g.scene, k);
        for (let i = 0; i < times; i++) out.push({ ...p, vehicle: false });
      } catch (e) {
        console.warn('[Assets] extra prop missing:', n, e);
      }
    }),
  );
  return out;
}


/** v131: some car GLBs are saved tilted (every part carries a slanted rotation): the car looks nose-up / turned and its box is 3-4 m wide.
 * Find the three main axes of the vertices (length, width, height) and turn the car so length = z (front +z), height = y. Cars that are already
 * straight (rotation < 3 degrees) are left exactly as they were. */
function straightenCar(scene: THREE.Object3D): THREE.Object3D {
  scene.updateMatrixWorld(true);
  const P: number[] = [];
  const v = new THREE.Vector3();
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    const pos = m.isMesh ? (m.geometry.attributes.position as THREE.BufferAttribute | undefined) : undefined;
    if (!pos) return;
    const step = Math.max(1, Math.floor(pos.count / 500));
    for (let i = 0; i < pos.count; i += step) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); P.push(v.x, v.y, v.z); }
  });
  const holder = new THREE.Group();
  holder.add(scene);
  const n = P.length / 3;
  if (n < 30) return holder;
  const mean = [0, 0, 0];
  for (let i = 0; i < P.length; i += 3) { mean[0] += P[i]; mean[1] += P[i + 1]; mean[2] += P[i + 2]; }
  for (let k = 0; k < 3; k++) mean[k] /= n;
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < P.length; i += 3) {
    const d = [P[i] - mean[0], P[i + 1] - mean[1], P[i + 2] - mean[2]];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[r][c] += d[r] * d[c];
  }
  // Jacobi eigen-decomposition of the symmetric 3x3 covariance matrix
  const E = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(C[p][q]) < 1e-12) continue;
      const th = (C[q][q] - C[p][p]) / (2 * C[p][q]);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), sn = t * c;
      for (let k = 0; k < 3; k++) { const kp = C[k][p], kq = C[k][q]; C[k][p] = c * kp - sn * kq; C[k][q] = sn * kp + c * kq; }
      for (let k = 0; k < 3; k++) { const pk = C[p][k], qk = C[q][k]; C[p][k] = c * pk - sn * qk; C[q][k] = sn * pk + c * qk; }
      for (let k = 0; k < 3; k++) { const kp = E[k][p], kq = E[k][q]; E[k][p] = c * kp - sn * kq; E[k][q] = sn * kp + c * kq; }
    }
  }
  const vals = [C[0][0], C[1][1], C[2][2]];
  const order = [0, 1, 2].sort((x, y) => vals[y] - vals[x]); // largest variance first: length, width, height
  const axis = (k: number) => new THREE.Vector3(E[0][order[k]], E[1][order[k]], E[2][order[k]]).normalize();
  const e1 = axis(0), e3 = axis(2);
  if (e1.z < 0) e1.negate(); // front stays towards +z
  if (e3.y < 0) e3.negate(); // roof up
  const e2 = new THREE.Vector3().crossVectors(e3, e1).normalize();
  const M = new THREE.Matrix4().makeBasis(e2, e3, e1).transpose(); // rows e2, e3, e1: p -> (width, height, length)
  const q = new THREE.Quaternion().setFromRotationMatrix(M);
  const angle = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
  if (vals[order[0]] / Math.max(1e-9, vals[order[1]]) > 1.25 && angle > 0.052) holder.quaternion.copy(q);
  holder.updateMatrixWorld(true);
  return holder;
}

/** v135: after prep() every New City car must have its FRONT towards +z (the player). Measured on the real files (headlight / taillight colours + silhouettes):
 * these five models are built the other way round (front at -z), so they get one extra half turn. All others already face +z. */
const FRONT_AT_MINUS_Z = new Set(['car-compact', 'car-coupe', 'car-offroad', 'car-sedan', 'car-wagon']);

/** v135: runs one download step of the New City; a step that failed is NOT remembered as done, so the next call retries only that step (no doubled models). */
async function cityStep(a: Assets, key: string, fn: () => Promise<void>): Promise<void> {
  const done = (a.cityDone ??= new Set<string>());
  if (done.has(key)) return;
  try {
    await fn();
    done.add(key);
  } catch (e) {
    a.cityFailed = (a.cityFailed ?? 0) + 1;
    console.warn('[Assets] city step failed:', key, e);
  }
}

/** New City only: vehicles and the restaurant street block (public/models/newcity/), already compressed. */
async function loadNewCity(a: Assets) {
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const cars: [string, number][] = [['car-compact', 4.2], ['car-coupe', 4.3], ['car-hatchback', 4.2], ['car-offroad', 4.2], ['car-pickup', 4.8], ['car-sedan', 4.5], ['car-suv', 4.6], ['car-wagon', 4.5], ['police-a', 4.7], ['police-b', 4.5], ['ambulance', 4.8]];
  // v108: 19 buildings from "Low Poly City" by kabukidanshii (CC-BY-4.0); facade turned to +z
  const houses = Array.from({ length: 19 }, (_, i) =>
    cityStep(a, `kb-${i + 1}`, async () => {
      const g = await gl.loadAsync(`models/extra/kb-${i + 1}.glb`);
      lite(g.scene, false, true);
      a.buildings.push({ ...prep(g.scene, 1, -Math.PI / 2), kind: 'city', only: 'city' });
    }));
  await Promise.all([
    ...houses,
    ...cars.map(([n, len]) => cityStep(a, `car:${n}`, async () => {
      const g = await gl.loadAsync(`models/newcity/${n}.glb`);
      lite(g.scene);
      repairNewCityFallbackMaterials(g.scene);
      const straight = straightenCar(g.scene);
      const p0 = prep(straight);
      const yaw = (p0.w > p0.d ? Math.PI / 2 : 0) + (FRONT_AT_MINUS_Z.has(n) ? Math.PI : 0);
      a.props.push({ ...prep(straight, len / Math.max(p0.w, p0.d), yaw), vehicle: true, road: true, only: 'city', siren: n.startsWith('police-') ? 'police' : n === 'ambulance' ? 'ambulance' : undefined });
    })),
    cityStep(a, 'street', async () => {
      const g = await gl.loadAsync('models/newcity/street.glb');
      lite(g.scene);
      repairNewCityFallbackMaterials(g.scene);
      a.street = prep(g.scene);
    }),
  ]);
}

async function loadProps(gl: GLTFLoader): Promise<PropTpl[]> {
  const out: PropTpl[] = [];
  try {
    const g = await gl.loadAsync('models/props.glb');
    for (const [name, axis, metres, vehicle, times] of PROP_SPECS) {
      const node = g.scene.getObjectByName(name);
      if (!node) continue;
      node.removeFromParent();
      lite(node);
      const p0 = prep(node, 1);
      const k = metres / Math.max(1e-4, axis === 'x' ? p0.w : axis === 'y' ? p0.h : p0.d);
      const p = prep(node, k);
      for (let i = 0; i < times; i++) out.push({ ...p, vehicle });
    }
  } catch (e) {
    console.warn('[Assets] props.glb missing', e);
  }
  return out;
}

/** Roadside trees (public/models/trees/): two from tree.glb + one fir. Any file that fails is skipped. */
async function loadTrees(gl: GLTFLoader): Promise<Prepped[]> {
  const out: Prepped[] = [];
  try {
    const g = await gl.loadAsync('models/trees/tree.glb');
    // the file holds two trees side by side: split them into two models
    for (const drop of ['Tree 2', 'Tree 1']) {
      const s = g.scene.clone(true);
      s.getObjectByName(drop)?.removeFromParent();
      lite(s);
      const h0 = prep(s, 1).h;
      out.push(prep(s, 5.5 / h0));
    }
  } catch (e) {
    console.warn('[Assets] tree.glb missing', e);
  }
  try {
    const tl = new THREE.TextureLoader();
    const [bark, branch] = await Promise.all([tl.loadAsync('models/trees/bark.webp'), tl.loadAsync('models/trees/branch.webp')]);
    bark.colorSpace = branch.colorSpace = THREE.SRGBColorSpace;
    const obj = await new OBJLoader().loadAsync('models/trees/fir.obj');
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const fixed = mats.map((mt) =>
        /bark|trunk/i.test(mt.name)
          ? new THREE.MeshLambertMaterial({ map: bark })
          : new THREE.MeshLambertMaterial({ map: branch, alphaTest: 0.4, side: THREE.DoubleSide }),
      );
      m.material = Array.isArray(m.material) ? fixed : fixed[0];
    });
    const h0 = prep(obj, 1).h;
    out.push(prep(obj, 5.5 / h0));
  } catch (e) {
    console.warn('[Assets] fir missing', e);
  }
  return out;
}

/** Light Kenney models (1 mesh each, ~1000 triangles). Any single file that fails is simply skipped. */
export interface Assets {
  kit?: Kit;
  buildings: BuildingTpl[];
  trees: Prepped[];
  props: PropTpl[];
  jets?: THREE.Object3D[]; // v163: jetpacks worn in turn (userData: nozzles, front)
  powerups: Record<string, THREE.Object3D>; // magnet, jetpack, hoverboard, double, sneakers, barrier
  street?: Prepped; // New City restaurant street block
  cityLoad?: Promise<void>; // v98: set once the New City files have been asked for
  cityDone?: Set<string>; // v135: download steps of the New City that finished
  cityFailed?: number; // v135: steps that failed in the last call (the next call retries only those)
  cityReady?: boolean; // v135: every New City file is here: only then is the city map switched on
  stage?: THREE.Object3D; // v62: the Heroes-page stage (public/models/stage.glb, top face at y 0.4, ~2.9 m wide)
  bikes: Record<string, THREE.Object3D>; // legacy empty map; retained for old save / runtime compatibility
  boards: Record<string, THREE.Object3D>; // the hoverboards you ride (see boards.ts)
  worldPieces: Record<string, THREE.Object3D>; // big scenery models (tunnel, station, coach, bridge, rail tile): see setpieces.ts
  sidewalk: Record<string, THREE.Object3D>;
  coin: THREE.Texture; // the star on the coins
  gold: THREE.Texture; // gold bar (the premium currency; also the pick-up)
  sideGreen: THREE.Texture;
  sideRed: THREE.Texture;
  front: THREE.Texture;
  container: THREE.Texture;
  building: THREE.Texture;
  gravel: THREE.Texture;
  sleeper: THREE.Texture;
  sign: THREE.Texture;
  boy: THREE.Texture;
  stripe: THREE.Texture;
  trainModel?: THREE.Group; // old fallback models (no longer shipped)
  buildingModel?: THREE.Group;
  skyline?: Prepped; // v89: far city skyline at the end of the New City road (from the supplied city_pack, cleaned and compressed, 1.8 MB)
}

// only what the first screen needs; everything else loads in the background
const FILES: Record<string, string> = {
  container: 'tex/container.webp',
  gravel: 'tex/gravel.jpg',
  sleeper: 'tex/sleeper.jpg',
  sign: 'tex/sign_trackoo.webp',
  coin: 'tex/coin.webp',
  gold: 'tex/goldbar.webp',
};

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Red/white warning stripes for barriers */
function makeStripe() {
  return canvasTex(256, 64, (c) => {
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, 256, 64);
    c.fillStyle = '#d62828';
    for (let i = -2; i < 10; i++) {
      c.beginPath();
      c.moveTo(i * 32, 0);
      c.lineTo(i * 32 + 16, 0);
      c.lineTo(i * 32 + 16 + 32, 64);
      c.lineTo(i * 32 + 32, 64);
      c.closePath();
      c.fill();
    }
    c.strokeStyle = '#222';
    c.lineWidth = 6;
    c.strokeRect(0, 0, 256, 64);
  });
}


const isSmall = (n: string) => isSmallKit(n);

async function addKitParts(gl: GLTFLoader, kit: Kit, names: string[]) {
  await Promise.all(
    names.map(async (n) => {
      try {
        const g = await gl.loadAsync(`models/kit/${n}.glb`);
        lite(g.scene, n.startsWith('train-'));
        if (isSmall(n)) {
          const w = new THREE.Group();
          g.scene.scale.setScalar(1.8);
          w.add(g.scene);
          kit.parts[n] = w;
        } else kit.parts[n] = g.scene;
      } catch (e) {
        console.warn('[Assets] kit model missing:', n, e);
      }
    }),
  );
}

async function addHouses(gl: GLTFLoader, kit: Kit, out: BuildingTpl[], names: string[]) {
  await addKitParts(gl, kit, names);
  for (const n of names) {
    const h = kit.parts[n];
    if (!h) continue;
    kit.houses.push(h);
    out.push({ ...prep(h), kind: 'house' });
  }
}

async function addPowerups(gl: GLTFLoader, a: Assets) {
  await Promise.all(
    ['magnet', 'jetpack', 'hoverboard', 'double', 'sneakers'] /* v153: no 'barrier' model: the striped stopper is drawn in code */.map(async (n) => {
      try {
        // Use the supplied, texture-compressed Stylised Magnet. Keep the previous
        // in-game magnet as a guaranteed fallback if the new asset cannot load.
        const url = n === 'magnet' ? 'models/powerups/pu-magnet-stylised.glb' : `models/powerups/pu-${n}.glb`;
        let root: THREE.Object3D;
        try {
          root = (await gl.loadAsync(url)).scene;
        } catch (primaryError) {
          if (n !== 'magnet') throw primaryError;
          console.warn('[Assets] stylised magnet failed; using the original magnet:', primaryError);
          root = (await gl.loadAsync('models/powerups/pu-magnet.glb')).scene;
        }
        lite(root, n === 'double'); // the star is unlit so it always glows
        a.powerups[n] = root;
      } catch (e) {
        console.warn('[Assets] power-up missing:', n, e);
      }
    }),
  );
  const jets = await Promise.all(['jet_scifi', 'jet_z3'].map((n) => gl.loadAsync(`models/powerups/${n}.glb`).then((g) => {
    g.scene.userData = { ...g.scene.getObjectByName('root')?.userData };
    lite(g.scene);
    return g.scene as THREE.Object3D;
  }).catch((e) => { console.warn('[Assets] jetpack missing:', n, e); return undefined; })));
  a.jets = jets.filter((j): j is THREE.Group => !!j);
  try {
    const st = await gl.loadAsync('models/stage.glb');
    lite(st.scene);
    a.stage = st.scene;
  } catch (e) {
    console.warn('[Assets] stage missing (the plain podium is used):', e);
  }
  // v127: motorbike riding is disabled; keep the legacy save fields and empty `bikes` map
  // for backward compatibility, but do not download unused bike models.
  await Promise.all(
    BOARDS.map(async (b) => {
      try {
        const g = await gl.loadAsync(b.file);
        lite(g.scene);
        a.boards[b.id] = b.skate ? normalizeSkate(g.scene, b.rot) : g.scene;
      } catch (e) {
        console.warn('[Assets] hoverboard missing:', b.id, e); // the game falls back to the pick-up model
      }
    }),
  );
}

async function addExtraBuildings(gl: GLTFLoader, out: BuildingTpl[]) {
  await Promise.all(
    EXTRA_BUILDINGS.map(async ([n, kind, only]) => {
      try {
        const g = await gl.loadAsync(`models/extra/${n}.glb`);
        lite(g.scene);
        if (n === 'city-red') repairNewCityFallbackMaterials(g.scene);
        out.push({ ...prep(g.scene, 1, n.startsWith('ghetto-') ? Math.PI : 0), kind, ...(only ? { only } : {}) }); // v129: ghetto houses have their facade on -z in the file: turn it to +z (checked on a 4-side render)
      } catch (e) {
        console.warn('[Assets] building missing:', n, e);
      }
    }),
  );
}

async function addCityKit(gl: GLTFLoader, out: BuildingTpl[]) {
  await Promise.all(
    CITY_KIT_BUILDINGS.map(async (n) => {
      try {
        const g = await gl.loadAsync(`models/${n}.glb`);
        lite(g.scene);
        out.push({ ...prep(g.scene, 1, Math.PI), kind: 'city' }); // v129: Kenney city-kit facades (door, shopfront) are on -z: turn them to +z
      } catch (e) {
        console.warn('[Assets] city kit building missing:', n, e);
      }
    }),
  );
}

/**
 * Stage 1 (the menu waits for this, ~2 MB): the few textures and 6 houses.
 * Stage 2 (loadRest, PLAY waits for it): trains, power-ups, the other houses.
 * Stage 3 (loadLater, background while you play): trees, street props, more buildings.
 */
export async function loadAssets(onProgress: (p: number) => void): Promise<Assets> {
  const loader = new THREE.TextureLoader();
  const keys = Object.keys(FILES);
  let done = 0;
  const loaded: Record<string, THREE.Texture> = {};
  const placeholder = () =>
    canvasTex(8, 8, (c) => {
      c.fillStyle = '#8a8a8a';
      c.fillRect(0, 0, 8, 8);
    });
  await Promise.all(
    keys.map(async (k) => {
      let t: THREE.Texture;
      try {
        t = await loader.loadAsync(FILES[k]);
      } catch (err) {
        console.warn('[Assets] texture failed, using placeholder:', FILES[k], err);
        t = placeholder();
      }
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      loaded[k] = t;
      done++;
      onProgress((done / keys.length) * 0.5);
    }),
  );
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const kit: Kit = { parts: {}, houses: [] };
  const buildings: BuildingTpl[] = [];
  await addHouses(gl, kit, buildings, HOUSES.slice(0, 6));
  onProgress(0.75);
  return {
    kit,
    buildings,
    trees: [],
    props: [],
    powerups: {},
    boards: {},
    bikes: {},
    worldPieces: {}, sidewalk: {},
    coin: loaded.coin,
    gold: loaded.gold,
    // only the old fallback box trains use these: plain grey placeholders are enough
    sideGreen: placeholder(),
    sideRed: placeholder(),
    front: placeholder(),
    building: placeholder(),
    boy: placeholder(),
    container: loaded.container,
    gravel: loaded.gravel,
    sleeper: loaded.sleeper,
    sign: loaded.sign,
    stripe: makeStripe(),
  };
}

export async function loadRest(a: Assets): Promise<void> {
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  await Promise.all([addKitParts(gl, a.kit!, KIT_TRAIN_PARTS), addPowerups(gl, a), addHouses(gl, a.kit!, a.buildings, HOUSES.slice(6))]);
}

/** Scenery models shown now and then beside / over the track (public/models/world, already simplified, baked and oriented). */
export const WORLD_PIECES = ['tunnel', 'station', 'bridge']; // v27: the torn LHB coach / coach siding / rail tile are not used any more, so they are not downloaded

async function loadWorldPieces(gl: GLTFLoader, a: Assets) {
  await Promise.all(
    WORLD_PIECES.map(async (n) => {
      try {
        const g = await gl.loadAsync(`models/world/${n}.glb`);
        lite(g.scene);
        a.worldPieces[n] = g.scene;
      } catch (e) {
        console.warn('[Assets] scenery missing:', n, e); // the game simply shows no such piece
      }
    }),
  );
}

export async function loadLater(a: Assets, wantCity = false): Promise<void> {
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // pavement scenery from the owner's Sidewalk model (by Kadre, CC-BY-4.0, see CREDITS.md)
  const sidewalk = ['tree', 'bench', 'bin', 'postbox', 'lamp', 'cycle'].map((n) =>
    gl.loadAsync(`models/sidewalk/${n}.glb`).then((g) => {
      lite(g.scene, true); // unlit: with the scene lights the shaded side turned black
      if (n === 'postbox') { // the box is wall-mounted in the source: stand it on a short post
        g.scene.position.y = 0.8;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.8, 0.09), new THREE.MeshBasicMaterial({ color: 0x3a3f45 }));
        post.position.y = 0.4;
        a.sidewalk[n] = new THREE.Group().add(g.scene, post);
      } else a.sidewalk[n] = g.scene;
    }).catch((e) => console.warn('[Assets] sidewalk', n, e)));
  await Promise.all([
    ...sidewalk,
    loadProps(gl).then((p) => { a.props.push(...p); }),
    loadExtraProps(gl).then((p) => { a.props.push(...p); }),
    loadTrees(gl).then((t) => { a.trees.push(...t); }),
    addExtraBuildings(gl, a.buildings),
    addCityKit(gl, a.buildings),
    loadWorldPieces(gl, a),
  ]);
  if (wantCity) await loadCityAssets(a);
}

/** v98: everything that only the New City shows (road block, cars, parked traffic, skyline) is downloaded only when the city is the chosen map, or on the first time it is chosen. Safe to call many times. */
export function loadCityAssets(a: Assets): Promise<void> {
  if (a.cityReady) return Promise.resolve();
  // v135: a call that is already running is shared; after a failure the next call starts again and only repeats the steps that failed
  return (a.cityLoad ??= (async () => {
    a.cityFailed = 0;
    const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    // parked cars, cycle and cycle rickshaw for the New City kerb lanes (same overlap-safe pool as the other city cars)
    const extra: [string, number, string[]?][] = [['cars', 4.4, ['Tesla', 'Audi', 'Lambo', 'Dodge']], ['cycle', 1.7], ['rick', 2.6]];
    const steps: Promise<void>[] = [];
    for (const [file, len, names] of extra) {
      steps.push(cityStep(a, `traffic:${file}`, async () => {
        const g = await gl.loadAsync(`models/traffic/${file}.glb`);
        lite(g.scene);
        g.scene.updateMatrixWorld(true);
        if (file === 'rick') g.scene.getObjectByName('m14')?.removeFromParent(); // v131: remove the 2.6 x 2.6 m ground plane inside rick.glb (pink tile under the rickshaw, wrong size)
        // v131: the wheels of the four sports cars are separate top-level nodes of cars.glb: add them to their car (the cars used to float without tyres)
        const TIRES: Record<string, string[]> = { Tesla: ['TeslaTire001'], Audi: ['AudiTire001'], Lambo: ['Huracan005'], Dodge: ['DodgeTire001'] };
        const parts = names ? names.map((n) => {
          const o = g.scene.getObjectByName(n);
          if (!o) return undefined;
          const holder = new THREE.Group();
          for (const nm of [n, ...(TIRES[n] ?? [])]) {
            const src = g.scene.getObjectByName(nm);
            if (!src) continue;
            const c = src.clone(true);
            src.matrixWorld.decompose(c.position, c.quaternion, c.scale);
            holder.add(c);
          }
          if (n === 'Dodge') { // v131: the Dodge texture is almost pure black (the car looked like a flat silhouette): give the body a deep red tint
            holder.traverse((o) => {
              const m = o as THREE.Mesh;
              if (!m.isMesh) return;
              const fix = (mt: THREE.Material) => {
                const sm = mt as THREE.MeshStandardMaterial;
                if (sm.name !== 'Dodge_Mat') return mt;
                const k = sm.clone();
                k.emissive = new THREE.Color(0x7a1a12);
                k.emissiveIntensity = 0.9;
                return k;
              };
              m.material = Array.isArray(m.material) ? m.material.map(fix) : fix(m.material);
            });
          }
          return holder;
        }) : [g.scene];
        for (const part of parts) {
          if (!part) continue;
          const p0 = prep(part);
          a.props.push({ ...prep(part, len / Math.max(p0.w, p0.d), p0.w > p0.d ? Math.PI / 2 : 0), vehicle: true, road: file === 'cars', only: 'city' });
        }
      }));
    }
    // v102: owner's civil vehicle pack. big = used on the road, the others only stand at the kerb
    steps.push(cityStep(a, 'civil', async () => {
      const g = await gl.loadAsync('models/traffic/civil.glb');
      lite(g.scene);
      const list: [string, number, boolean, 'ambulance'?][] = [['ambulance', 5.5, true, 'ambulance'], ['garbage_truck', 7, true], ['fire_truck', 8, true], ['towtruck', 6, true], ['citybus', 9, true], ['school_bus', 8.5, true], ['rdservtruck', 5.3, true], ['taxi', 4.2, false]];
      for (const [name, len, big, siren] of list) {
        const o = g.scene.getObjectByName(name);
        if (!o) continue;
        o.quaternion.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2); // the pack shows them turned: line all up the same way
        o.updateWorldMatrix(true, true);
        const c = o.clone(true);
        o.matrixWorld.decompose(c.position, c.quaternion, c.scale);
        const part = new THREE.Group();
        part.add(c);
        const p0 = prep(part);
        a.props.push({ ...prep(part, len / Math.max(p0.w, p0.d), p0.w > p0.d ? Math.PI / 2 : 0), vehicle: true, road: true, big, only: 'city', siren });
      }
    }));
    // v105: owner's police car, parked at the kerb
    steps.push(cityStep(a, 'police-new', async () => {
      const g = await gl.loadAsync('models/extra/police-new.glb');
      lite(g.scene);
      const p0 = prep(g.scene);
      a.props.push({ ...prep(g.scene, 4.2 / Math.max(p0.w, p0.d), p0.w > p0.d ? Math.PI / 2 : 0), vehicle: true, road: true, only: 'city', siren: 'police' });
    }));
    steps.push(cityStep(a, 'skyline', async () => {
      const g = await gl.loadAsync('models/extra/skyline.glb');
      lite(g.scene);
      a.skyline = prep(g.scene);
    }));
    steps.push(loadNewCity(a));
    await Promise.all(steps);
    if ((a.cityFailed ?? 0) === 0) a.cityReady = true;
    else a.cityLoad = undefined; // some file did not come: the next call retries just those
  })());
}

/** v85: bring a raw skateboard model to the same shape as the other boards: lying flat, long along Z (1 m), top up, centred, bottom at y 0. userData.deck = height of its top (m). */
function normalizeSkate(scene: THREE.Object3D, rot: [number, number, number] = [0, 0, 0]): THREE.Object3D {
  const inner = new THREE.Group();
  inner.add(scene);
  inner.rotation.set(rot[0], rot[1], rot[2]);
  inner.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(inner);
  const size = b.getSize(new THREE.Vector3());
  const k = 1 / Math.max(size.z, 1e-6);
  const outer = new THREE.Group();
  outer.add(inner);
  inner.scale.setScalar(k);
  inner.position.set(-((b.min.x + b.max.x) / 2) * k, -b.min.y * k, -((b.min.z + b.max.z) / 2) * k);
  outer.userData.deck = size.y * k;
  return outer;
}
