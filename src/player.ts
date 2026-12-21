import { BIKE_LENGTH, type BikeDef } from './bikes';
import * as THREE from 'three';
import { Dancer, findHips, loadClip } from './dance';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { C } from './config';
import type { Assets } from './assets';

type Anim = 'run' | 'idle' | 'jump' | 'fall' | 'slide' | 'die' | 'stumble' | 'fly' | 'ride' | 'kick' | 'land' | 'board' | 'hit' | 'defeated';

interface CharacterSet {
  glbClips?: Partial<Record<Anim, string>>; // main is a .glb that carries its own animations: game animation -> clip name in the file
  procSlide?: boolean; // no slide clip: slide is made from the fall clip + tilting the body backwards
  id: string; // saved in localStorage + used by the menu selector
  name: string; // shown in the menu
  hidden?: boolean; // fallback only, not selectable in the menu
  keepMaps?: boolean; // FBX carries its own (embedded) textures: do not force a texture on it
  hipScale?: Partial<Record<Anim, number>>; // clip borrowed from another character: scale its hips height to this skeleton
  dir: string;
  main: string; // skinned character file
  mainHasRun: boolean; // true: main file also holds the run clip
  clips: Array<[Anim, string]>; // animation-only files (same Mixamo rig)
  texture?: string; // forced diffuse texture (file inside dir)
  jumpLand?: number; // fraction of the jump clip at which the feet touch down
  dieStart?: number; // seconds to skip in the die clip (skip the walking part)
  flattenJump?: boolean; // remove hips rise from the jump clip (game moves the body)
}

/**
 * A Mixamo character. Run / Jump / Slide / Die / Stumble / Idle come from the shared clips (models/shared), Fly / Kick / Fall / Land / Ride too.
 * Bone names are identical (mixamorig:*), so every clip retargets by name; only the hips height has to be scaled to the character's size:
 *   ks = idle hip height of this character / 0.7317 (the character the Run / Jump / Slide / Die / Stumble / Idle clips were made on)
 *   zs = idle hip height / 0.8006 (Zayn: Fly / Kick were made on his rig)
 *   gs = idle hip height / 0.8952 (the rig the Fall / Land / Ride clips were made on)
 * `ownIdle`: the character has its own idle file (Idle.fbx inside its folder); otherwise the shared idle is used and scaled with `ks`.
 */

/** v46: some hero FBX files (Ember, Marble, Cobalt, Coral, Maple, Lagoon) ship without normals, so they were lit black. Build smooth normals (shared by position). */
function smoothNormals(geo: THREE.BufferGeometry) {
  if (!geo || geo.getAttribute('normal')) return;
  const pos = geo.getAttribute('position');
  if (!pos) return;
  const idx = geo.index;
  const n = idx ? idx.count : pos.count;
  const key = (i: number) => `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  const acc = new Map<string, THREE.Vector3>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const vi = (k: number) => (idx ? idx.getX(k) : k);
  for (let k = 0; k + 2 < n; k += 3) {
    const i0 = vi(k), i1 = vi(k + 1), i2 = vi(k + 2);
    a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
    const f = c.sub(b).cross(a.sub(b)); // area-weighted face normal
    for (const i of [i0, i1, i2]) {
      const kk = key(i);
      const v = acc.get(kk);
      if (v) v.add(f); else acc.set(kk, f.clone());
    }
  }
  const out = new Float32Array(pos.count * 3);
  const t = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    t.copy(acc.get(key(i)) ?? new THREE.Vector3(0, 1, 0)).normalize();
    out[i * 3] = t.x; out[i * 3 + 1] = t.y; out[i * 3 + 2] = t.z;
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(out, 3));
}

function kid(id: string, name: string, ks: number, zs: number, gs: number, file = 'Character.fbx'): CharacterSet {
  const ns = ks * 0.87; // v84: the new Idle / Skateboarding clips were made on a rig whose idle hips are 0.841 high (the old shared clips: 0.7317)
  return {
    id,
    name,
    dir: `models/${id}/`,
    main: file,
    mainHasRun: false,
    keepMaps: true,
    jumpLand: 0.73,
    dieStart: 0,
    flattenJump: true,
    hipScale: { run: ks, jump: ks, stumble: ks, fly: zs, kick: ns, slide: ns, die: ns, defeated: ns, fall: gs, land: gs, ride: gs, hit: ks * 0.938, idle: ns, board: ns },
    clips: [
      ['idle', '../shared/idle2.json'], // v84: the new Idle (Mixamo) for every hero
      ['hit', '../shared/Die.fbx'], // v103: falls where he was hit, no jump back
      ['board', '../shared/Board.fbx'], // v84: Skateboarding clip: played while riding the hoverboard
      ['run', '../shared/Run.fbx'],
      ['jump', '../shared/Jump.fbx'],
      ['slide', '../shared/Slide.fbx'], // v100: real running slide instead of the crouch
      ['die', '../shared/Die.fbx'], // v103
      ['defeated', '../shared/defeated.json'], // game over: gets up and slumps
      ['stumble', '../shared/Stumble.fbx'],
      ['fly', '../shared/Fly.fbx'],
      ['kick', '../shared/kick2.json'], // v84: Flying Bicycle Kick
      ['fall', '../shared/Fall.fbx'],
      ['land', '../shared/Land.fbx'],
      ['ride', '../shared/Ride.fbx'],
    ],
  };
}

// Ember is the default hero (Saffron and Coral were removed in v47); the other characters are selectable and unlocked with coins.
const SETS: CharacterSet[] = [
  //        id          name        ks     zs     gs
  // v147: Sumilee (Mixamo skeleton .glb, hips 0.867 high) is the first and default hero
  kid('sumilee', 'Sumilee', 1.180, 1.079, 0.965, 'Character.glb'),
  kid('liveon', 'Liveon', 0.708, 0.647, 0.579, 'Character.glb'), // v148: hips 0.52 m, meshopt + webp, lightweight
  kid('junior', 'Junior', 0.749, 0.684, 0.612, 'Character.glb'), // v148: hips 0.55 m
  kid('ember', 'Ember', 0.689, 0.630, 0.563),
  kid('marble', 'Marble', 0.645, 0.590, 0.527),
  kid('cobalt', 'Cobalt', 0.689, 0.630, 0.563),
  // v62: Lagoon removed (her face texture is a tiny blurry patch); Cotton is the clean girl hero
  kid('cotton', 'Cotton', 1.441, 1.317, 1.178), // her supplied clip is a one-time "idle to walk", not a loop: she uses the shared idle
];
/** Characters the menu can switch between. */
export const CHARACTERS = SETS.filter((s) => !s.hidden).map((s) => ({ id: s.id, name: s.name }));
const AIR_TIME = (2 * C.JUMP_V) / C.GRAVITY;
/** World height of the bottom of the hoverboard (m): just above the rail heads (0.40), clear of the sleepers (0.18). The old board sat at 0.02, inside the track. */
const BOARD_BOTTOM = 0.9; // v33: it floats 0.3 m above the rails (was 0.42, which looked as if it stood on the track)
/** The bike rides on the track: its wheels touch the sleepers (top 0.18), no hovering and no sinking (it used to sit at 0.02, inside them). */
const BIKE_BOTTOM = 0.19;

/**
 * Loads only the selected Mixamo character and its animation clips. Falls back to a simple capsule if assets are unavailable.
 */
/** v32: the runner stands in the idle pose in the menu (set true for kick / jump / slide poses every few seconds) */
const MENU_POSES = false;

export class Player {
  readonly root = new THREE.Group(); // gameplay position
  private visual = new THREE.Group(); // model + yaw/pose
  private shadow: THREE.Mesh;

  lane = 1;
  prevLane = 1;
  x = 0;
  y = 0;
  vy = 0;
  slideT = 0;
  alive = true;
  private pendingSlide = false;

  private mixer?: THREE.AnimationMixer;
  private dancer?: Dancer;
  private winT = 0; // seconds left of the hero-unlock celebration
  private winRun = 0; // changes whenever the celebration is cancelled (late downloads are ignored)
  private hipRest = new WeakMap<THREE.AnimationMixer, number>(); // hips height before any clip moved it
  dancing = false; // true on the Heroes page
  private actions: Partial<Record<Anim, THREE.AnimationAction>> = {};
  private current?: Anim;
  private animated = false;
  private yawTarget = 0.5;
  /** v138: on the home platform the hero turns EXACTLY with the chakra (null = free idle sway). */
  chakraYaw: number | null = null;
  private t = 0;
  private running = false;
  private jumpLand = 1;
  private dieStart = 0;
  private main?: THREE.Object3D; // the skinned character
  private baseY = 0;
  private footOff: Partial<Record<Anim, number>> = {}; // model-local lift; calibrated so soles sit at C.FLOOR_Y above root.y
  private lean = 0;
  private jetpackBlend = 0;
  /** sneakers power-up: jump velocity multiplier */
  jumpBoost = 1;
  private flyHands: { bone: THREE.Bone; bind: THREE.Quaternion; w: number }[] = [];
  private tmpFly = new THREE.Quaternion();
  private flyHandBlend = 0;
  private tmpV = new THREE.Vector3();
  private jetpackBones: { bone: THREE.Bone; offset: THREE.Quaternion; bind: THREE.Quaternion; absolute: boolean }[] = [];
  /** upper-back bone + its bind pose (in `visual` space): the jetpack follows it, so it stays on the back in every pose (flying included) */
  private jetMount?: { bone: THREE.Object3D; bindQ: THREE.Quaternion; bindPos: THREE.Vector3 };
  private jetOff = new THREE.Vector3();
  private jetBaseQ = new THREE.Quaternion();
  private tmpM = new THREE.Matrix4();
  private tmpP = new THREE.Vector3();
  private tmpS = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private tmpQ2 = new THREE.Quaternion();
  private kickT = 0;
  /** extra height of the runner while he stands on the hoverboard / bike (they are lifted off the sleepers) */
  private rideLift = 0;
  private boardModel?: THREE.Object3D;
  private boardDeck = 0.18;
  /** The hoverboard to ride: its model (1.3 m long, bottom at y 0) and the height of its standing surface (see boards.ts). */
  setBoard(model: THREE.Object3D | undefined, deck: number, skate = false) {
    this.boardModel = model;
    this.boardDeck = deck;
    this.skateWanted = skate;
  }
  private skateWanted = false; // v85: the chosen board is a real skateboard
  private skateRide = false; // v85: ... and it is the one under the runner now (push with one foot + wheel-track)
  private skateT = 0;
  private trailMat?: THREE.MeshBasicMaterial;
  private static trailTex?: THREE.CanvasTexture;
  /** v85: a soft glowing wheel-track on the rails behind the skateboard (two lines + a faint band), additive, no per-frame cost except one opacity. */
  private addSkateTrail(g: THREE.Object3D) {
    if (!Player.trailTex) {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 128;
      const x = c.getContext('2d')!;
      const grad = x.createLinearGradient(0, 0, 0, 128); // top of the canvas = next to the board (bright), bottom = far behind (gone)
      grad.addColorStop(0, 'rgba(120,230,255,1)');
      grad.addColorStop(1, 'rgba(120,230,255,0)');
      x.fillStyle = grad;
      x.globalAlpha = 0.28; x.fillRect(6, 0, 52, 128); // faint band
      x.globalAlpha = 1; x.fillRect(14, 0, 4, 128); x.fillRect(46, 0, 4, 128); // the two wheel lines
      Player.trailTex = new THREE.CanvasTexture(c);
      Player.trailTex.colorSpace = THREE.SRGBColorSpace;
    }
    this.trailMat = new THREE.MeshBasicMaterial({ map: Player.trailTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
    const trail = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 1.9), this.trailMat);
    trail.rotation.x = -Math.PI / 2; // local +y (bright end) points to -z: toward the board
    trail.position.set(0, -0.004, 0.5 + 0.95); // starts under the tail of the board and runs behind it
    trail.renderOrder = 2;
    g.add(trail);
  }
  private bikeModel?: THREE.Object3D;
  private bikeDef?: BikeDef;
  private bikeK = 1; // how much the baked 2.1 m bike was scaled (anchors scale with it)
  private bikeSeated = false; // true while the rider is posed on a motorbike model (not the old pick-up bicycle)
  /** v62: the motorbike to ride (bikes.ts): the rider sits on it upright and holds the handlebar. */
  setBike(model: THREE.Object3D | undefined, def: BikeDef) { this.bikeModel = model; this.bikeDef = def; }
  private landT = 0;
  /** highest point of the current flight (root space): a long drop ends in the Hard Landing clip */
  private peakY = 0;

  constructor(private assets: Assets) {
    this.root.add(this.visual);
    // v31: soft-edged shadow (radial gradient texture) instead of a hard-edged grey disc; costs nothing (no real-time shadows)
    const sc = document.createElement('canvas');
    sc.width = sc.height = 64;
    const sx = sc.getContext('2d');
    if (sx) {
      const gr = sx.createRadialGradient(32, 32, 2, 32, 32, 31);
      gr.addColorStop(0, 'rgba(0,0,0,0.75)');
      gr.addColorStop(0.55, 'rgba(0,0,0,0.38)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      sx.fillStyle = gr;
      sx.fillRect(0, 0, 64, 64);
    }
    const shTex = new THREE.CanvasTexture(sc);
    shTex.colorSpace = THREE.SRGBColorSpace;
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.5),
      new THREE.MeshBasicMaterial({ map: shTex, transparent: true, opacity: 0.8, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = C.FLOOR_Y + 0.02; // sits on the sleepers
    this.visual.rotation.y = this.yawTarget;
  }

  get hitHeight() {
    return this.slideT > 0 ? C.SLIDE_H : C.PLAYER_H;
  }

  charId = SETS[0].id;
  /** true from the moment the runner stands on a roof / ramp until he touches the ground again (also while flying between two roofs) */
  private roofCtx = false;
  /**
   * Support height of the previous frame, used by Spawner.surfaceAt to decide whether a roof may catch the runner.
   * A roof only catches someone who came from a roof / ramp, from the jetpack or from a super-sneakers jump,
   * so he can cross the gap between two trains and land on the next roof (the old code lost the roof while in the gap).
   */
  previousSupport() {
    if (this.floorY > 0) return this.floorY;
    return this.roofCtx || this.hover > 0 || this.jumpBoost > 1 || this.skyLand ? 1 : 0;
  }
  /** Root-space support height: world surface height minus C.FLOOR_Y (the model's calibrated sole offset). */
  floorY = 0;
  private procSlide = false;
  /** jetpack: height to fly at (0 = not flying) */
  hover = 0;
  /** v143: true from the end of the jetpack until the runner is down: a roof below catches him (he used to fall INTO the train) */
  skyLand = false;
  private rideObj?: THREE.Object3D;
  setRideVisible(v: boolean) {
    if (this.rideObj) this.rideObj.visible = v;
  }

  /** Show a power-up on the runner: hoverboard / bike under the feet, jetpack on the back. null removes it. */
  setRide(type: 'hoverboard' | 'bike' | 'jetpack' | null) {
    if (this.rideObj) {
      this.rideObj.removeFromParent();
      this.rideObj = undefined;
    }
    this.rideMode = !!type;
    this.rideKind = type;
    this.skateRide = false;
    this.trailMat = undefined;
    if (this.rideLift !== 0) {
      this.rideLift = 0;
      if (this.current) this.applyFeet(this.current);
    }
    if (this.alive && this.running && this.y <= this.floorY + 0.001 && (this.current === 'run' || this.current === 'idle' || this.current === 'ride' || this.current === 'board')) this.play('run');
    if (!type) return;
    const ownBoard = type === 'hoverboard' ? this.boardModel : undefined; // the bought / chosen board, else the pick-up model
    const ownBike = type === 'bike' ? this.bikeModel : undefined;
    this.bikeSeated = !!ownBike && !!this.bikeDef;
    const jets = this.assets.jets;
    const jet = type === 'jetpack' && jets?.length ? jets[this.jetPick++ % jets.length] : undefined;
    const src = ownBoard ?? ownBike ?? jet ?? this.assets.powerups?.[type];
    if (!src) return;
    const m = src.clone(true);
    const size = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3());
    const dim = type === 'hoverboard' || type === 'bike' ? size.z : size.y; // the boards are long along Z, like the bike
    this.skateRide = type === 'hoverboard' && !!ownBoard && this.skateWanted;
    const target = type === 'hoverboard' ? (this.skateRide ? 0.95 : 1.3) : type === 'bike' ? (ownBike ? BIKE_LENGTH : 2.1) : jet ? 0.85 : 1.05; // metres
    const factor = target / Math.max(dim, 1e-3);
    m.scale.multiplyScalar(factor);
    this.bikeK = factor; // the baked bike is 2.1 m long: anchors are multiplied by this
    const b = new THREE.Box3().setFromObject(m);
    m.position.set(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
    const g = new THREE.Group();
    g.add(m);
    if (type === 'jetpack') {
      g.position.set(0, 1.0, -0.32); // the model faces +z, so its back is -z
      g.rotation.y = Math.PI / 2; // tanks side by side across the back, harness towards the body
      if (jet) { g.rotation.y = 0; g.position.set(0, 0.7, -0.13 - ((jet.userData.front as number) * factor + m.position.z)); } // wearer side against the back
      this.visual.add(g);
      this.jetBaseQ.copy(g.quaternion);
      if (this.jetMount) this.jetOff.copy(g.position).sub(this.jetMount.bindPos); // offset from the back bone, kept in every pose
    } else {
      if (type === 'bike' && !ownBike) g.rotation.y = Math.PI; // the old pick-up bicycle faces +z; the baked motorbikes already face -z, like the runner
      const thick = ownBoard ? this.boardDeck * factor : 0; // a thick board (jet engine under the deck) hangs lower, so the rider is not too high
      const bottom = type === 'hoverboard' ? BOARD_BOTTOM - Math.max(0, thick - 0.2) : BIKE_BOTTOM;
      g.position.y = bottom;
      // the runner's soles were calibrated to C.FLOOR_Y: lift him to the top of what he stands on (the board's deck; the bike keeps its old seat height)
      if (type === 'hoverboard') {
        const deck = ownBoard ? this.boardDeck * factor : b.max.y - b.min.y;
        this.rideLift = bottom + deck - C.FLOOR_Y;
      } else this.rideLift = bottom - 0.02; // the bike moved up by this much (it stood at 0.02): so does the rider
      if (this.current) this.applyFeet(this.current);
      this.root.add(g);
    }
    this.flames = [];
    const nozzles = (src.userData?.nozzles as number[][] | undefined)?.map((n) => new THREE.Vector3(n[0], n[1], n[2]).multiplyScalar(factor).add(m.position));
    if (type === 'jetpack' || nozzles) {
      // v32: fire from both tanks: soft orange cone + bright core, additive, flickering (see flickerFlames)
      const bb = new THREE.Box3().setFromObject(m);
      const sx = bb.max.x - bb.min.x;
      const sz = bb.max.z - bb.min.z;
      const alongX = sx >= sz;
      for (const [i, s] of [-1, 1].entries()) {
        if (nozzles && i >= nozzles.length) break;
        const f = new THREE.Group();
        const outer = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.62, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
        const core = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.4, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff2a0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
        outer.rotation.x = Math.PI; outer.position.y = -0.31;
        core.rotation.x = Math.PI; core.position.y = -0.2;
        f.add(outer, core);
        const off = s * 0.25 * (alongX ? sx : sz);
        f.position.set(alongX ? off : 0, 0.04, alongX ? 0 : off);
        if (nozzles) f.position.copy(nozzles[i]);
        if (type === 'hoverboard') f.rotation.x = -Math.PI / 2; // the jet engine blows backwards
        g.add(f);
        this.flames.push(f);
      }
    }
    this.rideObj = g;
    if (this.skateRide) this.addSkateTrail(g);
  }
  private flames: THREE.Group[] = [];
  private jetPick = 0;
  private flickerFlames() {
    for (let i = 0; i < this.flames.length; i++) {
      const k = 0.85 + Math.sin(this.t * 55 + i * 2.1) * 0.18 + Math.random() * 0.22;
      this.flames[i].scale.set(0.9 + Math.random() * 0.2, k * (this.hover > 0 ? 1.25 : 0.8), 0.9 + Math.random() * 0.2);
    }
  }
  private tilt = 0;
  /** how far towards the camera the runner is pushed when a train hits him (0 normally) */
  z = 0;
  /** Dispose a character model and its private GPU resources before loading the next one. */
  private disposeModel(root?: THREE.Object3D) {
    if (!root) return;
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry?.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        const m = material as THREE.Material & { map?: THREE.Texture; alphaMap?: THREE.Texture; normalMap?: THREE.Texture; specularMap?: THREE.Texture };
        m.map?.dispose();
        m.alphaMap?.dispose();
        m.normalMap?.dispose();
        m.specularMap?.dispose();
        m.dispose();
      }
    });
  }

  /** Switch characters without retaining the previous character in GPU memory. */
  async select(id: string) {
    const requested = SETS.find((set) => set.id === id && !set.hidden);
    if (!requested) return;
    if (id === this.charId && this.main) return;

    this.mixer?.stopAllAction();
    this.restorePedalPose();
    const old = this.main;
    this.visual.clear();
    this.disposeModel(old);
    this.main = undefined;
    this.mixer = undefined;
    this.actions = {};
    this.footOff = {};
    this.jetpackBones = [];
    this.jetMount = undefined;
    this.jetpackBlend = 0;
    this.animated = false;
    this.current = undefined;
    this.procSlide = false;
    const previous = this.charId;
    try {
      await this.load(id);
    } catch (err) {
      // the new hero could not be loaded: bring the old one back so the stage is never empty
      console.warn('[Player] switch failed, restoring', previous, err);
      await this.load(previous);
      throw err;
    }
  }

  async load(wanted?: string) {
    const fbx = new FBXLoader();
    // Load only the requested hero; never silently substitute a different character.
    const order = [SETS.find((set) => set.id === wanted) ?? SETS[0]];

    for (const set of order) {
      let main: THREE.Group;
      let glbAnims: THREE.AnimationClip[] = [];
      try {
        if (set.glbClips || set.main.endsWith('.glb')) {
          const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${set.dir}${set.main}`);
          main = g.scene as THREE.Group;
          glbAnims = g.animations;
        } else main = await fbx.loadAsync(`${set.dir}${set.main}`);
        if (set.id === 'zayn') {
          let hasSkinnedMesh = false;
          let hasDiffuseMap = false;
          main.traverse((node) => {
            const mesh = node as THREE.Mesh;
            if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) hasSkinnedMesh = true;
            if (mesh.isMesh) {
              const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              if (materials.some((material) => !!(material as THREE.MeshStandardMaterial).map)) hasDiffuseMap = true;
            }
          });
          if (!hasSkinnedMesh) throw new Error('Zayn Character.fbx has no skinned mesh');
          if (!hasDiffuseMap) throw new Error('Zayn Character.fbx has no diffuse texture map');
        }
        console.info(`[Player] Loaded character: ${set.dir}${set.main}`);
      } catch (err) {
        console.error(`[Player] Required character ${set.name} failed to load`, err);
        throw new Error(`Required character ${set.name} could not be loaded: ${String(err)}`);
      }

      try {
        let tex: THREE.Texture | undefined;
        if (set.texture) {
          try {
            tex = await new THREE.TextureLoader().loadAsync(`${set.dir}${set.texture}`);
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = 16;
          } catch (texErr) {
            console.warn('[Player] Character texture failed to load', texErr);
          }
        }

        this.setupFbx(main, tex, !!set.keepMaps);
        this.main = main;
        this.captureJetpackPose(main);
        this.captureJetMount(main);
        this.charId = set.id;
        this.baseY = main.position.y;
        this.mixer = new THREE.AnimationMixer(main);
        const restHips = findHips(main);
        if (restHips) this.hipRest.set(this.mixer, restHips.position.y);
        this.jumpLand = set.jumpLand ?? 1;
        this.dieStart = set.dieStart ?? 0;

        const register = (name: Anim, clip: THREE.AnimationClip) => {
          clip.name = name;
          // Mixamo clips can carry forward root motion; keep the body in place.
          this.pruneTracks(clip, main);
          if (clip.tracks.length === 0) throw new Error(`${name} animation has no tracks matching the selected character rig`);
          const hs = set.hipScale?.[name];
          if (hs) this.scaleHips(clip, hs);
          this.lockRoot(clip, name !== 'idle', name === 'jump' && !!set.flattenJump);
          this.actions[name] = this.mixer!.clipAction(clip);
        };

        // Older sets: the main file also contains the run clip.
        if (set.mainHasRun) {
          const runClip = this.pickClip(main.animations);
          if (runClip) register('run', runClip);
        }

        // A .glb character carries all its clips inside the file
        this.procSlide = false;
        if (set.glbClips) {
          for (const [name, clipName] of Object.entries(set.glbClips)) {
            const c = glbAnims.find((x) => x.name === clipName);
            if (c) register(name as Anim, c.clone());
            else console.warn('[Player] clip missing in glb:', clipName);
          }
          const fall = this.actions.fall?.getClip();
          if (set.procSlide && fall && !this.actions.slide) {
            register('slide', fall.clone());
            this.procSlide = true;
          }
        }

        // Every other clip comes from its own file and must share the same Mixamo rig.
        const loaded = await Promise.allSettled(
          set.clips.map(async ([name, file]) => {
            if (file.endsWith('.json')) {
              // v84: an animation-only clip saved as JSON (small file, no skin inside)
              const json = await (await fetch(`${set.dir}${file}`)).json();
              const jc = THREE.AnimationClip.parse(json);
              if (!jc || jc.tracks.length === 0 || !this.mixer) throw new Error(`No animation clip found in ${file}`);
              register(name, jc);
              return name;
            }
            const animationModel = await fbx.loadAsync(`${set.dir}${file}`);
            const clip = this.pickClip(animationModel.animations);
            if (!clip || !this.mixer) {
              this.disposeModel(animationModel);
              throw new Error(`No animation clip found in ${file}`);
            }
            register(name, clip);
            this.disposeModel(animationModel);
            return name;
          }),
        );

        loaded.forEach((result, index) => {
          if (result.status === 'rejected') {
            console.warn(`[Player] Animation failed: ${set.clips[index][1]}`, result.reason);
          }
        });

        if (!this.actions.run) throw new Error('run animation missing');
        if (set.id === 'zayn') {
          const required: Anim[] = ['idle', 'run', 'jump', 'slide', 'die', 'stumble'];
          const missing = required.filter((name) => !this.actions[name]);
          if (missing.length) throw new Error(`Zayn animation files missing or incompatible: ${missing.join(', ')}`);
        }

        this.animated = !!this.actions.run;
        // bind every clip once now, otherwise the first jump/slide hitches while three.js sets it up
        for (const a of Object.values(this.actions)) {
          a!.play();
          a!.setEffectiveWeight(1);
        }
        this.mixer.update(0);
        this.mixer.stopAllAction();
        this.calibrateFeet();
        console.info('[Player] Animations ready:', Object.keys(this.actions).join(', '));
        this.setMenu();
        this.mixer?.update(0); // apply the first animation frame before the model becomes visible
        main.visible = true;
        return;
      } catch (err) {
        console.error(`[Player] Setup of required character ${set.dir} failed`, err);
        this.visual.clear();
        this.disposeModel(main!);
        this.main = undefined;
        this.footOff = {};
        this.jetpackBones = [];
        this.jetMount = undefined;
        this.jetpackBlend = 0;
        this.mixer = undefined;
        this.actions = {};
        this.animated = false;
      }
    }

    throw new Error(`Required character ${wanted ?? SETS[0].id} is unavailable`);
  }

  /** Cache bind-pose quaternions and construct a forward-flight pose without accumulating rotations. */
  private captureJetpackPose(root: THREE.Object3D) {
    this.jetpackBones = [];
    const add = (name: string, axis: THREE.Vector3, angle: number, absolute = false) => {
      const short = name.replace(/^mixamorig:?/, '');
      const candidates = [name, `mixamorig:${short}`, `mixamorig${short}`];
      let bone: THREE.Bone | undefined;
      for (const candidate of candidates) {
        const found = root.getObjectByName(candidate) as THREE.Bone | undefined;
        if (found?.isBone) { bone = found; break; }
      }
      if (!bone) return;
      const offset = new THREE.Quaternion().setFromAxisAngle(axis, angle);
      const existing = this.jetpackBones.find((item) => item.bone === bone);
      if (existing) existing.offset.multiply(offset);
      else this.jetpackBones.push({ bone, offset, bind: bone.quaternion.clone(), absolute });
    };
    // v144: the Fly clip twists arms and hands: while flying they are replaced by a clean pose (arms down at the sides, straight forearms and wrists, relaxed fingers)
    this.flyHands = [];
    const armDown = new THREE.Vector3(0, 0, 1);
    root.traverse((o) => {
      const bone = o as THREE.Bone;
      if (!bone.isBone) return;
      const m = bone.name.replace(/^mixamorig:?/, '').match(/^(Left|Right)(Arm|ForeArm|Hand)(Thumb|Index|Middle|Ring|Pinky)?\d?$/);
      if (!m) return;
      const bind = bone.quaternion.clone();
      const target = bind.clone();
      if (m[2] === 'Arm' && !m[3]) {
        // v147: pick the turning direction that really lowers the arm (it depends on how a rig's arm bones are oriented), so the arms always end at the hero's sides
        const elbow = bone.children.find((c) => (c as THREE.Bone).isBone && /ForeArm$/.test(c.name));
        const lowest = (sign: number) => {
          const q = bind.clone().multiply(new THREE.Quaternion().setFromAxisAngle(armDown, sign * 1.15));
          const keep = bone.quaternion.clone();
          bone.quaternion.copy(q); bone.updateMatrixWorld(true);
          const y = elbow ? elbow.getWorldPosition(this.tmpV).y : 0;
          bone.quaternion.copy(keep); bone.updateMatrixWorld(true);
          return y;
        };
        const sign = lowest(1) < lowest(-1) ? 1 : -1;
        target.multiply(new THREE.Quaternion().setFromAxisAngle(armDown, sign * 1.15));
      }
      this.flyHands.push({ bone, bind: target, w: 1 });
    });
    const X = new THREE.Vector3(1, 0, 0);
    const Y = new THREE.Vector3(0, 1, 0);
    const Z = new THREE.Vector3(0, 0, 1);
    // Cached bind-pose offsets: chest pitched forward, shoulders swept forward,
    // elbows slightly bent, and thighs/shins trailing behind the flight direction.
    add('mixamorigSpine', X, 0.48);
    add('mixamorigSpine1', X, 0.34);
    add('mixamorigSpine2', X, 0.22);
    add('mixamorigNeck', X, -0.12);
    add('mixamorigLeftArm', Z, -0.82, true);
    add('mixamorigRightArm', Z, 0.82, true);
    add('mixamorigLeftArm', Y, 0.38, true);
    add('mixamorigRightArm', Y, -0.38, true);
    add('mixamorigLeftForeArm', X, -0.58, true);
    add('mixamorigRightForeArm', X, -0.58, true);
    // v32: legs together and straight, trailing behind (absolute: the open legs of the run clip are replaced, not added to)
    add('mixamorigLeftUpLeg', X, 0.5, true);
    add('mixamorigRightUpLeg', X, 0.5, true);
    add('mixamorigLeftLeg', X, -0.1, true);
    add('mixamorigRightLeg', X, -0.1, true);
  }

  /** Remember where the upper-back bone is in the bind pose (in `visual` space). */
  private captureJetMount(root: THREE.Object3D) {
    this.jetMount = undefined;
    const bone = root.getObjectByName('mixamorigSpine2') ?? root.getObjectByName('mixamorig:Spine2') ?? root.getObjectByName('mixamorigSpine1');
    if (!bone) return;
    this.visual.updateMatrixWorld(true);
    this.tmpM.copy(this.visual.matrixWorld).invert().multiply(bone.matrixWorld);
    const bindPos = new THREE.Vector3();
    const bindQ = new THREE.Quaternion();
    this.tmpM.decompose(bindPos, bindQ, this.tmpS);
    this.jetMount = { bone, bindQ, bindPos };
  }

  /** Keep the jetpack on the runner's back: it moves and turns with the upper-back bone (running, jumping, flying). */
  private followJetpack() {
    const m = this.jetMount;
    const g = this.rideObj;
    if (!m || !g || this.rideKind !== 'jetpack') return;
    m.bone.updateWorldMatrix(true, false);
    this.tmpM.copy(this.visual.matrixWorld).invert().multiply(m.bone.matrixWorld);
    this.tmpM.decompose(this.tmpP, this.tmpQ, this.tmpS);
    // rotation of the bone relative to its bind pose, applied to the bind offset
    this.tmpQ.multiply(this.tmpQ2.copy(m.bindQ).invert());
    g.position.copy(this.jetOff).applyQuaternion(this.tmpQ).add(this.tmpP);
    g.quaternion.copy(this.tmpQ).multiply(this.jetBaseQ);
  }

  private legBlend = 0;
  /** v107: in flight the legs trail together behind the runner (the Fly clip spreads them wide). Works for every hero and rig. */
  private closeFlyingLegs(dt: number) {
    this.legBlend += ((this.hover > 0 && this.alive ? 1 : 0) - this.legBlend) * (1 - Math.exp(-dt * 5.5));
    const root = this.main;
    if (!root || this.legBlend < 0.001) return;
    const want = new THREE.Vector3(), cur = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
    const delta = new THREE.Quaternion(), world = new THREE.Quaternion(), parent = new THREE.Quaternion();
    // thighs first, then shins: [bone, child, direction in world space: down and back towards the camera]
    const chains: [string, string, number, number][] = [['UpLeg', 'Leg', -0.72, 0.69], ['Leg', 'Foot', -0.55, 0.84]];
    for (const [from, to, y, z] of chains) {
      for (const side of ['Left', 'Right']) {
        const find = (n: string) => root.getObjectByName(`mixamorig${side}${n}`) ?? root.getObjectByName(`mixamorig:${side}${n}`) ?? root.getObjectByName(side + n);
        const bone = find(from), child = find(to);
        if (!bone?.parent || !child) continue;
        this.root.updateWorldMatrix(true, true);
        cur.copy(child.getWorldPosition(b)).sub(bone.getWorldPosition(a)).normalize();
        want.set(0, y, z).normalize();
        delta.setFromUnitVectors(cur, want);
        bone.getWorldQuaternion(world).premultiply(delta);
        bone.parent.getWorldQuaternion(parent).invert();
        bone.quaternion.slerp(parent.multiply(world), this.legBlend);
      }
    }
  }

  private applyJetpackPose(dt: number) {
    this.flyHandBlend += (((this.hover > 0 && this.alive) ? 1 : 0) - this.flyHandBlend) * (1 - Math.exp(-dt * 8));
    if (this.flyHandBlend > 0.001) for (const h of this.flyHands) h.bone.quaternion.slerp(h.bind, h.w * this.flyHandBlend);
    const target = this.hover > 0 && this.alive && !this.actions.fly ? 1 : 0; // no procedural pose when a real clip plays
    this.jetpackBlend += (target - this.jetpackBlend) * (1 - Math.exp(-dt * 5.5));
    if (this.jetpackBlend < 0.001) {
      this.jetpackBlend = 0;
      return;
    }
    for (const item of this.jetpackBones) {
      // Mixer writes the current animation pose first. Apply a blended local offset
      // to that pose, never to last frame's result, so it cannot accumulate drift
      // and blends back into the live Run/Idle clip smoothly on landing.
      if (item.absolute) {
        item.bone.quaternion.slerp(this.tmpQ2.copy(item.bind).multiply(item.offset), this.jetpackBlend);
        continue;
      }
      const offset = new THREE.Quaternion().identity().slerp(item.offset, this.jetpackBlend);
      item.bone.quaternion.multiply(offset);
    }
  }

  /**
   * The feet sank into the track because the character was only aligned in its T-pose.
   * Here every clip is sampled and the model is lifted so that its lowest point (the sole of the foot)
   * stands exactly on the sleepers (C.FLOOR_Y) in that animation.
   */
  private calibrateFeet() {
    const main = this.main;
    const mixer = this.mixer;
    if (!main || !mixer) return;
    try {
      const box = new THREE.Box3();
      this.root.position.set(0, 0, 0);
      for (const name of Object.keys(this.actions) as Anim[]) {
        const a = this.actions[name]!;
        const dur = a.getClip().duration;
        let min = Infinity;
        mixer.stopAllAction();
        a.reset();
        a.enabled = true;
        a.setEffectiveWeight(1);
        a.setLoop(THREE.LoopRepeat, Infinity);
        a.timeScale = 1;
        a.play();
        // Sample more than the bind pose so an animated foot swing cannot dip below the support plane.
        const N = 12;
        for (let i = 0; i < N; i++) {
          a.time = (i / N) * dur;
          mixer.update(0);
          this.root.updateMatrixWorld(true);
          box.makeEmpty().expandByObject(main, true);
          min = Math.min(min, box.min.y);
        }
        if (Number.isFinite(min)) this.footOff[name] = C.FLOOR_Y - min + main.position.y - this.baseY;
        a.stop();
      }
      mixer.stopAllAction();
      console.info('[Player] Foot offsets:', JSON.stringify(this.footOff));
    } catch (err) {
      console.warn('[Player] Foot calibration failed, using default floor lift', err);
      this.footOff = {};
    }
  }

  private applyFeet(name: Anim) {
    if (!this.main) return;
    this.main.position.y = this.baseY + (this.footOff[name] ?? C.FLOOR_Y) + this.rideLift;
  }

  /** Mixamo exports contain a dummy "Take 001" stack: use the clip that really has motion. */
  private pickClip(clips: THREE.AnimationClip[]): THREE.AnimationClip | undefined {
    let best: THREE.AnimationClip | undefined;
    for (const c of clips) {
      if (!best || c.tracks.length > best.tracks.length) best = c;
    }
    return best && best.tracks.length > 0 ? best : undefined;
  }

  /**
   * Keep the Hips in place: remove forward/sideways drift (root motion) from a clip.
   * flattenY also removes the hips rise (used for jump, the game moves the body itself).
   */
  private lockRoot(clip: THREE.AnimationClip, lockXZ = true, flattenY = false) {
    for (const tr of clip.tracks) {
      if (!tr.name.endsWith('.position') || !/Hips/i.test(tr.name)) continue;
      const v = tr.values;
      const x0 = v[0];
      const y0 = v[1];
      const z0 = v[2];
      for (let i = 0; i < v.length; i += 3) {
        if (lockXZ) {
          v[i] = x0;
          v[i + 2] = z0;
        }
        if (flattenY) v[i + 1] = y0;
      }
    }
  }

  /** A clip taken from another character may name bones this skeleton does not have: drop those tracks. */
  private pruneTracks(clip: THREE.AnimationClip, root: THREE.Object3D) {
    clip.tracks = clip.tracks.filter((tr) => {
      const node = tr.name.slice(0, tr.name.lastIndexOf('.'));
      return !!root.getObjectByName(node);
    });
  }

  /** Scale the hips translation of a borrowed clip to the height of this skeleton. */
  private scaleHips(clip: THREE.AnimationClip, k: number) {
    for (const tr of clip.tracks) {
      if (!tr.name.endsWith('.position') || !/Hips/i.test(tr.name)) continue;
      for (let i = 0; i < tr.values.length; i++) tr.values[i] *= k;
    }
  }

  private setupFbx(obj: THREE.Group, forceMap?: THREE.Texture, keepMaps = false) {
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const h = Math.max(0.001, box.max.y - box.min.y);
    const scale = C.VISUAL_H / h;
    obj.scale.multiplyScalar(scale);
    obj.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(obj);
    obj.position.y -= box2.min.y;

    obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false;
      smoothNormals(mesh.geometry);
      const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const converted = source.map((material) => {
        const phong = material as THREE.MeshPhongMaterial;
        const map = phong.map ?? (keepMaps ? null : forceMap ?? this.assets.boy);
        const lambert = new THREE.MeshLambertMaterial({
          map,
          alphaMap: phong.alphaMap ?? null,
          color: map ? 0xffffff : phong.color?.clone() ?? 0xffffff,
          transparent: phong.transparent || !!phong.alphaMap,
          opacity: phong.opacity,
          alphaTest: phong.alphaMap ? Math.max(phong.alphaTest, 0.05) : phong.alphaTest,
          vertexColors: phong.vertexColors,
          depthWrite: phong.depthWrite,
          side: phong.side,
          polygonOffset: phong.polygonOffset,
          polygonOffsetFactor: phong.polygonOffsetFactor,
        });
        material.dispose();
        return lambert;
      });
      mesh.material = Array.isArray(mesh.material) ? converted : converted[0];
    });

    obj.visible = false; // stays hidden until its idle animation runs: no T-pose flash while the clips load
    this.visual.add(obj);
  }

  private async loadFallback() {
    // The project intentionally ships no extra fallback character model.
    // Keep a tiny procedural figure so a missing FBX never triggers a dead asset request.
    const mat = new THREE.MeshLambertMaterial({ color: 0xf3f1e4 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.7, 4, 10), mat);
    body.position.y = 1.0;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), new THREE.MeshLambertMaterial({ color: 0xb98462 }));
    head.position.y = 1.55;
    this.visual.add(body, head);
  }

  // ----------------------------------------------------------- controls

  moveLeft() {
    return this.shift(-1);
  }
  moveRight() {
    return this.shift(1);
  }
  private shift(d: number) {
    if (!this.alive || !this.running) return false;
    const n = Math.max(0, Math.min(2, this.lane + d));
    if (n === this.lane) return false;
    this.prevLane = this.lane;
    this.lane = n;
    return true;
  }

  /** how far the body still is from the centre of its lane (>0 while changing lanes) */
  laneOffset() {
    return Math.abs(this.x - C.LANES[this.lane]);
  }
  /** stumble: go back to the lane we came from */
  bounce() {
    this.lane = this.prevLane;
    if (this.actions.stumble && this.alive && this.y <= this.floorY + 0.001) {
      this.play('stumble', true, 0.7);
      this.stumbleAnimT = 0.7;
    }
  }
  private stumbleAnimT = 0;
  private menuPoseWait = 3; // menu: seconds until the next show-off pose (kick / jump / slide), then back to the idle loop
  private menuPoseLeft = 0;
  private lastMenuPose = '';

  /** One-shot Flying Bicycle Kick (played by the game when a hoverboard / bike breaks). Only on the ground, never during the jetpack. */
  kick() {
    if (!this.alive || !this.running || this.hover > 0 || !this.actions.kick) return;
    if (this.y > this.floorY + 0.001) return;
    this.slideT = 0;
    this.pendingSlide = false;
    this.play('kick', true, 0.67);
    this.kickT = 0.67;
  }

  /** There is no dedicated fall clip: use the second half of the jump clip while dropping (after the jetpack / a kick in mid-air). */
  private playFall() {
    if (this.actions.fall) return this.play('fall');
    const j = this.actions.jump;
    if (!j) return this.play('run');
    this.play('jump', true, 1.1);
    j.time = j.getClip().duration * 0.4;
  }

  canJump() {
    return this.alive && this.running && this.y <= this.floorY + 0.001;
  }
  canSlide() {
    return this.alive && this.running && this.y <= this.floorY + 0.001 && this.slideT <= 0;
  }

  jump() {
    if (!this.alive || !this.running || this.y > this.floorY + 0.001) return false;
    this.vy = C.JUMP_V * this.jumpBoost;
    this.slideT = 0;
    this.pendingSlide = false;
    this.play('jump', true, (AIR_TIME * this.jumpBoost) / this.jumpLand);
    return true;
  }

  slide() {
    if (!this.alive || !this.running) return false;
    if (this.y > this.floorY + 0.001) {
      this.vy = -22; // fast fall, slide on landing
      this.pendingSlide = true;
      return true;
    }
    this.startSlide();
    return true;
  }

  private startSlide() {
    this.slideT = C.SLIDE_T;
    this.pendingSlide = false;
    this.play('slide', true, C.SLIDE_T);
  }

  /** Play a clear post-fall sad reaction when the Game Over panel appears. */
  showGameOverPose() {
    // The crash/fall clip has already played during the 1.7 s Game Over delay.
    // Follow it with the shared get-up-and-slump reaction; fall back to the held crash pose if unavailable.
    if (this.actions.defeated) this.play('defeated', true, 3.2); // v144: faster, so the slump is seen right away
    else if (this.current !== 'die' && this.current !== 'hit') this.play('die', true);
  }

  /** @param hard head-on hit against a train / container: thrown backwards (Hit clip; falls back to Die) */
  die(hard = false) {
    this.alive = false;
    this.slideT = 0;
    this.play(hard && this.actions.hit ? 'hit' : 'die', true);
  }

  /** "Save me": stand up again where he fell, facing forward, and carry on running. */
  revive() {
    this.alive = true;
    this.running = true;
    this.z = 0; // a train had pushed him towards the camera
    this.vy = 0;
    this.hover = 0;
    this.slideT = 0;
    this.pendingSlide = false;
    this.stumbleAnimT = 0;
    this.kickT = 0;
    this.landT = 0;
    this.tilt = 0;
    this.lean = 0;
    this.prevLane = this.lane;
    this.yawTarget = Math.PI;
    this.current = undefined;
    this.restorePedalPose();
    this.mixer?.stopAllAction();
    this.resetPose();
    this.play('run');
  }

  /** Hero unlocked: the Mixamo Victory clip, then the Victory Idle, then back to normal. */
  celebrate() {
    const mixer = this.mixer, visual = this.visual;
    const rest = mixer ? this.hipRest.get(mixer) : undefined;
    if (!mixer || !visual || rest === undefined || this.running) return;
    const run = ++this.winRun;
    Promise.all([loadClip('win0', visual, rest), loadClip('winidle', visual, rest)])
      .then(([win, idle]) => {
        if (run !== this.winRun || mixer !== this.mixer || this.running) return;
        this.dancer?.stop();
        this.dancer = undefined;
        mixer.stopAllAction();
        const a = mixer.clipAction(win).reset();
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
        a.play();
        this.current = undefined;
        this.winT = Math.min(6, win.duration) + 3;
        window.setTimeout(() => {
          if (run === this.winRun && mixer === this.mixer && !this.running) mixer.clipAction(idle).reset().play().crossFadeFrom(a, 0.4, false);
        }, Math.min(6, win.duration) * 1000);
      })
      .catch((e) => console.warn('[Victory]', e));
  }

  private stopCelebrate() {
    this.winRun++;
    this.winT = 0;
  }

  private endDance() {
    this.dancer?.stop();
    this.dancer = undefined;
    this.current = undefined;
    if (this.actions.idle) this.play('idle');
  }

  setMenu() {
    this.stopCelebrate();
    this.dancer?.stop();
    this.dancer = undefined;
    this.running = false;
    this.alive = true;
    this.lane = 1;
    this.prevLane = 1;
    this.x = 0;
    this.y = 0;
    this.floorY = 0;
    this.z = 0;
    this.hover = 0;
    this.roofCtx = false;
    this.kickT = 0;
    this.landT = 0;
    this.peakY = 0;
    this.rideLift = 0;
    this.setRide(null);
    this.vy = 0;
    this.slideT = 0;
    this.yawTarget = 0.5;
    this.current = undefined;
    this.menuPoseWait = 2.5;
    this.menuPoseLeft = 0;
    this.mixer?.stopAllAction();
    this.resetPose();
    if (this.actions.idle) this.play('idle');
    else if (this.actions.run) this.play('run');
  }

  startRun() {
    this.stopCelebrate();
    this.dancer?.stop();
    this.dancer = undefined;
    this.running = true;
    this.alive = true;
    this.roofCtx = false;
    this.kickT = 0;
    this.landT = 0;
    this.peakY = 0;
    this.rideLift = 0;
    this.yawTarget = Math.PI; // model faces +Z, game runs towards -Z
    this.current = undefined;
    this.mixer?.stopAllAction();
    this.resetPose();
    this.play('run');
  }

  private rideMode = false; // riding / flying: stand still instead of running
  private rideKind: 'hoverboard' | 'bike' | 'jetpack' | null = null;
  private pedalT = 0;
  private pedalRestore = new Map<THREE.Object3D, THREE.Quaternion>();
  private restorePedalPose() {
    for (const [bone, quaternion] of this.pedalRestore) bone.quaternion.copy(quaternion);
    this.pedalRestore.clear();
  }
  private rotWorld(bone: THREE.Object3D | undefined, axisW: THREE.Vector3, ang: number) {
    if (!bone || !bone.parent) return;
    if (!this.pedalRestore.has(bone)) this.pedalRestore.set(bone, bone.quaternion.clone());
    const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    const d = new THREE.Quaternion().setFromAxisAngle(axisW, ang);
    bone.quaternion.premultiply(pq.clone().invert().multiply(d).multiply(pq));
  }
  /** Move `bone` so that the line bone -> child points at `target` (world space); works with any bone axes. */
  private aimBone(bone: THREE.Object3D | undefined, child: THREE.Object3D | undefined, target: THREE.Vector3) {
    if (!bone || !child || !bone.parent) return;
    if (!this.pedalRestore.has(bone)) this.pedalRestore.set(bone, bone.quaternion.clone());
    bone.updateWorldMatrix(true, true);
    const from = bone.getWorldPosition(new THREE.Vector3());
    const cur = child.getWorldPosition(new THREE.Vector3()).sub(from).normalize();
    const want = target.clone().sub(from).normalize();
    if (cur.lengthSq() < 1e-6 || want.lengthSq() < 1e-6) return;
    const q = new THREE.Quaternion().setFromUnitVectors(cur, want);
    const worldQ = bone.getWorldQuaternion(new THREE.Quaternion());
    const parentQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(parentQ.invert().multiply(q.multiply(worldQ)));
    bone.updateWorldMatrix(false, true);
  }
  /** two-bone IK (shoulder-elbow-hand or hip-knee-foot): the tip reaches `target`, the middle joint bends towards `pole`. */
  private ik2(root: THREE.Object3D | undefined, mid: THREE.Object3D | undefined, tip: THREE.Object3D | undefined, target: THREE.Vector3, pole: THREE.Vector3) {
    if (!root || !mid || !tip) return;
    root.updateWorldMatrix(true, true);
    const R = root.getWorldPosition(new THREE.Vector3());
    const M = mid.getWorldPosition(new THREE.Vector3());
    const T = tip.getWorldPosition(new THREE.Vector3());
    const a = R.distanceTo(M);
    const b = M.distanceTo(T);
    const dv = target.clone().sub(R);
    const d = Math.min(Math.max(dv.length(), Math.abs(a - b) + 0.02), a + b - 0.005);
    const u = dv.normalize();
    const x = (d * d + a * a - b * b) / (2 * d);
    const h = Math.sqrt(Math.max(a * a - x * x, 0));
    const perp = pole.clone().sub(u.clone().multiplyScalar(pole.dot(u)));
    if (perp.lengthSq() < 1e-6) perp.set(0, -1, 0);
    perp.normalize();
    const joint = R.clone().add(u.clone().multiplyScalar(x)).add(perp.multiplyScalar(h));
    this.aimBone(root, mid, joint);
    this.aimBone(mid, tip, target);
  }
  /** v62: the rider SITS UPRIGHT on the motorbike (hips on the seat), both hands hold the handlebar grips and the feet rest on the pegs. */
  private applyBikeSeat(def: BikeDef) {
    const m = this.main;
    const g = this.rideObj;
    if (!m || !g || !m.parent) return;
    const k = this.bikeK;
    g.updateWorldMatrix(true, true);
    const at = (v: [number, number, number], sx = 1) => g.localToWorld(new THREE.Vector3(v[0] * sx * k, v[1] * k, v[2] * k));
    // 1) hips onto the seat (the whole rider is moved, so the feet / legs follow)
    m.updateWorldMatrix(true, true);
    const hips = m.getObjectByName('mixamorigHips');
    if (hips) {
      const hw = hips.getWorldPosition(new THREE.Vector3());
      const p0 = m.parent.worldToLocal(hw.clone());
      const p1 = m.parent.worldToLocal(at(def.seat));
      m.position.add(p1.sub(p0));
      m.updateWorldMatrix(true, true);
    }
    // 2) back almost straight (a slight lean so the arms reach the bar)
    const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(this.visual.getWorldQuaternion(new THREE.Quaternion())).normalize();
    this.rotWorld(m.getObjectByName('mixamorigSpine'), axis, -0.14);
    this.rotWorld(m.getObjectByName('mixamorigSpine1'), axis, -0.06);
    m.updateWorldMatrix(true, true);
    const fwd = new THREE.Vector3(0, 0, -1).transformDirection(g.matrixWorld); // the bike's nose
    const up = new THREE.Vector3(0, 1, 0);
    for (const side of ['Left', 'Right'] as const) {
      const sx = side === 'Left' ? -1 : 1; // the runner looks towards -z: his right hand is on +x
      const side3 = new THREE.Vector3(sx, 0, 0).transformDirection(g.matrixWorld);
      const gp = at(def.grip, sx);
      const pg = at(def.peg, sx);
      pg.y += 0.07; // the ankle sits above the peg
      // legs: knees forward and a little outwards
      this.ik2(m.getObjectByName(`mixamorig${side}UpLeg`), m.getObjectByName(`mixamorig${side}Leg`), m.getObjectByName(`mixamorig${side}Foot`), pg, fwd.clone().add(side3.clone().multiplyScalar(0.35)).add(up.clone().multiplyScalar(0.15)));
      // arms: elbows down and a little outwards
      this.ik2(m.getObjectByName(`mixamorig${side}Arm`), m.getObjectByName(`mixamorig${side}ForeArm`), m.getObjectByName(`mixamorig${side}Hand`), gp, side3.clone().multiplyScalar(0.6).add(up.clone().multiplyScalar(-1)).add(fwd.clone().multiplyScalar(-0.2)));
    }
  }
  /** On the bike the rider sits lower and his legs go round like pedals (no running). */
  private applyPedal(dt: number) {
    const m = this.main;
    if (!m) return;
    const boardOn = this.rideKind === 'hoverboard' && !this.actions.board && this.alive && this.running && this.y <= this.floorY + 0.05; // v84: the real skate clip replaces the made-up knee bend
    if (boardOn) {
      // v28: knees bent, body leaning forward: a rider, not a statue
      const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(this.visual.getWorldQuaternion(new THREE.Quaternion())).normalize();
      this.rotWorld(m.getObjectByName('mixamorigLeftUpLeg'), ax, -0.14);
      this.rotWorld(m.getObjectByName('mixamorigRightUpLeg'), ax, -0.14);
      this.rotWorld(m.getObjectByName('mixamorigLeftLeg'), ax, 0.22);
      this.rotWorld(m.getObjectByName('mixamorigRightLeg'), ax, 0.22);
      this.rotWorld(m.getObjectByName('mixamorigSpine'), ax, -0.16);
    }
    // v85: a real skateboard: every ~2 s the back (right) foot pushes off the ground, then both feet are back on the deck. The hoverboard never does this (feet stay on the board).
    if (this.skateRide) {
      const rolling = this.alive && this.running && this.y <= this.floorY + 0.05 && this.current === 'board';
      if (this.trailMat) this.trailMat.opacity = rolling ? 0.75 + Math.sin(this.t * 9) * 0.2 : 0;
      this.skateT = rolling ? this.skateT + dt : 0;
      if (rolling) {
        const PERIOD = 2.0, PUSH_START = 0.55, PUSH_LEN = 0.9; // seconds
        const ph = this.skateT % PERIOD - PUSH_START;
        const e = ph > 0 && ph < PUSH_LEN ? Math.sin((ph / PUSH_LEN) * Math.PI) : 0; // 0 -> 1 -> 0 smooth
        if (e > 0.001) {
          const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(this.visual.getWorldQuaternion(new THREE.Quaternion())).normalize();
          // +angle about the lateral axis swings a leg backwards (see applyPedal): thigh back, knee almost straight (reaches the ground), body leans a little
          this.rotWorld(m.getObjectByName('mixamorigRightUpLeg'), ax, 0.55 * e);
          this.rotWorld(m.getObjectByName('mixamorigRightLeg'), ax, -0.75 * e);
          this.rotWorld(m.getObjectByName('mixamorigRightFoot'), ax, 0.25 * e);
          this.rotWorld(m.getObjectByName('mixamorigSpine'), ax, -0.08 * e);
        }
      }
    }
    const on = this.rideKind === 'bike' && this.alive && this.running && this.current === 'idle' && this.y <= this.floorY + 0.05;
    const base = this.baseY + (this.footOff[this.current ?? 'idle'] ?? C.FLOOR_Y) + this.rideLift - (this.rideKind === 'hoverboard' ? 0.04 : 0); // + the hoverboard lift: this runs every frame
    m.position.y += ((on ? base - 0.38 : base) - m.position.y) * (1 - Math.exp(-dt * 12));
    if (!on) return;
    if (this.bikeSeated && this.bikeDef && this.rideObj) { this.applyBikeSeat(this.bikeDef); return; }
    this.pedalT += dt * 9;
    const sn = Math.sin(this.pedalT);
    const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(this.visual.getWorldQuaternion(new THREE.Quaternion())).normalize();
    // +angle about the lateral axis swings a leg backwards, so thighs use negative angles (forward)
    this.rotWorld(m.getObjectByName('mixamorigLeftUpLeg'), axis, -(0.6 + 0.45 * sn));
    this.rotWorld(m.getObjectByName('mixamorigRightUpLeg'), axis, -(0.6 - 0.45 * sn));
    this.rotWorld(m.getObjectByName('mixamorigLeftLeg'), axis, Math.max(0.1, 0.7 - 0.5 * sn));
    this.rotWorld(m.getObjectByName('mixamorigRightLeg'), axis, Math.max(0.1, 0.7 + 0.5 * sn));
    this.rotWorld(m.getObjectByName('mixamorigSpine'), axis, -0.18); // leans forward over the handlebar
  }
  private downFor = 0;

  private play(name: Anim, once = false, fitSeconds?: number) {
    if (!this.mixer) return;
    if (this.rideMode && name === 'run') name = this.rideKind === 'hoverboard' && this.actions.board ? 'board' : 'idle'; // v84: the hoverboard plays the Skateboarding clip (before: a still idle pose)
    const a = this.actions[name];
    if (!a) return;
    if (this.current === name && !once) return;
    a.reset();
    a.enabled = true;
    a.setEffectiveWeight(1); // always start at full weight (fades are multiplied on top)
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    a.clampWhenFinished = once;
    a.timeScale = fitSeconds ? a.getClip().duration / fitSeconds : name === 'die' ? 1.1 : 1; 
    if (name === 'die' && this.dieStart > 0) a.time = this.dieStart;
    for (const k of Object.keys(this.actions) as Anim[]) {
      const other = this.actions[k];
      if (other && other !== a) other.fadeOut(0.12);
    }
    a.fadeIn(0.12).play();
    this.applyFeet(name);
    this.current = name;
  }

  // ------------------------------------------------------------- update

  update(dt: number, speed: number) {
    this.t += dt;
    const tx = C.LANES[this.lane];
    this.x += (tx - this.x) * (1 - Math.exp(-dt * 20));

    const fl = this.floorY; // 0 = ground; higher on a ramp or on the roof of a train
    if (this.hover > 0) {
      // jetpack: glide up to the hover height and stay there
      this.y += (this.hover - this.y) * (1 - Math.exp(-dt * 4));
      this.vy = 0;
    } else if (this.y < fl && (this.vy <= 0 || fl > 0)) this.y = fl; // v174: a ramp rises faster than a jump at high speed: never sink under it, also while jumping
    if (this.alive && this.actions.fly) {
      // a real flying clip exists (Fly.fbx): use it while the jetpack is on
      if (this.hover > 0 && this.current !== 'fly') this.play('fly');
      else if (this.hover <= 0 && this.current === 'fly') {
        if (this.y > fl + 0.15) this.playFall();
        else this.play('run');
      }
    }
    if (this.hover <= 0 && this.y <= fl + 0.001) this.peakY = this.y; // standing on something: a new flight starts from here
    else if (this.y > this.peakY) this.peakY = this.y;
    if (this.hover <= 0 && (this.y > fl + 1e-4 || this.vy > 0)) {
      this.vy -= C.GRAVITY * dt;
      this.y += this.vy * dt;
      // falling pose: not during the normal jump arc (the jump clip already ends in the landing), but yes once that clip has run out
      const ja = this.actions.jump;
      const jumpDone = this.current === 'jump' && !!ja && ja.time >= ja.getClip().duration - 0.03;
      if (this.y > fl + 0.15 && this.vy < -1 && this.alive && this.current !== 'fall' && (jumpDone || (this.current !== 'jump' && this.current !== 'kick'))) {
        this.play('fall');
      }
      if (this.y <= fl && this.vy <= 0) {
        const drop = this.peakY - fl;
        this.y = fl;
        this.vy = 0;
        this.peakY = fl;
        if (this.alive) {
          if (this.pendingSlide) this.startSlide();
          else if (this.current === 'fall' && drop > 4.5 && this.actions.land) {
            this.play('land', true, 0.7); // long drop (jetpack): heavy landing
            this.landT = 0.7;
          } else this.play('run');
        }
      }
    }
    // safety net: on the ground or on a roof, while running, the runner must never stay in a frozen jump / fall / slide pose
    if (this.alive && this.running && this.hover <= 0 && this.vy <= 0 && this.y <= fl + 0.001 && this.slideT <= 0 && this.stumbleAnimT <= 0 && this.kickT <= 0 && this.landT <= 0 &&
        this.current !== 'run' && this.current !== 'idle' && this.current !== 'ride' && this.current !== 'board' && this.current !== 'stumble') {
      this.play('run');
    }
    if (this.landT > 0) {
      this.landT -= dt;
      if (this.landT <= 0 && this.alive && this.current === 'land') this.play('run');
    }
    if (this.winT > 0) {
      this.winT -= dt;
      if (this.winT <= 0) {
        this.mixer?.stopAllAction();
        this.current = undefined;
        if (this.actions.idle) this.play('idle');
      }
    }
    const wantDance = this.dancing && !this.running && this.alive && this.winT <= 0;
    if (wantDance && this.mixer && this.visual) {
      const rest = this.hipRest.get(this.mixer);
      if (!this.dancer && rest !== undefined) this.dancer = new Dancer(this.mixer, this.visual, rest, this.actions.idle);
      this.dancer?.update(dt);
    } else if (this.dancer) this.endDance();
    if (MENU_POSES && this.winT <= 0 && !wantDance && !this.running && this.alive && this.mixer && this.actions.idle) {
      // menu: not just one pose: every few seconds a different move, then the idle loop again
      if (this.menuPoseLeft > 0) {
        this.menuPoseLeft -= dt;
        if (this.menuPoseLeft <= 0) { this.play('idle'); this.menuPoseWait = 4 + Math.random() * 3; }
      } else if ((this.menuPoseWait -= dt) <= 0) {
        const opts = (['kick', 'jump', 'slide'] as const).filter((n) => this.actions[n] && n !== this.lastMenuPose);
        const n = opts[Math.floor(Math.random() * opts.length)];
        if (n) {
          const secs = n === 'kick' ? 1.7 : n === 'jump' ? 2.0 : 1.9; // v27: slow, relaxed
          this.lastMenuPose = n;
          this.play(n, true, secs);
          this.menuPoseLeft = secs + 0.1;
        } else this.menuPoseWait = 4;
      }
    }
    if (this.kickT > 0) {
      this.kickT -= dt;
      if (this.kickT <= 0 && this.alive && this.current === 'kick') {
        if (this.y > fl + 0.15) this.playFall();
        else this.play('run');
      }
    }
    if (this.stumbleAnimT > 0) {
      this.stumbleAnimT -= dt;
      if (this.stumbleAnimT <= 0 && this.alive && this.current === 'stumble') this.play('run');
    }
    if (this.slideT > 0) {
      this.slideT -= dt;
      if (this.slideT <= 0) {
        this.slideT = 0;
        if (this.alive && this.y <= this.floorY + 0.001) this.play('run');
      }
    }

    this.root.position.set(this.x, this.y, this.z);
    const surf = this.rideKind === 'hoverboard' && this.alive && this.running && this.y <= this.floorY + 0.05;
    const laneLean = this.rideKind === 'hoverboard' ? 0.22 : 0.1;
    // v84: on the hoverboard the rider banks into every lane change (top of the body towards where he goes) and sways a little left / right all the time; the board banks with him
    const bank = surf ? THREE.MathUtils.clamp((tx - this.x) * 0.2, -0.4, 0.4) + Math.sin(this.t * 2.4) * 0.06 : 0;
    this.visual.rotation.z = surf ? bank : THREE.MathUtils.clamp((this.x - tx) * laneLean, -0.38, 0.38);
    if (this.rideObj && this.rideKind === 'hoverboard') this.rideObj.rotation.z += ((surf ? -bank * 0.9 : 0) - this.rideObj.rotation.z) * (1 - Math.exp(-dt * 14));
    const stance = surf ? THREE.MathUtils.clamp((this.x - tx) * 0.2, -0.35, 0.35) : 0; // v84: he also turns his shoulders into the lane change // v33: faces straight ahead (the side-on stance of v28 turned the face away) // v28: side-on surfer stance on the board, not standing square to the camera
    const menuYaw = this.running ? this.yawTarget + stance : this.yawTarget + Math.sin(this.t * 0.65) * 0.14;
    this.visual.rotation.y += (menuYaw - this.visual.rotation.y) * (1 - Math.exp(-dt * 8));
    if (this.chakraYaw !== null && !this.running) this.visual.rotation.y = this.yawTarget + this.chakraYaw; // stands on the platform and turns with it, no lag
    // characters without a slide clip lie back while sliding (feet first)
    const tiltTarget = this.procSlide && this.current === 'slide' && this.alive ? 1.35 : 0;
    this.tilt += (tiltTarget - this.tilt) * (1 - Math.exp(-dt * 16));
    this.visual.rotation.x = this.tilt;

    const sc = THREE.MathUtils.clamp(1 - (this.y - fl) * 0.25, 0.5, 1);
    this.shadow.scale.setScalar(sc);
    // Convert root-space floorY back to world-space for the ground shadow.
    this.shadow.position.set(this.x, fl + C.FLOOR_Y + 0.02, 0);

    if (this.floorY > 0.05) this.roofCtx = true;
    else if (this.y <= this.floorY + 0.001) this.roofCtx = false;

    if (this.animated) {
      // Subway-Surfers style: the runner leans forward while running, upright otherwise
      const want = this.running && this.alive && this.current === 'run' ? -0.14 : 0;
      this.lean += (want - this.lean) * (1 - Math.exp(-dt * 8));
      const bikeLean = this.rideKind === 'bike' && this.alive ? -0.16 : 0;
      this.visual.rotation.x = this.lean + bikeLean;
    }
    if (this.mixer) {
      // safety net: a looping run / ride clip that was paused or stopped by anything is started again
      const ca = this.current ? this.actions[this.current] : undefined;
      if (ca && this.alive && this.running && (this.current === 'run' || this.current === 'ride' || this.current === 'board') && (ca.paused || !ca.isRunning())) {
        ca.paused = false;
        ca.enabled = true;
        ca.setEffectiveWeight(1);
        ca.play();
      }
      if (this.current === 'run') {
        const a = this.actions.run;
        if (a) a.timeScale = THREE.MathUtils.clamp(speed / 20, 1.0, 1.5);
      }
      // v84: the crash clip ends with the runner lying on the ground: hold it there (the rest of the clip gets up again)
      if (this.current === 'die' || this.current === 'hit') { const da = this.actions[this.current]; if (da && da.time >= 1.85) { da.time = 1.85; da.paused = true; this.downFor += dt; } }
      if (this.current !== 'die' && this.current !== 'hit') this.downFor = 0;
      this.restorePedalPose();
      this.mixer.update(dt);
      if (!this.running) this.relaxFingers();
      this.applyPedal(dt);
    }
    this.followJetpack();
    this.flickerFlames();
    this.applyJetpackPose(dt);
    this.closeFlyingLegs(dt);
    if (!this.animated) this.proceduralPose(speed);
  }

  private fingerList: { bone: THREE.Bone; q: THREE.Quaternion }[] = [];
  private fingerRoot: THREE.Object3D | null = null;
  /** v139: on the home / heroes pages the wrists AND fingers go back to the model's own bind pose
   *  (the retargeted idle clip twisted the wrists and crumpled the fingers). */
  private relaxFingers() {
    const stale = !this.fingerList.length || this.fingerRoot !== this.visual || !this.visual.getObjectById(this.fingerList[0].bone.id);
    if (stale) {
      this.fingerList = [];
      this.fingerRoot = this.visual;
      const seen = new Set<THREE.Bone>();
      const m = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      const scl = new THREE.Vector3();
      this.visual.traverse((o) => {
        const sm = o as THREE.SkinnedMesh;
        if (!sm.isSkinnedMesh || !sm.skeleton) return;
        const { bones, boneInverses } = sm.skeleton;
        bones.forEach((b, i) => {
          if (seen.has(b) || !/(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)?\d?$/.test(b.name)) return;
          const pi = bones.indexOf(b.parent as THREE.Bone);
          if (pi < 0 || !boneInverses[pi] || !boneInverses[i]) return;
          // local bind = inverse(parent bind world) * bind world = boneInverse[parent] * inverse(boneInverse[bone])
          m.copy(boneInverses[pi]).multiply(boneInverses[i].clone().invert());
          const q = new THREE.Quaternion();
          m.decompose(pos, q, scl);
          if (!isFinite(q.x + q.y + q.z + q.w)) return;
          seen.add(b);
          this.fingerList.push({ bone: b, q: q.normalize() });
        });
      });
    }
    for (const f of this.fingerList) f.bone.quaternion.copy(f.q);
  }

  /** Simple pose animation used when no FBX animations are available */
  private proceduralPose(speed: number) {
    const v = this.visual;
    if (!this.running) {
      v.position.y = Math.sin(this.t * 2) * 0.01;
      v.rotation.x = 0;
      return;
    }
    if (!this.alive) {
      v.rotation.x += (-1.4 - v.rotation.x) * 0.2;
      return;
    }
    if (this.slideT > 0) {
      v.rotation.x += (-1.2 - v.rotation.x) * 0.3;
      v.position.y = -0.1;
      return;
    }
    v.rotation.x += (0.12 - v.rotation.x) * 0.2;
    v.position.y = this.y > this.floorY + 0.001 ? 0 : Math.abs(Math.sin(this.t * (6 + speed * 0.3))) * 0.08;
  }

  /** hide-and-seek blink while the runner is protected; `on = false` always shows him */
  setBlink(on: boolean, t: number) {
    this.visual.visible = !on || Math.floor(t * 12) % 2 === 0;
  }

  resetPose() {
    this.visual.rotation.x = 0;
    this.visual.position.y = 0;
  }

  addTo(scene: THREE.Scene) {
    scene.add(this.root);
    scene.add(this.shadow);
  }
}
