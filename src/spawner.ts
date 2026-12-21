import * as THREE from 'three';
import { C } from './config';
import type { Assets, Kit, Prepped } from './assets';
import { PASS_STYLES, LOCOS, CARS, WALK_FAMILIES } from './assets';
import { makeCoinGeometry, makeCoinMaterial } from './coinPremium';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';


export type ObstacleKind = 'train' | 'container' | 'low' | 'high' | 'ramp';
export type PowerType = 'magnet' | 'jetpack' | 'hoverboard' | 'bike' | 'double' | 'sneakers' | 'shield' | 'token';
export type TrainStyle = 'passenger' | 'freight' | 'poly' | 'hs' | 'br' | 'lhb';
// no white trains: British Rail models (blue/orange) + coloured Kenney freight
/** feet this high or more count as being ON a roof: moving from one roof to a slightly taller neighbour steps up instead of crashing */
// Obstacle y1 is a world-space roof surface; Player.y is the root offset.
// Player feet sit C.FLOOR_Y above that root, so convert once at the boundary.
const roofRootY = (roofWorldY: number) => roofWorldY - C.FLOOR_Y;
const ROOF_STEP = 1.2; // a roof up to this much higher than the feet is stepped onto, never a crash
const ROOF_CATCH = 1.2; // must reach down to roofTop() (= roof - ROOF_STEP): a smaller value left a dead zone where the runner neither hit nor stood on the train (fell INTO it)
// // v143: was 1.9: the runner no longer slides onto the next train by himself, he must jump.  // a runner who comes from a roof / ramp / sneakers jump is caught by the next roof if his feet are at most this far below it (crossing a gap between two trains)
const ROOF_CLEAR = 0.05; // feet rest a hair above the roof so they never sink into it
// Low city skate decks are only 1.2 m high: use their real walkable surface as
// the collision ceiling. The old 2.3 m minimum made a jump onto/over the deck
// collide with an invisible 2.3 m wall. Full-height train roofs keep the step-up
// allowance used for crossing between carriages.
const roofTop = (roofWorldY: number) => roofWorldY <= C.PLAYER_H + C.FLOOR_Y
  ? roofRootY(roofWorldY)
  : Math.max(roofRootY(roofWorldY) - ROOF_STEP, 2.3);
const RAMP_L = 8; // length of a ramp in front of a train (the row gap is at least 14 m)
// EVERY train is a walkable one now (same flat roof): changing from roof to roof sideways can never crash into a freight wagon
const STYLES: TrainStyle[] = ['br']; // v26: the LHB coach (train_lhb.glb) is no longer spawned: its simplified mesh had torn faces and no engine. Code kept, just not used. // two thirds Kenney carriages, one third the Indian Railway LHB coach (public/models/world/train_lhb.glb)
/** Trains are drawn 20 % taller than the models are, so they tower over the runner (2.3 m): the width stays (3 lanes 2.6 m apart) and the roof height follows. */
export const TRAIN_Y = 1.2;
const LHB_LEN = 25.6; // the supplied model is two coaches coupled
const LHB_SCALE_X = 0.88; // 2.86 m -> 2.5 m: two coaches in neighbouring lanes (2.6 m apart) do not touch
const LHB_TOP = 3.21; // highest point of the model (m)

export interface Obstacle {
  kind: ObstacleKind;
  x: number;
  z: number; // centre
  pz: number; // centre one frame ago (swept collision: no tunnelling at low fps)
  len: number;
  hw: number; // half width for collision
  vz: number; // extra speed towards the player (moving trains)
  horned?: boolean;
  y0: number;
  y1: number;
  walk?: boolean; // the roof can be run on (parked British trains)
  obj: THREE.Object3D;
}

interface Ambient {
  obj: THREE.Object3D;
  z: number;
  len: number;
  vz: number;
  side: number;
  siren?: 'police' | 'ambulance';
  sirened?: boolean;
}

interface Coin {
  slot: number;
  x: number;
  y: number;
  z: number;
  rotation: number;
}

/** The jetpack coin line: SKY_COUNT dollar coins SKY_GAP metres apart, one line per lane (the game spawns the next one a line-length later). */
export const SKY_COUNT = 10;
export const SKY_GAP = 3.3;
export const SKY_LINE_GAP = 1.5; // v62: the three jetpack coin lines are only 1.5 m apart (they used to follow lane after lane, 2.6 m apart)

/** One kind of coin: a single InstancedMesh (one draw call) with its own list. `value` = coins you get for one. */
export class CoinPool {
  items: Coin[] = [];
  size = 0.7; // v30: smaller coins (was 1)
  readonly mesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], private capacity: number, name: string, readonly value: number) {
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.name = name;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  private matrixOf(c: Coin) {
    // the coin face looks towards the camera (+Z); it spins around the vertical axis
    this.dummy.position.set(c.x, c.y, c.z);
    this.dummy.rotation.set(0, c.rotation, 0);
    this.dummy.scale.setScalar(this.size);
    this.dummy.updateMatrix();
    return this.dummy.matrix;
  }
  write(c: Coin) {
    this.mesh.setMatrixAt(c.slot, this.matrixOf(c));
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  add(x: number, y: number, z: number) {
    if (this.items.length >= this.capacity) return;
    const c: Coin = { slot: this.items.length, x, y, z, rotation: Math.random() * Math.PI * 2 };
    this.items.push(c);
    this.write(c);
    this.mesh.count = this.items.length;
  }
  free(c: Coin) {
    const last = this.items[this.items.length - 1];
    if (!last) return;
    if (last !== c) {
      last.slot = c.slot;
      this.items[c.slot] = last;
      this.mesh.setMatrixAt(c.slot, this.matrixOf(last));
    }
    this.items.pop();
    this.mesh.count = this.items.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() {
    this.items.length = 0;
    this.mesh.count = 0;
  }
}

/** The normal coin: a 0.84 m disc, 0.09 m thick, with the star picture on both faces (tex/coin.webp) and a gold rim. Face looks towards +Z. */
function makeStarCoin(tex: THREE.Texture): { geo: THREE.BufferGeometry; mat: THREE.Material[] } {
  const R = 0.42;
  const T = 0.09;
  const rim = new THREE.CylinderGeometry(R, R, T, 36, 1, true);
  rim.rotateX(Math.PI / 2); // axis along Z
  const front = new THREE.CircleGeometry(R, 36);
  front.translate(0, 0, T / 2);
  const back = new THREE.CircleGeometry(R, 36);
  back.rotateY(Math.PI); // faces -Z (the star is symmetric, so the mirrored picture looks the same)
  back.translate(0, 0, -T / 2);
  const geo = mergeGeometries([rim, front, back], true)!; // groups 0 / 1 / 2 = materials below
  const face = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.4, fog: false });
  return { geo, mat: [new THREE.MeshBasicMaterial({ color: 0xe08a0c, fog: false }), face, face] };
}

let graffitiTex: THREE.Texture | undefined;
const graffitiMat = new THREE.MeshBasicMaterial({ visible: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
const TRAIN_TEX_M = 11.2; // metres of train covered by one copy of the side texture

export class Spawner {
  static graffiti() {
    if (!graffitiTex) {
      graffitiTex = new THREE.TextureLoader().load('tex/train_graffiti.webp', () => { graffitiMat.map = graffitiTex!; graffitiMat.visible = true; graffitiMat.needsUpdate = true; });
      graffitiTex.colorSpace = THREE.SRGBColorSpace;
      graffitiTex.anisotropy = 4;
      graffitiTex.wrapS = THREE.RepeatWrapping;
    }
    return graffitiTex;
  }
  obstacles: Obstacle[] = [];
  ambient: Ambient[] = [];
  onHorn: (x: number) => void = () => {};
  onPoliceSiren: () => void = () => {};
  onAmbulanceSiren: () => void = () => {};
  private ambT = [2, 5];
  private sideSpeed = [14, 14]; // v135: speed of the New City cars on the left / right outer lane
  private stars: CoinPool; // the normal coins
  private dollars: CoinPool; // the special $ coins (jetpack coin lines, worth 2)
  private patternIndex = 0;
  private bridgeCool = 0; // rows until the next footbridge may appear
  private roofCool = 0; // rows until the next roof-run row may appear
  private bridgeMat = new THREE.MeshLambertMaterial({ color: 0x8e4a38 });
  private railMat = new THREE.MeshLambertMaterial({ color: 0xe8e2d0 });
  private postMat = new THREE.MeshLambertMaterial({ color: 0x4a4a52 });
  private unitBox = new THREE.BoxGeometry(1, 1, 1);
  private cursor = 45;
  private safeLane = 1;
  private trainGeos = new Map<number, THREE.BufferGeometry>();

  private matGreen: THREE.MeshBasicMaterial;
  private matRed: THREE.MeshBasicMaterial;
  private matFront: THREE.MeshBasicMaterial;
  private matContainer: THREE.MeshBasicMaterial;
  private matStripe: THREE.MeshBasicMaterial;
  private matSolidGreen = new THREE.MeshLambertMaterial({ color: 0x14683a, side: THREE.DoubleSide });
  private matRoof = new THREE.MeshLambertMaterial({ color: 0xaab4bb, side: THREE.DoubleSide });
  private matDark = new THREE.MeshLambertMaterial({ color: 0x25282c });
  private matPost = new THREE.MeshLambertMaterial({ color: 0x555b62 });
  private matLamp = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  private lowGeos = {
    post: new THREE.BoxGeometry(0.25, 1.15, 0.25),
    lamp: new THREE.SphereGeometry(0.15, 10, 8),
    bar: new THREE.BoxGeometry(2.6, 0.55, 0.3),
    hpost: new THREE.BoxGeometry(0.3, 3.6, 0.3),
    beam: new THREE.BoxGeometry(2.9, 0.55, 0.35),
    top: new THREE.BoxGeometry(2.9, 0.3, 0.3),
  };
  private contGeos = new Map<number, [THREE.BoxGeometry, THREE.BoxGeometry]>();
  private underGeo = new THREE.BoxGeometry(2.2, 0.5, 1);
  private bogieGeo = new THREE.BoxGeometry(2.1, 0.45, 2.6);
  private frontGeo = new THREE.PlaneGeometry(2.6, 3.0);
  private shieldGeo = new THREE.SphereGeometry(0.78, 20, 14);
  private shieldBubbleMat = new THREE.MeshBasicMaterial({ color: 0x35d8ff, transparent: true, opacity: 0.32, depthWrite: false, fog: false });
  private shieldPicMat = new THREE.SpriteMaterial({ map: Spawner.shieldTex(), transparent: true, depthWrite: false, fog: false });
  private static shieldTex() { const t = new THREE.TextureLoader().load('ui/op/T_OPI_Shield.webp'); t.colorSpace = THREE.SRGBColorSpace; return t; }
  private goldMat: THREE.SpriteMaterial; // the gold bar pick-up (always faces the camera)
  private doubleGeo = new THREE.TorusGeometry(0.38, 0.09, 8, 20);
  private doubleMat = new THREE.MeshBasicMaterial({ color: 0x55e8ff, side: THREE.DoubleSide, fog: false });

  private carVariant: THREE.Group[] = [];
  private baseCar?: THREE.Group;
  private kit?: Kit;
  private zl = new Map<string, number>();
  private xl = new Map<string, number>();

  private a: Assets;
  constructor(private scene: THREE.Scene, a: Assets) {
    this.a = a;
    this.baseCar = a.trainModel;
    this.kit = a.kit;
    a.sideGreen.wrapS = a.sideRed.wrapS = THREE.RepeatWrapping;
    this.matGreen = new THREE.MeshBasicMaterial({ map: a.sideGreen, side: THREE.DoubleSide, fog: false });
    this.matRed = new THREE.MeshBasicMaterial({ map: a.sideRed, side: THREE.DoubleSide, fog: false });
    this.matFront = new THREE.MeshBasicMaterial({ map: a.front, transparent: true, alphaTest: 0.5, fog: false });
    this.matContainer = new THREE.MeshBasicMaterial({ map: a.container, fog: false });
    this.matStripe = new THREE.MeshBasicMaterial({ map: a.stripe, fog: false });
    const star = makeStarCoin(a.coin);
    this.stars = new CoinPool(scene, star.geo, star.mat, 2048, 'TrackooCoinInstances', 1);
    // the old $ coin (supplied coin-icon.fbx, ~620 triangles, vertex-coloured) is now the special coin
    this.dollars = new CoinPool(scene, makeCoinGeometry(), makeCoinMaterial(), 1024, 'TrackooDollarInstances', 2);
    this.goldMat = new THREE.SpriteMaterial({ map: a.gold, transparent: true, depthWrite: false, fog: false });
  }

  /** Build one of everything off-screen so shaders/geometry upload before the run starts. */
  prewarm() {
    this.addTrain(0, -30, 22, 'br', 0);
    this.addTrain(3, -30, 12, 'freight', 0);
    this.addTrain(6, -30, 22, 'br', 0);
    this.addTrain(9, -30, 44, 'br', 0);
    this.addContainer(-3, -30, 6.6);
    this.addLow(0, -50);
    this.addHigh(3, -50);
    this.addCoin(-3, 1, -50);
  }

  reset() {
    this.menuMode = false;
    for (const o of this.obstacles) this.scene.remove(o.obj);
    this.stars.clear();
    this.dollars.clear();
    this.patternIndex = 0;
    this.bridgeCool = 0;
    this.roofCool = 0;
    for (const m of this.ambient) this.scene.remove(m.obj);
    this.ambient = [];
    this.ambientBlocked = false;
    this.ambT = [2, 5];
    for (const p of this.powerItems) this.scene.remove(p.obj);
    this.powerItems = [];
    this.nextPower = 300 + Math.random() * 150;
    this.nextToken = 180 + Math.random() * 90;
    this.magnetOn = false;
    this.obstacles = [];
    this.cursor = 45;
    this.safeLane = 1;
    this.rows = [];
  }

  /** Tidy backdrop for the menu: three parked trains of the same length, one on each track, nothing off the rails. */
  private menuMode = false;
  private menuPassT = 2.5;
  /** menu only: every 7 - 12 s a train comes down the right-hand track at speed and passes right beside the camera */
  private menuPass(dt: number) {
    this.menuPassT -= dt;
    if (this.menuPassT > 0 || this.ambient.some((m) => m.obj.userData.menuPass)) return;
    const len = this.cityMode ? 7.2 : 44;
    const g = this.makeTrainObj(len, 'br');
    g.userData.menuPass = true;
    const z = -120 - len / 2;
    this.place(g, C.LANES[2], z);
    this.ambient.push({ obj: g, z, len, vz: 32, side: 1 });
    this.menuPassT = 7 + Math.random() * 5;
  }

  menuScene() {
    this.reset();
    this.menuMode = true;
    this.menuPassT = 2;
    // v26: one parked train right behind the runner (his own track, nose 9 m away) and one on the right-hand track standing a little ahead of him
    this.addTrain(C.LANES[1], -9 - 22, this.cityMode ? 7.2 : 44, 'br', 0);
    this.addTrain(C.LANES[0], -14 - 22, this.cityMode ? 7.2 : 44, 'br', 0); // v28: more trains in the menu: left track
    this.addTrain(C.LANES[1], -58 - 22, this.cityMode ? 7.2 : 44, 'br', 0); // and a second one further back on the runner's track
  }

  update(dz: number, dt: number, dist: number, speed: number) {
    if (this.menuMode) this.menuPass(dt);
    if (dist >= this.cursor) this.spawnRow(dist, speed);

    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const o = this.obstacles[i];
      o.pz = o.z;
      o.z += dz + o.vz * dt;
      o.obj.position.z = o.z;
      if (o.vz > 0 && !o.horned && o.obj.position.z < 0 && o.z - o.len / 2 > -70) {
        o.horned = true;
        this.onHorn(o.obj.position.x);
      }
      if (o.z - o.len / 2 > 16) {
        this.scene.remove(o.obj);
        this.obstacles.splice(i, 1);
      }
    }
    this.updateAmbient(dz, dt);
    this.lastDz = dz;
    for (const pool of [this.stars, this.dollars]) {
      for (let i = pool.items.length - 1; i >= 0; i--) {
        const c = pool.items[i];
        c.z += dz;
        if (this.magnetOn && c.z > -26 && c.z < 0.3 && (pool !== this.dollars || Math.abs(c.x - this.mx) < 1.3)) { // v84: sky coins are only pulled from the lane you are in
          // magnet: coins fly to the runner
          const k = Math.min(1, dt * 10);
          c.x += (this.mx - c.x) * k;
          c.y += (this.my - c.y) * k;
        }
        c.rotation += dt * 4;
        pool.write(c);
        if (c.z - dz > 0.35) { // v153: a coin that has gone past the runner is removed (it never comes out behind him)
          pool.free(c);
        }
      }
    }
    if (dist >= this.nextPower) {
      this.spawnPower();
      this.nextPower = dist + 420 + Math.random() * 380;
    }
    if (dist >= this.nextToken) {
      this.spawnToken();
      this.nextToken = dist + 300 + Math.random() * 180; // v26: more often
    }
    for (let i = this.powerItems.length - 1; i >= 0; i--) {
      const p = this.powerItems[i];
      p.pz = p.z;
      p.z += dz;
      p.obj.position.z = p.z;
      p.obj.position.y = 1.35 + Math.sin((p.z + this.nextPower) * 0.35) * 0.12;
      p.obj.rotation.y += dt * 2.4;
      if (p.z > 12) {
        this.scene.remove(p.obj);
        this.powerItems.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------ power-ups
  private powerItems: { type: PowerType; x: number; z: number; pz: number; obj: THREE.Group }[] = [];
  private nextPower = 330;
  private nextToken = 190;
  private equippedRide: 'hoverboard' | 'bike' | null = null;
  private magnetOn = false;
  private mx = 0;
  private my = 1;

  setEquippedRide(ride: 'hoverboard' | 'bike' | null) { this.equippedRide = ride; }

  setMagnet(on: boolean, px: number, py: number) {
    this.magnetOn = on;
    this.mx = px;
    this.my = py;
  }

  /** a coin high up in the sky (used while the jetpack is on) */
  addSkyCoin(x: number, y: number, z0 = -C.SPAWN_DIST * 0.55, count = SKY_COUNT) {
    // One jetpack coin line of special $ coins (SKY_COUNT x SKY_GAP m); the game spawns the next one exactly one line-length later, so there are no gaps.
    for (let i = 0; i < count; i++) this.dollars.add(x, y, z0 - i * SKY_GAP);
  }

  /** v62: one jetpack coin pattern = THREE close lines side by side (same length as before: SKY_COUNT x SKY_GAP m), coins 1 m apart, lines 1.5 m apart */
  addSkyPattern(y: number, z0 = -C.SPAWN_DIST * 0.55) {
    const n = Math.round((SKY_COUNT * SKY_GAP) / 1.0);
    // lambi single line, phir narm S mor kar doosri lane; har teesri dafa do lines S shape mein
    const two = ++this.skyTurn % 3 === 0;
    let from = this.skyLane, to = from;
    for (let k = 0; k < n; k++) {
      const step = k % 30; // 18 seedhe coins, 12 coins ka mor
      if (step === 18) to = from === 1 ? (Math.random() < 0.5 ? 0 : 2) : 1;
      const m = step < 18 ? 0 : (1 - Math.cos((Math.PI * (step - 17)) / 12)) / 2;
      const x = C.LANES[from] + (C.LANES[to] - C.LANES[from]) * m;
      this.dollars.add(x, y, z0 - k);
      if (two) this.dollars.add(x + (x > C.LANES[1] + 0.01 ? -1 : 1) * Math.abs(C.LANES[1] - C.LANES[0]), y, z0 - k);
      if (step === 29) from = to;
    }
    this.skyLane = to;
  }
  private skyTurn = 0;
  private skyLane = 1;

  private makePowerObj(type: PowerType): THREE.Group | null {
    if (type === 'token') {
      // gold bar: a picture that always faces the camera (tex/goldbar.webp, 256 x 240)
      const group = new THREE.Group();
      const bar = new THREE.Sprite(this.goldMat);
      bar.scale.set(0.58, 0.54, 1); // v30: smaller still
      group.add(bar);
      return group;
    }
    if (type === 'shield') {
      // v82: shield pick-up = glowing cyan bubble with the shield picture inside (always faces the camera)
      const group = new THREE.Group();
      group.add(new THREE.Mesh(this.shieldGeo, this.shieldBubbleMat));
      const pic = new THREE.Sprite(this.shieldPicMat);
      pic.scale.set(0.9, 0.9, 1);
      group.add(pic);
      return group;
    }
    if (type === 'double' && !this.a.powerups['double']) {
      const group = new THREE.Group();
      const ringA = new THREE.Mesh(this.doubleGeo, this.doubleMat);
      const ringB = new THREE.Mesh(this.doubleGeo, this.doubleMat);
      ringA.position.x = -0.22; ringB.position.x = 0.22;
      group.add(ringA, ringB); return group;
    }
    const src = this.a.powerups[type];
    if (!src) return null;
    const m = src.clone(true);
    if (type === 'double') m.rotation.y = Math.PI / 2; // the supplied star lies in the Z-Y plane: turn its face to the camera
    const size = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3());
    m.scale.multiplyScalar(1.3 / Math.max(size.x, size.y, size.z, 1e-3));
    const b = new THREE.Box3().setFromObject(m);
    m.position.set(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, -(b.min.z + b.max.z) / 2);
    const w = new THREE.Group();
    w.add(m);
    return w;
  }

  private spawnPower() {
    const bag: PowerType[] = ['magnet', 'magnet', 'jetpack', 'double', 'sneakers']; // v144: no shield pick-ups on the track // v137: keep the collectible road shield; only the oversized bubble around the runner is removed
    // v125: equipped bikes/boards are activated only by double-tap; never spawn a bike pickup on the road.
    const type = bag[Math.floor(Math.random() * bag.length)];
    const obj = this.makePowerObj(type);
    if (!obj) return;
    const x = C.LANES[this.safeLane];
    const z = -C.SPAWN_DIST + 6; // in front of the row that was just spawned, in its free lane
    obj.position.set(x, 1.35, z);
    this.scene.add(obj);
    this.powerItems.push({ type, x, z, pz: z, obj });
  }

  private spawnToken(zOff = 9, lane = this.safeLane) {
    const obj = this.makePowerObj('token');
    if (!obj) return;
    const x = C.LANES[lane]; // the same guaranteed-open lane as the current spawn row
    const z = -C.SPAWN_DIST + zOff;
    obj.position.set(x, 1.25, z); this.scene.add(obj);
    this.powerItems.push({ type: 'token', x, z, pz: z, obj });
  }

  collectPower(px: number, py: number): PowerType | null {
    for (let i = this.powerItems.length - 1; i >= 0; i--) {
      const p = this.powerItems[i];
      if (Math.abs(p.x - px) < 1.1 && p.pz <= 1.0 && p.z >= -1.0 && py < 3.5) {
        this.scene.remove(p.obj);
        this.powerItems.splice(i, 1);
        return p.type;
      }
    }
    return null;
  }

  /** First obstacle that overlaps the player's box (or null). The obstacle's whole path since last frame is tested. */
  collides(px: number, py: number, h: number): Obstacle | null {
    const pHW = C.PLAYER_HW;
    const pHD = C.PLAYER_HD;
    for (const o of this.obstacles) {
      if (o.kind === 'ramp') continue; // a ramp is a surface, not a wall
      if (Math.abs(px - o.x) >= pHW + o.hw) continue;
      const top = o.walk ? roofTop(o.y1) : o.y1; // standing on (or stepping onto) a roof is not a hit
      if (py + h <= o.y0 || py >= top) continue;
      const near = Math.max(o.z, o.pz) + o.len / 2;
      const far = Math.min(o.z, o.pz) - o.len / 2;
      if (near <= -pHD || far >= pHD) continue;
      return o;
    }
    return null;
  }

  /** Collect coins touching the player; returns how many were collected */
  private lastDz = 0;
  collect(px: number, py: number, h: number): number {
    let n = 0;
    const cy = py + h * 0.5;
    for (const pool of [this.stars, this.dollars]) {
      for (let i = pool.items.length - 1; i >= 0; i--) {
        const c = pool.items[i];
        const wide = pool === this.dollars ? 0.95 : 0.9; // v84: jetpack lines are one per lane: only the line you are flying over is picked up
        if (c.z > -0.9 && c.z - this.lastDz < 0.35 && /* v153: swept, so slow phones do not miss coins */ Math.abs(c.x - px) < wide && Math.abs(c.y - cy) < 1.1) {
          pool.free(c);
          n += pool.value;
        }
      }
    }
    return n;
  }

  // ---------------------------------------------------------------- rows

  private spawnRow(dist: number, speed: number) {
    const diff = Math.min(1, dist / 2500);
    const early = dist < 120;
    let r = Math.random();
    // v79: the further the run, the more rows are trains (up to about a third of the other rows turn into trains by 4 km)
    if (!early && Math.random() < 0.35 * Math.min(1, dist / 4000)) r = 0.62 + Math.random() * 0.3;
    // v28: it gets harder the further you run: fewer free coin rows / single barriers, more trains
    const cR = 0.22 - 0.10 * diff;
    const cLow = cR + 0.14 - 0.04 * diff;
    const cHigh = cLow + 0.08;
    const cBridge = cHigh + 0.05;
    const cRoof = cBridge + 0.09;
    const z0 = -C.SPAWN_DIST;
    const lanes = this.shuffle([0, 1, 2]);
    let rowLen = 4;

    if (early ? r < 0.5 : r < cR) {
      // an empty row with ONE tidy coin formation (never on top of an obstacle)
      rowLen = this.spawnCoinRow(z0, lanes);
      if (!early && Math.random() < 0.3) this.spawnToken(3, Math.floor(Math.random() * 3)); // v27: a gold bar also lies in the open coin rows (the row has no obstacle)
    } else if (early ? true : r < cLow) {
      // low barriers (jump). v136: more variety: sometimes a wall over all three lanes (jump), sometimes one low and one high barrier side by side
      const n = diff > 0.15 && Math.random() < 0.22 ? 3 : diff > 0.3 && Math.random() < 0.4 ? 2 : 1;
      const mixed = n === 2 && Math.random() < 0.5;
      for (let k = 0; k < n; k++) {
        const x = C.LANES[lanes[k]];
        if (mixed && k === 1) { this.addHigh(x, z0 - 0.3); this.coinLine(x, 0.6, 4, C.COIN_GAP, z0 + 3); continue; }
        this.addLow(x, z0 - 0.3);
        this.coinArc(x, z0 - 0.3);
      }
      if (n < 3) this.coinLine(C.LANES[lanes[2]], 0.9, 7, C.COIN_GAP, z0);
      rowLen = 8;
    } else if (r < cHigh) {
      // high barriers (slide); v136: sometimes a wall over all three lanes
      const n = diff > 0.2 && Math.random() < 0.2 ? 3 : diff > 0.3 && Math.random() < 0.4 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const x = C.LANES[lanes[k]];
        this.addHigh(x, z0 - 0.3);
        this.coinLine(x, 0.6, 4, C.COIN_GAP, z0 + 3);
      }
      rowLen = 8;
    } else if (!early && dist > 150 && r < cBridge && this.bridgeCool <= 0) {
      // a footbridge you can climb: long ramp -> deck -> jump off. The two other lanes stay empty.
      const lane = lanes[0];
      rowLen = this.spawnBridge(lane, z0);
      this.bridgeCool = 7;
      this.safeLane = lane; // after the deck the ground of this lane is empty again
      this.rows.push({ dist, free: [0, 1, 2].filter((l) => l !== lane), len: rowLen });
      if (this.rows.length > 8) this.rows.shift();
    } else if (!early && dist > 200 && r < cRoof && this.roofCool <= 0) {
      // roof run: 2-3 parked trains one behind the other with a gap you have to jump. Ramp on the first one only.
      const lane = lanes[0];
      rowLen = this.spawnRoofRun(lane, z0, speed);
      this.roofCool = 4;
      this.safeLane = lanes[1]; // the two other lanes are empty ground
      this.rows.push({ dist, free: [0, 1, 2].filter((l) => l !== lane), len: rowLen });
      if (this.rows.length > 8) this.rows.shift();
    } else {
      // blocking trains / containers: always leave one reachable free lane
      const isContainer = r >= 0.93;
      // v168: often a 'wall': two parked trains, one way through, and the open lane changes
      const wall = dist > 100 && Math.random() < 0.55;
      const n = wall || (diff > 0.05 && Math.random() < 0.5 + 0.45 * diff) ? 2 : 1;
      const cand = [0, 1, 2].filter((l) => Math.abs(l - this.safeLane) <= 1);
      const other = cand.filter((l) => l !== this.safeLane);
      const pick = wall && other.length ? other : cand;
      const free = pick[Math.floor(Math.random() * pick.length)];
      let blocked = [0, 1, 2].filter((l) => l !== free);
      if (n === 1) blocked = [blocked[Math.floor(Math.random() * 2)]];
      rowLen = 0;
      for (const l of blocked) {
        const style = STYLES[Math.floor(Math.random() * STYLES.length)];
        const ramp = (style === 'br' || style === 'lhb') && Math.random() < 0.3;
        // v107: New City shows separate vehicles, not a train-long convoy (two only where a ramp leads onto the roofs)
        const len = isContainer ? 6.6 : this.cityMode ? (ramp ? 14.4 : 7.2) : this.lenFor(style, false);
        rowLen = Math.max(rowLen, len);
        const lx = C.LANES[l];
        // v112: New City skate track: ramp up, then a low rail deck to ride along
        if (!wall && this.cityMode && Math.random() < 0.25) { this.addSkate(lx, z0); rowLen = Math.max(rowLen, 18); continue; }
        if (isContainer) this.addContainer(lx, z0 - len / 2, len, false); // no ramp in front of containers
        else {
          // moving trains rush towards the player, only in lanes with nothing ahead
          // (a lot of trains just stand still, only some rush at the player)
          const vz = 18 + Math.random() * 5 + diff * 30; // v143: faster oncoming trains
          // // v136: trains come slowly at the start and get faster the further you run
          const moving = !wall && dist > 50 && this.canRush(lx, vz, speed) && this.rushOk(l, dist) && Math.random() < (this.cityMode && !ramp ? 0.85 : Math.min(0.7, 0.38 + diff * 0.3)); // v133: New City: cars mostly drive, not stand
          if (moving) {
            const mlen = this.cityMode ? 7.2 : this.lenFor(style, true);
            this.addTrain(lx, z0 - mlen / 2, mlen, style, vz);
          } else if (this.cityMode && ramp) rowLen = Math.max(rowLen, this.addCityRampPair(lx, z0, speed));
          else this.addTrain(lx, z0 - len / 2, len, style, 0, ramp);
        }
      }
      const freeLanes = [0, 1, 2].filter((l) => !blocked.includes(l));
      const coinLane = freeLanes.includes(free) ? free : freeLanes[0];
      this.coinLine(C.LANES[coinLane], 0.9, Math.max(8, Math.floor(rowLen / C.COIN_GAP)), C.COIN_GAP, z0);
      this.safeLane = coinLane;
      this.rows.push({ dist, free: freeLanes, len: rowLen });
      if (this.rows.length > 8) this.rows.shift();
    }


    this.bridgeCool--;
    this.roofCool--;
    const gap = Math.max(14, speed * (0.9 - 0.3 * diff));
    this.cursor = dist + rowLen + gap;
  }

  /**
   * v136: New City: two cars one behind the other. They used to stand nose to tail (0.35 m apart), so you could walk from one roof to the next.
   * Now there is a gap you have to JUMP (a runner who does not jump drops into the gap and hits the front of the next car).
   * Returns the length of the whole pair.
   */
  private addCityRampPair(x: number, z0: number, speed: number): number {
    const gap = THREE.MathUtils.clamp(speed * 0.45, 8, 45);
    const first = this.obstacles.length;
    this.addTrain(x, z0 - 3.6, 7.2, 'br', 0, true);
    const car = this.obstacles[first];
    if (car?.walk) {
      for (let k = 0; k <= 6; k++) this.addCoin(x, car.y1 + 0.9 + 1.7 * Math.sin((Math.PI * k) / 6), z0 - 7.2 - (gap * k) / 6);
    }
    return 14.4 + gap;
  }

  /** A rushing train may only spawn if it can never catch an obstacle ahead of it in the same lane */
  /** A walkable footbridge: 12 m ramp up, a 30 m deck 4.2 m high with railings (run, collect coins, jump off). Under it the lane is free. */
  private spawnBridge(lane: number, z0: number): number {
    const x = C.LANES[lane];
    const len = 30;
    const deckY = 4.2;
    const w = 2.4;
    const g = new THREE.Group();
    const box = (bw: number, bh: number, bd: number, mat: THREE.Material, px: number, py: number, pz: number) => {
      const m = new THREE.Mesh(this.unitBox, mat); // one shared unit cube, scaled: no extra GPU memory per bridge
      m.scale.set(bw, bh, bd);
      m.position.set(px, py, pz);
      g.add(m);
    };
    box(w, 0.35, len, this.bridgeMat, 0, deckY - 0.175, 0);
    for (const sx of [-1, 1]) {
      box(0.1, 0.9, len, this.railMat, sx * (w / 2 - 0.05), deckY + 0.45, 0);
      for (const sz of [-1, 0, 1]) box(0.32, deckY - 0.35, 0.32, this.postMat, sx * (w / 2 - 0.16), (deckY - 0.35) / 2, sz * (len / 2 - 0.5));
    }
    g.scale.x = C.LANE_K;
    this.place(g, x, z0 - len / 2);
    this.obstacles.push({ kind: 'train', x, z: z0 - len / 2, pz: z0 - len / 2, len, hw: (w / 2) * C.LANE_K, y0: 3.9, y1: deckY, vz: 0, walk: true, obj: g });
    this.addRamp(x, z0, deckY, 12);
    this.coinLine(x, deckY + 0.9, 12, C.COIN_GAP_UP, z0 - 3);
    return len;
  }

  /**
   * Roof run: 2-3 walkable trains in ONE lane, first with a ramp, separated by a gap that is too wide to just drop through
   * (about 0.4 s of running) but easy to jump (a jump lasts 0.78 s). A coin arc over each gap shows where to jump.
   * The other two lanes stay empty. Returns the length of the row.
   */
  private spawnRoofRun(lane: number, z0: number, speed: number): number {
    const x = C.LANES[lane];
    const count = Math.random() < 0.5 ? 2 : 3;
    const gap = THREE.MathUtils.clamp(speed * 0.45, 8, 45); // v136: wide enough that a runner who does not jump drops (more than ROOF_CATCH) and hits the next car
    let near = z0; // end of the next train that faces the player
    for (let i = 0; i < count; i++) {
      const len = this.cityMode ? 7.2 : (6 + Math.floor(Math.random() * 3)) * 4.8; // 6-8 carriages
      const first = this.obstacles.length;
      this.addTrain(x, near - len / 2, len, 'br', 0, i === 0);
      const train = this.obstacles[first];
      near -= len;
      if (i < count - 1 && train?.walk) {
        // coin arc over the gap: starts on the roof edge, peaks above the gap, lands on the next roof
        const roofY = train.y1;
        for (let k = 0; k <= 6; k++) this.addCoin(x, roofY + 0.9 + 1.7 * Math.sin((Math.PI * k) / 6), near - (gap * k) / 6);
      }
      near -= gap;
    }
    return z0 - near - gap; // total length of the trains and the gaps between them
  }

  /**
   * One tidy coin formation on an otherwise empty row. Formations rotate (never the same one twice in a row),
   * all coins sit on the exact same heights and spacing, and they never overlap a train, barrier or container.
   * Returns the length of the row.
   */
  private spawnCoinRow(z0: number, lanes: number[]): number {
    const pattern = this.patternIndex++ % 8; // v35: 5 old patterns + zigzag, wave, ping-pong (nothing random)
    const L = C.LANES;
    if (pattern === 0) {
      // three straight lines side by side
      for (const lane of [lanes[0] === 2 ? 1 : 0, lanes[0] === 2 ? 2 : 1]) this.coinLine(L[lane], 0.95, 9, C.COIN_GAP_UP, z0 - 1); // v41: never more than two lines
      return 9 * C.COIN_GAP_UP + 2;
    }
    if (pattern === 1) {
      // one long line
      this.coinLine(L[lanes[0]], 0.95, 14, C.COIN_GAP_UP, z0 - 1);
      return 14 * C.COIN_GAP_UP + 2;
    }
    if (pattern === 2 || pattern >= 5) {
      // v41: easy S: stay in a lane, glide to the neighbouring lane, stay, glide back
      const other = lanes[0] === 1 ? (this.patternIndex % 2 ? 0 : 2) : 1;
      const n = 24;
      for (let i = 0; i < n; i++) {
        const u = Math.min(1, Math.max(0, i < 14 ? (i - 6) / 4 : (20 - i) / 4));
        const e = u * u * (3 - 2 * u);
        this.addCoin(L[lanes[0]] + (L[other] - L[lanes[0]]) * e, 0.95, z0 - 1 - i * C.COIN_GAP);
      }
      return n * C.COIN_GAP + 2;
    }
    if (pattern === 3) {
      // one arc to jump through (9 coins, smooth)
      for (let i = 0; i < 9; i++) this.addCoin(L[lanes[0]], 0.95 + 1.9 * Math.sin((Math.PI * i) / 8), z0 - 1 - i * C.COIN_GAP);
      return 9 * C.COIN_GAP + 2;
    }
    // two lines in neighbouring lanes
    const a = Math.random() < 0.5 ? 0 : 1;
    for (const lane of [a, a + 1]) this.coinLine(L[lane], 0.95, 12, C.COIN_GAP_UP, z0 - 1);
    return 12 * C.COIN_GAP_UP + 2;
  }

  /** rows with a train barrier that are still around: which lanes were left free in them */
  private rows: { dist: number; free: number[]; len: number }[] = [];
  stopMoving() {
    for (const o of this.obstacles) o.vz = 0;
  }
  /** A rushing train may only use a lane that is NOT one of the free lanes of a row that is still on its way: otherwise
   *  it could arrive together with that row and leave no way through. Only one rusher at a time. */
  private rushOk(laneIdx: number, dist: number) {
    if (this.obstacles.some((o) => o.kind === 'train' && o.vz > 0)) return false;
    for (const r of this.rows) {
      const z0now = -C.SPAWN_DIST + (dist - r.dist);
      if (z0now - r.len > 20) continue; // already behind the runner
      const others = r.free.filter((f) => f !== laneIdx);
      if (others.length === 0) return false;
    }
    return true;
  }
  private canRush(lx: number, vz: number, speed: number) {
    for (const o of this.obstacles) {
      if (o.x !== lx) continue;
      const farEnd = o.z - o.len / 2;
      const closing = vz - o.vz;
      if (closing <= 0) continue;
      const tCatch = (farEnd + C.SPAWN_DIST) / closing;
      const tLeave = (16 - farEnd) / (speed + o.vz);
      if (tCatch <= tLeave) return false;
    }
    return true;
  }

  private shuffle<T>(a: T[]): T[] {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ------------------------------------------------------------ builders

  /** Train body with chamfered (rounded-looking) roof corners, like the painted engine front */
  private trainGeo(len: number) {
    let g = this.trainGeos.get(len);
    if (g) return g;
    const prof: [number, number][] = [
      [1.3, 0],
      [1.3, 2.55],
      [1.0, 2.85],
      [0.8, 3.0],
      [-0.8, 3.0],
      [-1.0, 2.85],
      [-1.3, 2.55],
      [-1.3, 0],
    ];
    const rep = Math.max(1, Math.round(len / TRAIN_TEX_M));
    const h = len / 2;
    const pos: number[] = [];
    const uv: number[] = [];
    const quad = (a: [number, number], b: [number, number]) => {
      const va = a[1] / 3.0;
      const vb = b[1] / 3.0;
      pos.push(a[0], a[1], -h, b[0], b[1], -h, b[0], b[1], h, a[0], a[1], -h, b[0], b[1], h, a[0], a[1], h);
      uv.push(0, va, 0, vb, rep, vb, 0, va, rep, vb, rep, va);
    };
    for (const i of [0, 1, 2, 4, 5, 6]) quad(prof[i], prof[i + 1]); // painted walls + chamfers
    quad(prof[3], prof[4]); // roof
    const cap = (z: number) => {
      for (let i = 0; i < prof.length; i++) {
        const p = prof[i];
        const q = prof[(i + 1) % prof.length];
        pos.push(0, 1.5, z, p[0], p[1], z, q[0], q[1], z);
        uv.push(0, 0, 0, 0, 0, 0);
      }
    };
    cap(h);
    cap(-h);
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.addGroup(0, 36, 0); // walls
    g.addGroup(36, 6, 1); // roof
    g.addGroup(42, 24, 2); // front cap
    g.addGroup(66, 24, 3); // back cap
    g.computeVertexNormals();
    this.trainGeos.set(len, g);
    return g;
  }

  /** Green or red version of the carriage model (only the body paint changes). */
  private carOf(red: boolean): THREE.Group | undefined {
    if (!this.baseCar) return undefined;
    const key = red ? 1 : 0;
    if (this.carVariant[key]) return this.carVariant[key];
    const v = this.baseCar.clone(true);
    const cache = new Map<THREE.Material, THREE.Material>();
    v.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const list = Array.isArray(m.material) ? m.material : [m.material];
      const out = list.map((mt) => {
        let c = cache.get(mt);
        if (!c) {
          c = mt.clone();
          if (c.name === 'Cream') (c as THREE.MeshLambertMaterial).color.set(red ? 0xc23b2e : 0x1f8a4c);
          cache.set(mt, c);
        }
        return c;
      });
      m.material = Array.isArray(m.material) ? out : out[0];
    });
    this.carVariant[key] = v;
    return v;
  }

  private yl = new Map<string, number>();
  private dims(name: string) {
    let v = this.zl.get(name);
    if (v === undefined) {
      const bb = new THREE.Box3().setFromObject(this.kit!.parts[name]);
      v = Math.max(0.1, bb.max.z - bb.min.z);
      this.zl.set(name, v);
      this.xl.set(name, Math.max(0.1, bb.max.x - bb.min.x));
      this.yl.set(name, Math.max(0.1, bb.max.y - bb.min.y));
    }
    return { z: v, x: this.xl.get(name)!, y: this.yl.get(name)! };
  }

  private zLen(name: string) {
    return this.dims(name).z;
  }

  private has(name: string) {
    return !!this.kit?.parts[name];
  }

  /** train lengths that look right for each style (unit = one 4.8 m kit carriage) */
  private lenFor(style: TrainStyle, moving: boolean) {
    const U = 4.8;
    const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
    if (style === 'br') return (moving ? pick([5, 8]) : pick([8, 11, 14, 18, 22])) * U; // whole cars, long roofs to run on (v80: some very long trains)
    if (style === 'lhb' && this.a.worldPieces['train_lhb']) return moving ? LHB_LEN : pick([LHB_LEN, LHB_LEN, 2 * LHB_LEN]); // 1 or 2 coach pairs
    if (style === 'lhb') return (moving ? pick([5, 8]) : pick([8, 11, 14])) * U; // model missing: a Kenney train of the same kind of length
    if (style === 'hs' && this.has('x-hs')) return pick(moving ? [3 + 1, 3 + 2] : [3 + 1, 3 + 2, 3 + 3, 3 + 6, 3 + 9]) * U; // nose = 3 units
    if (style === 'poly' && this.has('x-poly')) return pick(moving ? [3, 5] : [3, 5, 7, 11, 15]) * U; // loco 1 + cars of 2
    return moving ? pick([10, 12, 14]) : pick([12, 16, 20]);
  }

  /** Train built from light pieces. Pieces are listed rear -> front (the front faces +z, towards the player). */
  private kitTrain(len: number, style: TrainStyle) {
    const k = this.kit!;
    const U = 4.8;
    const pieces: { name: string; w: number }[] = [];
    const rnd = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
    const ok = (names: string[]) => names.filter((n) => k.parts[n]);

    if (style === 'br') {
      // Walkable passenger train (kept the old name 'br'): Kenney subway / bullet cars, all with the same flat roof
      const fam = rnd(WALK_FAMILIES.filter((f) => k.parts[`train-electric-${f}-a`]));
      const n = Math.max(2, Math.round(len / U));
      for (let i = 0; i < n && fam; i++) pieces.push({ name: `train-electric-${fam}-${i === n - 1 ? 'a' : i === 0 ? 'c' : 'b'}`, w: 1 });
    } else if (style === 'hs' && this.has('x-hs')) {
      const n = Math.max(1, Math.round(len / U - 3));
      const cars = ok(['train-electric-bullet-b', 'train-electric-bullet-c']);
      for (let i = 0; i < n; i++) pieces.push({ name: rnd(cars) ?? 'x-hs', w: 1 });
      pieces.push({ name: 'x-hs', w: 3 });
    } else if (style === 'poly' && this.has('x-poly')) {
      const n = Math.max(1, Math.round((len / U - 1) / 2));
      for (let i = 0; i < n; i++) pieces.push({ name: 'x-poly', w: 2 });
      pieces.push({ name: rnd(ok(['train-locomotive-passenger-a', 'train-locomotive-passenger-b', 'train-diesel-box-a'])) ?? 'x-poly', w: 1 });
    } else {
      const n = Math.max(2, Math.round(len / U));
      const passenger = style === 'passenger' || style === 'hs' || style === 'poly';
      const st = rnd(PASS_STYLES.filter((x) => k.parts[`train-electric-${x}-a`]));
      for (let i = 0; i < n; i++) {
        const last = i === n - 1;
        const name = passenger
          ? `train-electric-${st}-${last ? 'a' : i === 0 ? 'c' : 'b'}`
          : last
            ? `train-${rnd(ok(LOCOS.map((x) => `train-${x}`)).map((x) => x.slice(6)))}`
            : `train-carriage-${rnd(ok(CARS.map((x) => `train-carriage-${x}`)).map((x) => x.slice(15)))}`;
        pieces.push({ name, w: 1 });
      }
    }

    const W = pieces.reduce((a, p) => a + p.w, 0);
    const unit = len / W;
    const g = new THREE.Group();
    let z = -len / 2;
    let hw = 0;
    let roofH = Infinity;
    for (const p of pieces) {
      const src = k.parts[p.name];
      if (!src) {
        z += p.w * unit;
        continue;
      }
      const d = this.dims(p.name);
      const c = src.clone(true);
      c.scale.z = (p.w * unit) / d.z;
      c.scale.y = TRAIN_Y; // taller trains
      c.position.set(0, 0.3, z + (p.w * unit) / 2);
      g.add(c);
      z += p.w * unit;
      hw = Math.max(hw, d.x / 2);
      const sourceBounds = new THREE.Box3().setFromObject(src);
      // Child meshes are placed at y=0.3; use their actual model-space top,
      // not the bounding-box height (which assumes the source origin is at its feet).
      roofH = Math.min(roofH, 0.3 + sourceBounds.max.y * TRAIN_Y);
    }
    // v48: some parked trains carry the TRACKOO graffiti on both sides (about 1 in 4, never the short ones)
    if (style === 'br' && len >= 10 && Number.isFinite(roofH)) {
      Spawner.graffiti();
      const dh = Math.min(2.4, (roofH - 0.3) * 0.75);
      const dw = len - 1.2; // the paint runs the whole length: the picture repeats every dh * 4.92 m
      const rep = Math.max(1, Math.round(dw / (dh * 4.92)));
      for (const sgn of [1, -1]) {
        const pg = new THREE.PlaneGeometry(dw, dh);
        const uv = pg.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * rep);
        const m = new THREE.Mesh(pg, graffitiMat);
        m.rotation.y = sgn * Math.PI / 2;
        m.position.set(sgn * (hw + 0.03), 0.3 + (roofH - 0.3) * 0.5, 0);
        g.add(m);
      }
    }
    if ((style === 'br' || style === 'lhb') && Number.isFinite(roofH)) g.userData.roof = roofH; // flat collision plane at the lowest carriage roof
    g.userData.hw = THREE.MathUtils.clamp(hw, 1.0, 1.5);
    return g;
  }

  /** The supplied Indian Railway LHB coach (two coaches per model, 25.6 m): one to three of them end to end. */
  private lhbTrain(len: number) {
    const src = this.a.worldPieces['train_lhb'];
    if (!src) return undefined;
    const n = Math.max(1, Math.round(len / LHB_LEN));
    const g = new THREE.Group();
    for (let i = 0; i < n; i++) {
      const c = src.clone(true);
      c.scale.set(LHB_SCALE_X, TRAIN_Y, 1);
      c.position.set(0, 0.3, -len / 2 + (i + 0.5) * LHB_LEN);
      g.add(c);
    }
    g.userData.hw = 1.26; // 2.86 m x 0.88 / 2
    g.userData.roof = 0.3 + LHB_TOP * TRAIN_Y * 0.95; // flat plane a hair under the highest point of the curved roof
    return g;
  }

  /** v89: true on the New City map: every "train" is a convoy of buses / trucks on the road (same size, same flat roof, same hit-box) */
  cityMode = false;
  private vehGeos = new Map<string, THREE.BufferGeometry>();
  private vehMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private static readonly VEH_COLORS = [0xd93b30, 0x2a6fdb, 0xf2b705, 0x1f9d55, 0xf08a24, 0x8e44ad, 0xe8e8e8, 0x14a3b8];
  private static readonly VEH_ROOF = 3.5; // flat roof height (m): like the trains, the runner can stand on it

  /** One merged, vertex-coloured mesh per (length, colour): bodies, windows, lights, wheels = ONE draw call per convoy. */
  private vehicleGeo(len: number, ci: number) {
    const key = `${len}|${ci}`;
    const hit = this.vehGeos.get(key);
    if (hit) return hit;
    const parts: THREE.BufferGeometry[] = [];
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number) => {
      const b = new THREE.BoxGeometry(w, h, d).toNonIndexed();
      b.translate(x, y, z);
      const col = new THREE.Color(hex);
      const n = b.getAttribute('position').count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
      b.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      parts.push(b);
    };
    const wheel = (x: number, y: number, z: number) => {
      const c = new THREE.CylinderGeometry(0.5, 0.5, 0.4, 14).toNonIndexed();
      c.rotateZ(Math.PI / 2);
      c.translate(x, y, z);
      const col = new THREE.Color(0x15171a);
      const n = c.getAttribute('position').count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
      c.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      parts.push(c);
    };
    const roof = Spawner.VEH_ROOF;
    const n = Math.max(1, Math.round(len / 11));
    const ul = len / n; // one vehicle
    const base = Spawner.VEH_COLORS[ci % Spawner.VEH_COLORS.length];
    const bodyBottom = 0.65;
    const bodyH = roof - bodyBottom;
    for (let i = 0; i < n; i++) {
      const z0 = -len / 2 + (i + 0.5) * ul;
      const hex = i % 2 === 0 ? base : Spawner.VEH_COLORS[(ci + 3) % Spawner.VEH_COLORS.length];
      const L = ul - 0.3;
      box(2.56, bodyH, L, 0, bodyBottom + bodyH / 2, z0, hex); // body
      box(2.6, 0.12, L - 0.2, 0, roof - 0.06, z0, 0xdfe3e6); // light roof panel: flat, walkable
      box(2.6, 0.18, L - 0.1, 0, bodyBottom + 0.09, z0, 0x2b2d31); // dark skirt
      box(2.6, 0.9, L - 3.2, 0, roof - 1.15, z0 - 0.5, 0x1b2a3a); // side window band
      box(2.58, 1.15, 0.06, 0, roof - 1.2, z0 + L / 2, 0x1b2a3a); // windscreen (front, towards the runner)
      box(2.58, 0.5, 0.06, 0, bodyBottom + 0.45, z0 + L / 2 + 0.01, 0x3a3d42); // grille / bumper
      for (const sx of [-1, 1]) {
        box(0.42, 0.2, 0.08, sx * 0.85, bodyBottom + 0.5, z0 + L / 2 + 0.04, 0xfff2b0); // headlights
        box(0.42, 0.2, 0.08, sx * 0.85, bodyBottom + 0.5, z0 - L / 2 - 0.04, 0xd02020); // tail lights
        for (const wz of [L / 2 - 1.5, -L / 2 + 1.7]) wheel(sx * 1.2, 0.5, z0 + wz);
      }
    }
    const g = mergeGeometries(parts)!;
    parts.forEach((p) => p.dispose());
    this.vehGeos.set(key, g);
    return g;
  }

  /** v135: road cars of the New City, cached (the list only changes when the city files arrive) */
  private roadCars?: { n: number; list: Prepped[] };
  private cityRoadCars(): Prepped[] {
    const n = this.a.props.length;
    if (!this.roadCars || this.roadCars.n !== n) this.roadCars = { n, list: this.a.props.filter((p) => p.only === 'city' && p.vehicle && p.road !== false) };
    return this.roadCars.list;
  }

  private cityVehicles(len: number) {
    // Road traffic uses only road cars (assets.ts normalises them to 4.2–4.8 m, front towards +z = the player).
    // Cycles are normalised to 1.7 m and rickshaws to 2.6 m, but both remain
    // kerbside scenery: never stretch either into a road convoy / obstacle.
    const all = this.cityRoadCars();
    if (!all.length) {
      const g = new THREE.Group();
      const m = new THREE.Mesh(this.vehicleGeo(len, Math.floor(Math.random() * Spawner.VEH_COLORS.length)), this.vehMat);
      g.add(m); g.userData.hw = 1.3; g.userData.roof = Spawner.VEH_ROOF; return g;
    }
    const g = new THREE.Group();
    const n = Math.max(1, Math.round(len / 7.2));
    const ul = len / n;
    const GAP = 0.35; // two cars of a ramp pair stand nose to tail: no empty stretch that still has a hit-box
    let maxRoof = 0, maxHalfWidth = 0;
    const placed: { w: THREE.Group; d: number }[] = [];
    for (let i = 0; i < n; i++) {
      const car = all[Math.floor(Math.random() * all.length)];
      // Uniform scale only: no width/height/length stretching.
      const k = 1.25; // v168: full size next to the runner, same proportions
      const w = new THREE.Group();
      w.add(car.obj.clone(true));
      w.scale.setScalar(k);
      g.add(w);
      placed.push({ w, d: car.d * k });
      maxHalfWidth = Math.max(maxHalfWidth, car.w * k * 0.5);
      maxRoof = Math.max(maxRoof, car.h * k);
    }
    // lay the cars out nose to tail and centre the whole row on the group origin: the hit-box (userData.len) is then exactly what is drawn
    const total = placed.reduce((t, c) => t + c.d, 0) + GAP * (n - 1);
    let z = -total / 2;
    for (const c of placed) { c.w.position.z = z + c.d / 2; z += c.d + GAP; }
    g.userData.len = total; // v135: a car is shorter than its 7.2 m slot: the hit-box follows the real car (it used to be the whole slot: invisible walls in front of / behind every car)
    g.userData.hw = Math.max(1.0, Math.min(1.55, maxHalfWidth));
    g.userData.roof = Math.max(1.4, Math.min(Spawner.VEH_ROOF, maxRoof));
    return g;
  }

  private makeTrainObj(len: number, style: TrainStyle) {
    if (this.cityMode) return this.cityVehicles(len);
    const red = Math.random() < 0.5; // painted carriages: red or green
    if (style === 'lhb') {
      const l = this.lhbTrain(len);
      if (l) return l;
    }
    if (this.kit) return this.kitTrain(len, style === 'lhb' ? 'br' : style); // the Kenney train models you sent
    const car = this.carOf(red);
    if (car) {
      const CAR_LEN = 13.96;
      const g = new THREE.Group();
      const n = Math.max(1, Math.round(len / CAR_LEN));
      for (let i = 0; i < n; i++) {
        const c = car.clone();
        c.scale.z = len / (n * CAR_LEN);
        c.position.set(0, 0.35, -len / 2 + ((i + 0.5) * len) / n);
        g.add(c);
      }
      const under = new THREE.Mesh(this.underGeo, this.matDark);
      under.scale.z = len - 1;
      under.position.y = 0.3;
      g.add(under);
      for (const zz of [len / 2 - 3, -len / 2 + 3]) {
        const b = new THREE.Mesh(this.bogieGeo, this.matDark);
        b.position.set(0, 0.25, zz);
        g.add(b);
      }
      return g;
    }
    const g = new THREE.Group();
    const side = red ? this.matRed : this.matGreen;
    const body = new THREE.Mesh(this.trainGeo(len), [side, this.matRoof, this.matSolidGreen, this.matDark]);
    body.position.y = 0.5;
    g.add(body);
    const under = new THREE.Mesh(this.underGeo, this.matDark);
    under.scale.z = len - 1;
    under.position.y = 0.3;
    g.add(under);
    for (const zz of [len / 2 - 3, -len / 2 + 3]) {
      const b = new THREE.Mesh(this.bogieGeo, this.matDark);
      b.position.set(0, 0.25, zz);
      g.add(b);
    }
    const front = new THREE.Mesh(this.frontGeo, this.matFront);
    front.position.set(0, 2.0, len / 2 + 0.03);
    g.add(front);
    return g;
  }

  private addTrain(x: number, z: number, len: number, style: TrainStyle, vz: number, ramp = false) {
    const g = this.makeTrainObj(len, style);
    g.scale.x = C.LANE_K * C.TRAIN_K; // v88: trains a little wider, so they sit on their tracks
    this.place(g, x, z);
    // hit-box width follows the model that is really drawn (and the narrower lanes)
    const hw = ((g.userData.hw as number | undefined) ?? 1.3) * C.LANE_K * C.TRAIN_K; // painted box train is 2.6 m wide
    const roof = g.userData.roof as number | undefined;
    // every train with a flat roof can be stood on, also an oncoming one: landing on its roof is not a hit (the roof carries the runner back)
    const walk = !!roof;
    const own = g.userData.len as number | undefined; // New City: the real length of the cars (shorter than the slot)
    const hit = own ?? len; // a single car is shorter than its slot
    this.obstacles.push({ kind: 'train', x, z, pz: z, len: hit, hw, y0: 0.4, y1: walk && roof ? roof : 3.6, vz, walk, obj: g });
    if (walk && roof && vz === 0) {
      const near = z + hit / 2; // end of the vehicle that faces the player
      // v136: in the New City the ramp is narrower than the car (it was as wide as the car and as high as its roof: it hid the whole car from the player)
      if (ramp) this.addRamp(x, near, roof, RAMP_L, own ? Math.min(C.LANE_K, (hw * 0.72) / 1.15) : C.LANE_K);
      // coins on the roof only as far as the roof really goes (a short car carries a short line, never one that hangs in the air behind it)
      const n = own ? Math.floor((hit - 1.2) / C.COIN_GAP_UP) + 1 : Math.max(8, Math.min(36, Math.floor((len - 4) / C.COIN_GAP_UP)));
      if (n >= 2) this.coinLine(x, roof + 0.9, n, C.COIN_GAP_UP, near - (own ? 0.6 : 2)); // at least eight coins on every walkable railway roof
    }
  }
  private skateParts?: { deck: THREE.BufferGeometry; rail: THREE.BufferGeometry; dm: THREE.Material; rm: THREE.Material };

  private addSkate(x: number, z0: number) {
    const len = 18, roof = 1.2;
    const p = (this.skateParts ??= {
      deck: new THREE.BoxGeometry(2.3, roof - 0.04, len),
      rail: new THREE.CylinderGeometry(0.07, 0.07, len, 10).rotateX(Math.PI / 2),
      dm: new THREE.MeshLambertMaterial({ color: 0x39404d }),
      rm: new THREE.MeshBasicMaterial({ color: 0x38e1ff }),
    });
    const g = new THREE.Group();
    const deck = new THREE.Mesh(p.deck, p.dm);
    deck.position.y = (roof - 0.04) / 2;
    g.add(deck);
    for (const sx of [-1.1, 1.1]) {
      const rail = new THREE.Mesh(p.rail, p.rm);
      rail.position.set(sx, roof, 0);
      g.add(rail);
    }
    const z = z0 - len / 2;
    this.place(g, x, z);
    this.obstacles.push({ kind: 'train', x, z, pz: z, len, hw: 1.15 * C.LANE_K, y0: 0.4, y1: roof, vz: 0, walk: true, obj: g });
    this.addRamp(x, z0, roof);
    this.coinLine(x, roof + 0.9, 8, C.COIN_GAP_UP, z0 - 2);
  }

  private artTex: THREE.Texture[] = [];
  /** A painted truck-art stripe with flowers and the game name, drawn with the canvas (no image file needed). */
  private makeArt(variant: number): THREE.Texture {
    const pal = [
      ['#1f8a4c', '#ffd23f', '#e63946', '#fff3c4'],
      ['#c0272d', '#ffd23f', '#1f8a4c', '#fff3c4'],
      ['#1769d6', '#ff9f1c', '#ffd23f', '#ffffff'],
    ][variant % 3];
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 128;
    const g = cv.getContext('2d')!;
    g.fillStyle = pal[0];
    g.fillRect(0, 0, 1024, 128);
    g.fillStyle = pal[1];
    g.fillRect(0, 0, 1024, 12);
    g.fillRect(0, 116, 1024, 12);
    for (let x = 48; x < 1024; x += 128) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        g.fillStyle = k % 2 ? pal[2] : pal[1];
        g.beginPath();
        g.ellipse(x + Math.cos(a) * 17, 64 + Math.sin(a) * 17, 11, 6, a, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = pal[3];
      g.beginPath();
      g.arc(x, 64, 8, 0, Math.PI * 2);
      g.fill();
    }
    g.font = '900 60px Impact, "Arial Black", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 10;
    g.strokeStyle = '#1a1a1a';
    g.strokeText('TRACKOO', 560, 66);
    g.fillStyle = pal[1];
    g.fillText('TRACKOO', 560, 66);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  }
  private addTrainArt(g: THREE.Object3D, x: number, zc: number, plen: number, variant: number) {
    if (typeof document === 'undefined') return;
    if (!this.artTex[variant]) this.artTex[variant] = this.makeArt(variant);
    const reps = Math.max(1, Math.round(plen / 9));
    const mat = new THREE.MeshBasicMaterial({ map: this.artTex[variant], transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    for (const side of [-1, 1]) {
      const geo = new THREE.PlaneGeometry(plen * 0.9, 0.85);
      const uv = geo.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * reps);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(side * x, 0.3 + 1.45, zc);
      m.rotation.y = side * (Math.PI / 2);
      g.add(m);
    }
  }

  private rampGeos = new Map<string, THREE.BufferGeometry>();
  private rampMat = new THREE.MeshLambertMaterial({ color: 0xb07a45, side: THREE.DoubleSide });

  private rampMats?: THREE.Material[];
  private makeRampMats(): THREE.Material[] {
    // dark deck with glowing chevrons pointing up the slope and neon edges
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#4a5563';
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#5b6676';
    for (let y = 0; y < 256; y += 16) g.fillRect(24, y, 208, 2);
    const chevron = (y: number, col: string) => {
      g.shadowColor = col;
      g.shadowBlur = 0;
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(34, y + 70);
      g.lineTo(128, y);
      g.lineTo(222, y + 70);
      g.lineTo(222, y + 100);
      g.lineTo(128, y + 30);
      g.lineTo(34, y + 100);
      g.closePath();
      g.fill();
    };
    chevron(10, '#ffd23f');
    chevron(138, '#ffd23f');
    g.shadowBlur = 0;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 10, 256);
    g.fillRect(246, 0, 10, 256);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return [new THREE.MeshBasicMaterial({ map: t }), new THREE.MeshLambertMaterial({ color: 0x6c7684, side: THREE.DoubleSide })];
  }

  /** A wooden ramp in front of a train: low end towards the player, as high as the roof where it meets the train */
  private addRamp(x: number, near: number, roof: number, L = RAMP_L, wK: number = C.LANE_K) {
    const key = `${roof.toFixed(2)}_${L}`;
    let geo = this.rampGeos.get(key);
    if (!geo) {
      const w = 1.15;
      const A = [-w, 0, L / 2], B = [w, 0, L / 2], Cc = [-w, roof, -L / 2], D = [w, roof, -L / 2], E = [-w, 0, -L / 2], F = [w, 0, -L / 2];
      const tri = (a: number[], b: number[], c: number[]) => [...a, ...b, ...c];
      const pos = [...tri(A, B, D), ...tri(A, D, Cc), ...tri(A, Cc, E), ...tri(B, F, D), ...tri(Cc, D, F), ...tri(Cc, F, E)];
      const vL = Math.sqrt(L * L + roof * roof) / 2.4; // one chevron pair per ~2.4 m of slope
      const uv = [0, 0, 1, 0, 1, vL, 0, 0, 1, vL, 0, vL, ...new Array(24).fill(0)];
      geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.addGroup(0, 6, 0); // top surface: wood planks
      geo.addGroup(6, 12, 1); // sides: steel
      geo.computeVertexNormals();
      this.rampGeos.set(key, geo);
    }
    if (!this.rampMats) this.rampMats = this.makeRampMats();
    const g = new THREE.Mesh(geo, this.rampMats);
    const z = near + L / 2;
    g.scale.x = wK;
    this.place(g, x, z);
    this.obstacles.push({ kind: 'ramp', x, z, pz: z, len: L, hw: 1.15 * wK, y0: 0, y1: roof, vz: 0, obj: g });
  }

  /** "Save me": remove everything between zFront (ahead, negative) and zBack (behind the runner, positive) so he restarts in clear track. */
  clearAround(zFront: number, zBack: number) {
    this.obstacles = this.obstacles.filter((o) => {
      const far = Math.min(o.z, o.pz) - o.len / 2;
      const near = Math.max(o.z, o.pz) + o.len / 2;
      if (near < zFront || far > zBack) return true;
      this.scene.remove(o.obj);
      return false;
    });
    for (let i = this.powerItems.length - 1; i >= 0; i--) {
      const p = this.powerItems[i];
      if (p.z < zFront || p.z > zBack) continue;
      this.scene.remove(p.obj);
      this.powerItems.splice(i, 1);
    }
  }

  /** v136: Game Over: the camera stands in front of the hero, so everything between the camera and him (trains, cars, ramps, coins) is removed. */
  clearView(zFront: number, zBack: number) {
    this.clearAround(zFront, zBack);
    for (const pool of [this.stars, this.dollars]) {
      for (let i = pool.items.length - 1; i >= 0; i--) {
        const c = pool.items[i];
        if (c.z >= zFront && c.z <= zBack) pool.free(c);
      }
    }
  }

  /** Height of the surface under the runner (z = 0): the ground, a ramp, or the roof of a parked train */
  surfaceAt(px: number, feetY: number, previousSupport = 0): number {
    let best = 0;
    for (const o of this.obstacles) {
      if (o.kind !== 'ramp' && !o.walk) continue;
      // roofs: the support reaches a little past the train's side, so two parallel trains (0.16 m apart) hand the runner
      // over to each other while he changes lane; before this he fell through the crack between them
      if (Math.abs(px - o.x) > (o.kind === 'ramp' ? o.hw - 0.1 : o.hw + 0.15)) continue;
      const near = o.z + o.len / 2;
      const far = o.z - o.len / 2;
      // a roof starts catching the runner at the same moment the train's front would hit him (PLAYER_HD earlier than the exact z = 0)
      const m = o.kind === 'ramp' ? 0 : C.PLAYER_HD;
      if (far > m || near < -m) continue;
      if (o.kind === 'ramp') {
        const rampWorldY = (o.y1 * near) / o.len; // 0 at the low end, exact roof height at the train end
        const rampRootY = rampWorldY - C.FLOOR_Y;
        // Step onto the ramp when below or close to its surface; ignore it when jumping well above.
        // ramp ke upar jump karte waqt bhi sahara rahe, warna aage train se takra kar mar jata tha
        best = Math.max(best, rampRootY);
      } else {
        // A roof is reachable from another roof, but never by jumping directly
        // from track level. The ramp is the only ground-to-roof transition.
        if (previousSupport <= 0.05) continue;
        const roofY = roofRootY(o.y1);
        const stepLow = roofY - ROOF_CATCH;
        // Keep the roof as the active support while jumping above it; this lets
        // the player land on the next roof instead of losing roof context at the apex.
        const stepHigh = roofY + 12.0;
        if (feetY >= stepLow && feetY <= stepHigh) best = Math.max(best, roofY + ROOF_CLEAR);
      }
    }
    return best;
  }

  /** Decorative trains on the two outer tracks: parked/slow ones and fast oncoming ones */
  private updateAmbient(dz: number, dt: number) {
    for (let i = this.ambient.length - 1; i >= 0; i--) {
      const m = this.ambient[i];
      m.z += dz + m.vz * dt;
      m.obj.position.z = m.z;
      if (m.siren && !m.sirened && m.z > -52) {
        m.sirened = true;
        if (m.siren === 'police') this.onPoliceSiren();
        else this.onAmbulanceSiren();
      }
      if (m.z - m.len / 2 > 18) {
        this.scene.remove(m.obj);
        this.ambient.splice(i, 1);
      }
    }
    if (!C.OUTER_TRACKS || this.ambientBlocked) return;
    for (let s = 0; s < 2; s++) {
      this.ambT[s] -= dt;
      if (this.ambT[s] > 0) continue;
      const side = s === 0 ? -1 : 1;
      // v135 New City: a steady stream of road vehicles on each outer lane. All cars of one lane drive at the same speed, so a fast one can never run into a slow one
      // ahead of it, and the next car comes as soon as the last one has left the spawn point (before: one car per lane at a time, the lane stayed empty most of the time).
      // Only road vehicles: the cycle and the rickshaw are kerb scenery and no longer race along the lane at 12 - 20 m/s.
      if (this.cityMode) {
        const cars = this.cityRoadCars();
        if (cars.length) {
          const mine = this.ambient.filter((m) => m.side === side);
          if (!mine.length) this.sideSpeed[s] = 12 + Math.random() * 8;
          if (mine.some((m) => m.z - m.len / 2 < -C.SPAWN_DIST + 30)) continue; // the last car is still near the spawn point: wait for it to move on
          const car = cars[Math.floor(Math.random() * cars.length)];
          const o = car.obj.clone(true); // the front of every city vehicle points to +z (assets.ts), i.e. at the player: right for traffic that drives towards him
          const cz = -C.SPAWN_DIST - car.d / 2;
          o.position.set(side * C.OUTER_X, 0.03, cz);
          this.scene.add(o);
          this.ambient.push({ obj: o, z: cz, len: car.d, vz: this.sideSpeed[s], side, siren: car.siren });
          this.ambT[s] = 0.9 + Math.random() * 1.8;
          continue;
        }
      }
      // v27: a second parked train may follow on the same side track (never behind a moving one: it would drive through it)
      const onSide = this.ambient.filter((m) => m.side === side);
      if (onSide.some((m) => m.vz > 0 || m.z - m.len / 2 < -C.SPAWN_DIST + 10)) continue;
      const oncoming = onSide.length === 0 && Math.random() < 0.45;
      const style = STYLES[Math.floor(Math.random() * STYLES.length)];
      const len = this.cityMode ? 7.2 :
        style === 'lhb' ? this.lenFor('lhb', oncoming) : style === 'br' ? [22, 44][Math.floor(Math.random() * 2)] : oncoming ? [12, 24][Math.floor(Math.random() * 2)] : [12, 24, 36][Math.floor(Math.random() * 3)];
      const g = this.makeTrainObj(len, style);
      const z = -C.SPAWN_DIST - len / 2;
      this.place(g, side * C.OUTER_X, z);
      this.ambient.push({ obj: g, z, len, vz: oncoming ? 22 + Math.random() * 8 : 0, side });
      this.ambT[s] = 1 + Math.random() * 3; // v26: more side trains
    }
  }

  /** set pieces (a tunnel over the track) need the side tracks empty: no new side trains while true */
  ambientBlocked = false;
  /** side trains on screen */
  ambientCount() {
    return this.ambient.length;
  }

  /**
   * One extra coin for a set piece (tunnel / station ...): only where nothing stands (train, container, ramp, bridge, barrier) in that lane at that z.
   * Returns whether it was placed.
   */
  addBonusCoin(x: number, y: number, z: number): boolean {
    for (const o of this.obstacles) {
      if (Math.abs(o.x - x) > o.hw + 0.4) continue;
      const half = o.len / 2 + 1.2;
      if (z > Math.min(o.z, o.pz) - half && z < Math.max(o.z, o.pz) + half) return false;
    }
    this.addCoin(x, y, z);
    return true;
  }

  private addContainer(x: number, z: number, len: number, ramp = false) {
    const g = new THREE.Group();
    let cg = this.contGeos.get(len);
    if (!cg) {
      cg = [new THREE.BoxGeometry(2.6, 0.4, len), new THREE.BoxGeometry(2.4, 2.6, len - 0.6)];
      this.contGeos.set(len, cg);
    }
    const flat = new THREE.Mesh(cg[0], this.matDark);
    flat.position.y = 0.3;
    g.add(flat);
    const box = new THREE.Mesh(cg[1], this.matContainer);
    box.position.y = 0.5 + 1.3;
    g.add(box);
    g.scale.x = C.LANE_K;
    this.place(g, x, z);
    // the roof of a container can be run on, just like a train roof (a coin line + sometimes a ramp)
    const roof = 3.1;
    this.obstacles.push({ kind: 'container', x, z, pz: z, len, hw: 1.1 * C.LANE_K, y0: 0.1, y1: roof, vz: 0, walk: true, obj: g });
    if (ramp) this.addRamp(x, z + len / 2, roof);
    if (ramp) this.coinLine(x, roof + 0.9, Math.max(3, Math.floor((len - 2) / C.COIN_GAP_UP)), C.COIN_GAP_UP, z + len / 2 - 1.2); // roof coins only where a ramp leads up
  }

  private addLow(x: number, z: number) {
    const g = new THREE.Group();
    const tpl = this.a.powerups['barrier'];
    if (tpl) {
      // the supplied Quaternius traffic barrier, scaled to fill the lane
      const m = tpl.clone(true);
      const size = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3());
      m.scale.multiplyScalar(2.3 / Math.max(size.x, 1e-3));
      const b = new THREE.Box3().setFromObject(m);
      m.position.set(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
      g.add(m);
      g.scale.x = C.LANE_K;
      this.place(g, x, z);
      this.obstacles.push({ kind: 'low', x, z, pz: z, len: 0.8, hw: 1.2 * C.LANE_K, y0: 0, y1: b.max.y - b.min.y - 0.05, vz: 0, obj: g });
      return;
    }
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(this.lowGeos.post, this.matPost);
      p.position.set(s * 1.15, 0.58, 0);
      g.add(p);
      const lamp = new THREE.Mesh(this.lowGeos.lamp, this.matLamp);
      lamp.position.set(s * 1.15, 1.25, 0);
      g.add(lamp);
    }
    const bar = new THREE.Mesh(this.lowGeos.bar, this.matStripe);
    bar.position.y = 0.75;
    g.add(bar);
    g.scale.x = C.LANE_K;
    this.place(g, x, z);
    this.obstacles.push({ kind: 'low', x, z, pz: z, len: 0.6, hw: 1.3 * C.LANE_K, y0: 0, y1: 1.05, vz: 0, obj: g });
  }

  /**
   * v117: jetpack take-off / landing: the runner glides up (take-off) or falls from 19 m (landing) straight through anything that
   * hangs over the track. Beams ("high" obstacles: two posts + a beam at 1.5 m + a top at 3.5 m, nothing to land on) in the
   * zone he passes are removed. Trains, ramps and bridge decks stay: he lands ON those. Only the beam row is thin and sits
   * ahead of him, so nobody sees a train vanish.
   * @param zFar the far end of the zone (negative = ahead of the runner); the zone reaches 6 m behind him
   */
  clearOverhead(zFar: number) {
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const o = this.obstacles[i];
      if (o.kind !== 'high') continue;
      if (o.z + o.len / 2 < zFar || o.z - o.len / 2 > 6) continue;
      this.scene.remove(o.obj); // the geometry is shared (lowGeos): nothing to dispose
      this.obstacles.splice(i, 1);
    }
  }

  private addHigh(x: number, z: number) {
    const g = new THREE.Group();
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(this.lowGeos.hpost, this.matPost);
      p.position.set(s * 1.3, 1.8, 0);
      g.add(p);
    }
    const beam = new THREE.Mesh(this.lowGeos.beam, this.matStripe);
    beam.position.y = 1.5;
    g.add(beam);
    const top = new THREE.Mesh(this.lowGeos.top, this.matPost);
    top.position.y = 3.5;
    g.add(top);
    g.scale.x = C.LANE_K;
    this.place(g, x, z);
    this.obstacles.push({ kind: 'high', x, z, pz: z, len: 0.6, hw: 1.3 * C.LANE_K, y0: 1.15, y1: 3.7, vz: 0, obj: g });
  }

  private place(g: THREE.Object3D, x: number, z: number) {
    g.position.set(x, 0, z);
    this.scene.add(g);
  }

  // --------------------------------------------------------------- coins

  private coinLine(x: number, y: number, count: number, spacing: number, z0: number) {
    for (let i = 0; i < count; i++) this.addCoin(x, y, z0 - i * spacing);
  }

  private coinArc(x: number, zc: number) {
    const n = 9;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      this.addCoin(x, 0.7 + 1.8 * Math.sin(Math.PI * t), zc + 2.6 - t * 5.2);
    }
  }

  private addCoin(x: number, y: number, z: number) {
    this.stars.add(x, y, z);
  }
}
