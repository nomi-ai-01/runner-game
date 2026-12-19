import * as THREE from 'three';
import { TRACK_GEO, type TrackPart } from './trackGeo';

function partGeo(p: TrackPart): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.n, 3));
  g.setIndex(p.i);
  return g;
}

import { C } from './config';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Assets, BuildingTpl, Prepped, PropTpl } from './assets';

/** Endless scrolling Trackoo: railway tracks, buildings, palms, wires, gantry sign, landmarks. */
export class World {
  readonly root = new THREE.Group();
  private segs: THREE.Group[] = [];

  private groundGeo: THREE.PlaneGeometry;
  private groundMat: THREE.MeshLambertMaterial;
  private paveGeo: THREE.PlaneGeometry;
  private sandGeo = new THREE.PlaneGeometry(200, C.SEG_LEN); // wide ground: no sky can show below / between the buildings
  private sandMat = new THREE.MeshLambertMaterial({ color: 0xd8c39a });
  private paveMat = new THREE.MeshLambertMaterial({ color: 0x9a8f80 });
  // v29: wooden sleepers + rail profile of the player's railway_track.glb (baked in trackGeo.ts), scaled to the game's gauge: rail head top 0.40, sleeper top 0.18, as before
  private sleeperGeo = partGeo(TRACK_GEO.sleeper).scale(2.0, 6.5, 2.3);
  private sleeperMat: THREE.MeshStandardMaterial;
  private railGeo = partGeo(TRACK_GEO.rail).scale(1.0, 2.2, 4 / 4.604).translate(0, 0.169, 0); // 4 m long pieces, 6 per segment
  private railMat = new THREE.MeshStandardMaterial({ color: 0x8d969f, metalness: 0.3, roughness: 0.5 });
  private plainWall = new THREE.MeshBasicMaterial({ color: 0xd4c19a });
  private facadeMat: THREE.MeshBasicMaterial;
  private darkMat = new THREE.MeshLambertMaterial({ color: 0x3b3f45 });
  private grayMat = new THREE.MeshLambertMaterial({ color: 0x7c8187 });
  private poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 9, 6);
  private armGeo = new THREE.BoxGeometry(10.8, 0.18, 0.18);
  private wireMat = new THREE.LineBasicMaterial({ color: 0x1d1d1d, transparent: true });
  /** v35: the overhead wires fade out when the camera is as high as they are (on a train roof / jumping): they used to cut through the picture */
  setWireFade(camY: number) { this.wireMat.opacity = Math.min(1, Math.max(0, (7.0 - camY) / 0.8)); }
  private wireGeo: THREE.BufferGeometry;
  private signMat: THREE.MeshBasicMaterial;
  private trunkGeo = new THREE.CylinderGeometry(0.14, 0.26, 7, 7);
  private trunkMat = new THREE.MeshLambertMaterial({ color: 0x7a5a3a });
  private leafGeo: THREE.ShapeGeometry;
  private leafMats = [
    new THREE.MeshLambertMaterial({ color: 0x2e8b3a, side: THREE.DoubleSide }),
    new THREE.MeshLambertMaterial({ color: 0x3fa64a, side: THREE.DoubleSide }),
  ];
  private whiteMat = new THREE.MeshLambertMaterial({ color: 0xf1ede2 });
  private archMat = new THREE.MeshLambertMaterial({ color: 0x4a4a52 });

  private signImg!: CanvasImageSource;
  private wraps = 0;
  private assetsRef?: Assets;
  private bModel?: THREE.Group;
  private tpls: BuildingTpl[] = [];
  private bag: BuildingTpl[] = [];
  private mapId: 'karachi' | 'city' = 'karachi';
  /** v85: switch the map: other building set, dark asphalt instead of sand, every segment is refilled at once */
  setMap(id: 'karachi' | 'city') {
    if (id === this.mapId) return;
    this.mapId = id;
    this.streetCount = 0; // v135: the street block pattern starts the same way on every switch
    this.bag = [];
    this.lastTpl = undefined;
    this.sandMat.color.setHex(id === 'city' ? 0x3d4046 : 0xd8c39a);
    this.paveMat.color.setHex(id === 'city' ? 0x72777f : 0x9a8f80);
    for (const seg of this.segs) {
      const dyn = seg.userData.dyn as THREE.Group | undefined;
      if (dyn && this.tpls.length) this.fillDyn(dyn);
      const isCity = id === 'city';
      for (const r of (seg.userData.rails as THREE.Object3D[] | undefined) ?? []) r.visible = !isCity;
      const road = seg.userData.road as THREE.Object3D | undefined;
      if (road) road.visible = isCity;
      const lm = seg.userData.landmark as THREE.Object3D | undefined;
      if (lm) lm.visible = !isCity;
      const wires = seg.userData.wires as THREE.Object3D | undefined;
      if (wires) wires.visible = !isCity;
      const gr = seg.userData.ground as THREE.Object3D | undefined;
      if (gr) gr.visible = !isCity;
      for (const o of (seg.userData.railPoles as THREE.Object3D[] | undefined) ?? []) o.visible = !isCity;
    }
  }
  /** v108: call when more building models have arrived: the roadside is filled again from the full set */
  refresh() {
    this.bag = [];
    this.lastTpl = undefined;
    for (const seg of this.segs) {
      const dyn = seg.userData.dyn as THREE.Group | undefined;
      if (dyn && this.tpls.length) this.fillDyn(dyn);
    }
  }
  private roadGeo?: THREE.BufferGeometry;
  private roadMat = new THREE.MeshLambertMaterial({ color: 0x2a2d32, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  private lineMat = new THREE.MeshBasicMaterial({ color: 0xf2f2ee, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  private yellowMat = new THREE.MeshBasicMaterial({ color: 0xf5c400, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  /** v89: one road piece for a segment: dark asphalt under the three lanes and the two outer lanes, white lane lines, yellow centre lines on the outer roads. Geometry is shared by every segment. */
  private buildRoad() {
    const L = C.SEG_LEN;
    const grp = new THREE.Group();
    if (!this.roadGeo) {
      const asphalt: THREE.BufferGeometry[] = [];
      const white: THREE.BufferGeometry[] = [];
      const yellow: THREE.BufferGeometry[] = [];
      const flat = (w: number, d: number, x: number, z: number) => {
        const pg = new THREE.PlaneGeometry(w, d);
        pg.rotateX(-Math.PI / 2);
        pg.translate(x, 0, z);
        return pg.toNonIndexed();
      };
      asphalt.push(flat(7.2, L, 0, 0));
      for (const sx of [-1, 1]) asphalt.push(flat(2.8, L, sx * C.OUTER_X, 0));
      for (const x of [-1.1, 1.1]) for (let z = -L / 2 + 1; z < L / 2; z += 4) white.push(flat(0.14, 2, x, z + 1)); // dashed lane lines
      for (const x of [-3.45, 3.45]) white.push(flat(0.16, L, x, 0)); // solid edge lines
      for (const sx of [-1, 1]) for (let z = -L / 2 + 1; z < L / 2; z += 4) yellow.push(flat(0.12, 2, sx * C.OUTER_X, z + 1));
      this.roadGeo = mergeGeometries(asphalt)!;
      (this as any).lineGeo = mergeGeometries(white)!;
      (this as any).yellowGeo = mergeGeometries(yellow)!;
    }
    const a = new THREE.Mesh(this.roadGeo, this.roadMat);
    a.position.y = 0.045;
    a.receiveShadow = true;
    const w = new THREE.Mesh((this as any).lineGeo as THREE.BufferGeometry, this.lineMat);
    w.position.y = 0.05;
    const y = new THREE.Mesh((this as any).yellowGeo as THREE.BufferGeometry, this.yellowMat);
    y.position.y = 0.05;
    grp.add(a, w, y);
    return grp;
  }
  private lastTpl?: BuildingTpl;
  private skyline?: THREE.Object3D;
  private palmCrown!: THREE.BufferGeometry;
  private trees: Prepped[] = [];
  private props: PropTpl[] = [];
  private streetCount = 0;
  private treeBag: Prepped[] = [];
  private propBag: PropTpl[] = [];
  private lastTree?: Prepped;
  private lastProp?: PropTpl;

  constructor(a: Assets) {
    this.bModel = a.buildingModel;
    this.assetsRef = a;
    this.tpls = a.buildings ?? [];
    this.trees = a.trees ?? [];
    this.props = a.props ?? [];
    a.gravel.wrapS = a.gravel.wrapT = THREE.MirroredRepeatWrapping;
    a.gravel.repeat.set(8, 6);
    a.building.wrapS = a.building.wrapT = THREE.MirroredRepeatWrapping;

    this.groundGeo = new THREE.PlaneGeometry(9.6, C.SEG_LEN);
    this.groundMat = new THREE.MeshLambertMaterial({ map: a.gravel, color: 0xffffff }); // greyer stones
    this.paveGeo = new THREE.PlaneGeometry(6, C.SEG_LEN);
    this.sleeperMat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.12, 0.06, 0.03), roughness: 0.95, metalness: 0.02 }); // wood, the colour of the supplied model
    this.facadeMat = new THREE.MeshBasicMaterial({ map: a.building });
    this.signMat = new THREE.MeshBasicMaterial({
      map: a.sign,
      transparent: true,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });

    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.quadraticCurveTo(0.55, 1.7, 0, 3.5);
    shape.quadraticCurveTo(-0.55, 1.7, 0, 0);
    this.leafGeo = new THREE.ShapeGeometry(shape);
    // merge the 10 palm leaves into ONE geometry (1 draw call instead of 10 per palm)
    const tr = new THREE.Object3D();
    tr.rotation.order = 'YXZ';
    const parts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 10; k++) {
      tr.position.set(0, 6.9, 0);
      tr.rotation.set(-(k % 2 === 0 ? 0.95 : 1.75), (k / 10) * Math.PI * 2, 0);
      tr.updateMatrix();
      parts.push(this.leafGeo.clone().applyMatrix4(tr.matrix));
    }
    this.palmCrown = mergeGeometries(parts)!;

    const L = C.SEG_LEN / 2;
    const pts: number[] = [];
    for (const x of C.LANES) {
      pts.push(x, 7.8, -L, x, 7.8, L);
      pts.push(x, 8.5, -L, x, 8.5, L);
    }
    this.wireGeo = new THREE.BufferGeometry();
    this.wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));

    this.signImg = a.sign.image as CanvasImageSource;
    for (let i = 0; i < C.SEG_COUNT; i++) {
      const seg = this.buildSegment(i);
      seg.position.z = 12 - i * C.SEG_LEN;
      this.segs.push(seg);
      this.root.add(seg);
    }
    this.showGantry(this.segs[1]); // the first sign: TRACKOO
  }

  /**
   * Scenery models (setpieces.ts) need room: hide what stands in their way. Called every frame; an empty list shows everything again.
   * side -1 / 1 = left / right (0 = both); `all` = pavement props as well as buildings; z0..z1 = world z range.
   */
  setGaps(gaps: { side: number; z0: number; z1: number; all?: boolean }[]) {
    for (const seg of this.segs) {
      const dyn = seg.userData.dyn as THREE.Group | undefined;
      if (!dyn) continue;
      for (const o of dyn.children) {
        const z = seg.position.z + o.position.z;
        let hide = false;
        for (const g of gaps) {
          if (z < g.z0 || z > g.z1) continue;
          if (g.side !== 0 && Math.sign(o.position.x) !== g.side) continue;
          if (g.all || o.userData.bld) { hide = true; break; }
        }
        o.visible = !hide;
      }
      const lm = seg.userData.landmark as THREE.Object3D | undefined;
      if (lm && lm.visible) {
        const z = seg.position.z;
        for (const g of gaps) if (z >= g.z0 && z <= g.z1 && (g.side === 0 || Math.sign(lm.position.x) === g.side)) lm.visible = false; // Mazar / mosque come back with the next lap
      }
    }
  }

  /** v89: the far skyline at the end of the New City road (added once it has downloaded); only visible on that map */
  private mountSkyline() {
    const sk = this.assetsRef?.skyline;
    if (!sk || this.skyline) return;
    const o = sk.obj.clone(true);
    const k = 130 / sk.w; // 130 m wide, ~29 m tall
    o.scale.setScalar(k);
    o.position.set(0, -0.1, -172);
    // hazy blue silhouette: the model's own materials rendered black
    const haze = new THREE.MeshBasicMaterial({ color: 0x9fbbe0, fog: false });
    o.traverse((m) => { if ((m as THREE.Mesh).isMesh) (m as THREE.Mesh).material = haze; });
    o.visible = this.mapId === 'city';
    this.skyline = o;
    this.root.add(o);
  }

  update(dz: number) {
    if (!this.skyline && this.assetsRef?.skyline) this.mountSkyline();
    if (this.skyline) this.skyline.visible = this.mapId === 'city';
    for (const s of this.segs) {
      // Trackoo-rail-only structures never show in the road city; the bridge also never covers the segment with the sign
      const lm = s.userData.landmark as THREE.Object3D | undefined;
      if (lm && this.mapId === 'city') lm.visible = false;
      const br = s.userData.bridge as THREE.Object3D | undefined;
      if (br) br.visible = this.mapId !== 'city' && !(s.userData.gantry as THREE.Object3D | undefined)?.visible;
    }
    if (dz === 0) return;
    const total = C.SEG_COUNT * C.SEG_LEN;
    for (const s of this.segs) {
      s.position.z += dz;
      if (s.position.z > C.SEG_LEN * 1.5) {
        s.position.z -= total;
        this.onWrap(s);
      }
    }
  }

  private buildSegment(i: number) {
    const g = new THREE.Group();
    const L = C.SEG_LEN;

    // ballast + side pavements
    const sand = new THREE.Mesh(this.sandGeo, this.sandMat);
    sand.rotation.x = -Math.PI / 2;
    sand.position.y = -0.05;
    g.add(sand);
    const ground = new THREE.Mesh(this.groundGeo, this.groundMat);
    ground.receiveShadow = true;
    ground.rotation.x = -Math.PI / 2;
    g.add(ground);
    g.userData.ground = ground; // v115: gravel ballast = Trackoo rail bed only; hidden in the New City
    ground.visible = this.mapId !== 'city';
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(this.paveGeo, this.paveMat);
      p.receiveShadow = true;
      p.rotation.x = -Math.PI / 2;
      p.position.set(s * 7.2, 0.02, 0);
      g.add(p);
    }

    // sleepers (instanced) + rails
    const tracks: number[] = C.OUTER_TRACKS ? [...C.LANES, -C.OUTER_X, C.OUTER_X] : [...C.LANES];
    const SLEEPERS = 32; // one every 0.75 m
    const inst = new THREE.InstancedMesh(this.sleeperGeo, this.sleeperMat, tracks.length * SLEEPERS);
    inst.receiveShadow = true;
    inst.castShadow = true;
    inst.frustumCulled = false;
    const m = new THREE.Matrix4();
    let n = 0;
    for (const x of tracks) {
      for (let k = 0; k < SLEEPERS; k++) {
        m.makeTranslation(x, 0.043, -L / 2 + (k + 0.5) * (L / SLEEPERS));
        inst.setMatrixAt(n++, m);
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    g.add(inst);
    const rails = new THREE.InstancedMesh(this.railGeo, this.railMat, tracks.length * 2 * 6);
    let rn = 0;
    for (const x of tracks) {
      for (const s of [-1, 1]) {
        for (let k = 0; k < 6; k++) {
          m.makeTranslation(x + s * 0.72, 0, -L / 2 + 2 + k * 4);
          rails.setMatrixAt(rn++, m);
        }
      }
    }
    rails.instanceMatrix.needsUpdate = true;
    rails.frustumCulled = false;
    g.add(rails);
    // v89: New City = a real road (asphalt + lane lines) instead of rails and sleepers; the road is built once per segment and only switched on / off
    const road = this.buildRoad();
    road.visible = this.mapId === 'city';
    g.add(road);
    g.userData.rails = [inst, rails];
    g.userData.road = road;
    inst.visible = rails.visible = this.mapId !== 'city';

    // buildings + palms: refilled with new random picks every time the segment wraps around
    const dyn = new THREE.Group();
    g.add(dyn);
    g.userData.dyn = dyn;
    this.fillDyn(dyn);

    // electric poles + overhead wires
    const rail_poles: THREE.Object3D[] = [];
    for (const s of [-1, 1]) {
      const pole = new THREE.Mesh(this.poleGeo, this.darkMat);
      pole.position.set(s * 5.2, 4.5, 0);
      g.add(pole);
      rail_poles.push(pole);
    }
    const arm = new THREE.Mesh(this.armGeo, this.darkMat);
    arm.position.set(0, 8.7, 0);
    g.add(arm);
    rail_poles.push(arm);
    g.userData.railPoles = rail_poles; // v115: railway electric poles + arm: Trackoo rail only
    for (const o of rail_poles) o.visible = this.mapId !== 'city';
    const wires = new THREE.LineSegments(this.wireGeo, this.wireMat);
    wires.visible = this.mapId !== 'city';
    g.userData.wires = wires;
    g.add(wires);

    // landmark / props by segment index
    this.addGantry(g);
    if (i % 2 === 1) this.addFootbridge(g); // a footbridge every ~48 m
    if (i === 2) this.addMazar(g);
    if (i === 6) this.addMosque(g);
    return g;
  }

  /** Next building from a shuffled bag: every model shows up before any model repeats. */
  private nextBuilding(): BuildingTpl {
    if (!this.bag.length) {
      // v85: each map has its own set: Trackoo rail = everything that is not marked `only`; the New City = every 'city' building, the ghetto houses included
      let pool = this.tpls.filter((t) => (this.mapId === 'city' ? t.kind === 'city' : !t.only));
      // v108: the New City uses its own varied set, without the shared white / green houses
      if (this.mapId === 'city') { const own = this.tpls.filter((t) => t.only === 'city'); if (own.length >= 8) pool = own; }
      if (!pool.length) pool = this.tpls.filter((t) => !t.only);
      if (!pool.length) pool = this.tpls;
      this.bag = [...pool];
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
      if (this.bag.length > 1 && this.bag[this.bag.length - 1] === this.lastTpl) {
        [this.bag[0], this.bag[this.bag.length - 1]] = [this.bag[this.bag.length - 1], this.bag[0]];
      }
    }
    this.lastTpl = this.bag.pop()!;
    return this.lastTpl;
  }

  private nextTree(): Prepped | undefined {
    if (!this.trees.length) return undefined;
    if (!this.treeBag.length) {
      this.treeBag = [...this.trees];
      for (let i = this.treeBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.treeBag[i], this.treeBag[j]] = [this.treeBag[j], this.treeBag[i]];
      }
      if (this.treeBag.length > 1 && this.treeBag[this.treeBag.length - 1] === this.lastTree) {
        [this.treeBag[0], this.treeBag[this.treeBag.length - 1]] = [this.treeBag[this.treeBag.length - 1], this.treeBag[0]];
      }
    }
    this.lastTree = this.treeBag.pop();
    return this.lastTree;
  }

  private nextProp(): PropTpl | undefined {
    if (!this.props.length) return undefined;
    if (!this.propBag.length) {
      this.propBag = [...new Set(this.props)].filter((p) => !p.only || p.only === this.mapId);
      for (let i = this.propBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.propBag[i], this.propBag[j]] = [this.propBag[j], this.propBag[i]];
      }
      if (this.propBag.length > 1 && this.propBag[this.propBag.length - 1] === this.lastProp) {
        [this.propBag[0], this.propBag[this.propBag.length - 1]] = [this.propBag[this.propBag.length - 1], this.propBag[0]];
      }
    }
    this.lastProp = this.propBag.pop();
    // the map may have changed since the bag was shuffled
    if (this.lastProp?.only && this.lastProp.only !== this.mapId) return this.nextProp();
    return this.lastProp;
  }

  private fillDyn(dyn: THREE.Group) {
    const L = C.SEG_LEN;
    dyn.clear(); // models/geometry are shared, nothing to dispose
    // New City: every 5th refill the right side is the restaurant street instead of two buildings
    const street = this.mapId === 'city' && this.streetCount++ % 5 === 1 ? this.assetsRef?.street : undefined;
    for (const s of [-1, 1]) {
      if (street && s > 0) {
        const o = street.obj.clone(true);
        const k = C.SEG_LEN / street.d;
        o.scale.setScalar(k);
        o.position.set(8.8 + (street.w * k) / 2, 0, 0);
        o.userData.bld = true;
        dyn.add(o);
        continue;
      }
      if (this.tpls.length) {
        // two slots (12 m each) per side; the facade (+z side of every model) turns towards the tracks
        for (const zz of [-6, 6]) {
          const t = this.nextBuilding();
          let sc = (10.5 + Math.random() * 1.5) / t.w; // width along the track
          sc = Math.min(sc, 9 / t.d); // not too deep
          const hMax = t.kind === 'house' ? 15 : 24; // v26: houses 25 % taller (less empty sky)
          sc = Math.min(sc, hMax / t.h);
          const sx = Math.min(12.4 / t.w, sc * 1.8); // stretched along the track so no empty gap is left between neighbours
          const stretch = t.kind === 'house' ? 1.0 + Math.random() * 0.5 : 1.0 + Math.random() * 0.12;
          const b = t.obj.clone(true);
          b.scale.set(Math.max(sc, sx), sc * stretch, sc);
          b.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
          b.position.set(s * (8.6 + (t.d * sc) / 2 + Math.random() * 0.8), 0, zz);
          b.userData.bld = true; // a building (the pavement props are not): set pieces can clear a gap for themselves
          dyn.add(b);
        }
        continue;
      }
      if (this.bModel) {
        const b = this.bModel.clone();
        b.scale.set(0.55, 0.85 + Math.random() * 0.35, L / 42);
        b.position.set(s * 16.2, 0, 0);
        b.rotation.y = Math.random() < 0.5 ? 0 : Math.PI;
        dyn.add(b);
        continue;
      }
      const H = 12 + Math.random() * 6;
      const geo = new THREE.BoxGeometry(8, H, L);
      const face = s > 0 ? 1 : 0;
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      const off = Math.random();
      for (let v = face * 4; v < face * 4 + 4; v++) {
        uv.setXY(v, uv.getX(v) + off, uv.getY(v) * (H / 12));
      }
      const mats = [0, 1, 2, 3, 4, 5].map((k) => (k === face ? this.facadeMat : this.plainWall));
      const b = new THREE.Mesh(geo, mats);
      b.position.set(s * 10.5, H / 2, 0);
      dyn.add(b);
    }

    // street life on the pavement: parked cars, bus, bus stop, bench, hydrant, cones... (not with the side tracks: trains pass where they stand)
    if (this.props.length && !C.OUTER_TRACKS) {
      for (const s of [-1, 1]) {
        if (Math.random() < 0.4) continue;
        const p = this.nextProp();
        if (!p) continue;
        const o = p.obj.clone(true);
        if (p.vehicle) {
          o.position.set(s * 7.7, 0.03, (Math.random() - 0.5) * 12);
          o.rotation.y = Math.random() < 0.5 ? 0 : Math.PI; // parked along the track
        } else {
          o.position.set(s * 6.9, 0.03, (Math.random() - 0.5) * 16);
          o.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2; // front towards the track
        }
        dyn.add(o);
      }
    }

    // Sidewalk model scenery: a narrow strip between the walkers and the side trains, so it stays visible with OUTER_TRACKS on
    const walk = this.assetsRef?.sidewalk;
    if (walk) {
      const first = Math.random() < 0.5 ? -1 : 1;
      const put = (name: string, s: number, z: number) => {
        const t = walk[name];
        if (!t) return;
        const o = t.clone(true);
        o.position.set(s * 5.6, 0.03, z);
        o.rotation.y = name === 'tree' ? Math.random() * Math.PI * 2 : name === 'bench' || name === 'cycle' ? (name === 'bench' ? -s : 1) * Math.PI / 2 : 0;
        if (name === 'tree') o.scale.setScalar(0.8 + Math.random() * 0.15);
        dyn.add(o);
      };
      put('tree', first, -6);
      put('lamp', -first, -2);
      const small = ['bench', 'bin', 'postbox', 'cycle'];
      put(small[Math.floor(Math.random() * small.length)], -first, 6);
      put(Math.random() < 0.5 ? 'bench' : 'bin', first, 4);
    }

    // palms (not with the side tracks: they stand where the trains pass)
    for (const s of C.OUTER_TRACKS ? [] : [-1, 1]) {
      for (const z of [-6, 6]) {
        if (Math.random() < 0.25) continue;
        // some slots get a real tree model instead of a palm
        const tpl = this.trees.length && Math.random() < 0.5 ? this.nextTree() : undefined;
        const p = tpl ? tpl.obj.clone(true) : this.makePalm();
        if (tpl) p.scale.setScalar(0.85 + Math.random() * 0.35);
        p.position.set(s * 6.3, 0, z + (Math.random() - 0.5) * 3);
        p.rotation.y = Math.random() * Math.PI * 2;
        dyn.add(p);
      }
    }
  }

  private makePalm() {
    const palm = new THREE.Group();
    const trunk = new THREE.Mesh(this.trunkGeo, this.trunkMat);
    trunk.position.y = 3.5;
    palm.add(trunk);
    palm.add(new THREE.Mesh(this.palmCrown, this.leafMats[0]));
    return palm;
  }

  /** Every segment owns a gantry, but only one is shown every ~430 m, each time with the next city name. */
  private addGantry(g: THREE.Group) {
    const gg = new THREE.Group();
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.45, 17, 0.45), this.grayMat);
      p.position.set(s * 5.4, 8.5, 0);
      gg.add(p);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.6, 0.5), this.grayMat);
    beam.position.set(0, 16.8, 0);
    gg.add(beam);
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 256;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 2.8), // small sign, like the concept art
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide }),
    );
    sign.position.set(0, 14.9, 0.3);
    gg.add(sign);
    gg.visible = false;
    g.add(gg);
    g.userData.gantry = gg;
    g.userData.signTex = tex;
  }

  private showGantry(seg: THREE.Group) {
    const gg = seg.userData.gantry as THREE.Group | undefined;
    const tex = seg.userData.signTex as THREE.CanvasTexture | undefined;
    if (!gg || !tex) return;
    const cv = tex.image as HTMLCanvasElement;
    const c = cv.getContext('2d')!;
    c.clearRect(0, 0, 512, 256);
    c.drawImage(this.signImg, 0, 0, 512, 256);
    // v106: the green city-name box used to sit right on top of the TRACKOO lettering. The old lettering is painted over with the sign's own blue
    // and TRACKOO is written again in the top part, the city name goes into the box underneath, so nothing covers anything.
    c.fillStyle = 'rgb(14,71,181)';
    c.fillRect(26, 26, 460, 204);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.direction = 'ltr';
    c.font = "bold 84px system-ui, Arial, sans-serif";
    c.lineJoin = 'round';
    c.lineWidth = 12;
    c.strokeStyle = '#0a2a6e';
    c.strokeText('TRACKOO', 256, 128);
    c.fillStyle = '#ffd23d';
    c.fillText('TRACKOO', 256, 128);
    tex.needsUpdate = true;
    gg.visible = true;
  }

  private onWrap(seg: THREE.Group) {
    const dyn = seg.userData.dyn as THREE.Group | undefined;
    if (dyn && this.tpls.length) this.fillDyn(dyn); // brand new buildings every lap
    const lm = seg.userData.landmark as THREE.Object3D | undefined;
    if (lm) lm.visible = Math.random() < 0.2; // Mazar / mosque only now and then, not every lap
    const gg = seg.userData.gantry as THREE.Group | undefined;
    if (!gg) return;
    gg.visible = false;
    if (++this.wraps % 18 === 0) this.showGantry(seg);
  }

  private addFootbridge(g: THREE.Group) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(12, 0.4, 2.2), this.grayMat);
    deck.position.set(0, 12.8, 0);
    const root = g;
    g = new THREE.Group();
    g.visible = this.mapId !== 'city';
    root.userData.bridge = g;
    root.add(g);
    g.add(deck);
    for (const z of [-1.4, 1.4]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(12, 0.9, 0.12), this.darkMat);
      rail.position.set(0, 13.45, z * 0.75);
      g.add(rail);
    }
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 12.8, 0.6), this.grayMat);
      p.position.set(s * 5.8, 6.4, 0);
      g.add(p);
    }
  }

  /** Simplified Mazar-e-Quaid: white cube, dark arches, big dome */
  private addMazar(g: THREE.Group) {
    const m = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(18, 20, 18), this.whiteMat);
    base.position.y = 10;
    m.add(base);
    for (let k = -1; k <= 1; k++) {
      const arch = new THREE.Mesh(new THREE.BoxGeometry(3.2, 9, 0.4), this.archMat);
      arch.position.set(k * 5.2, 6.5, -9.1);
      m.add(arch);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.4, 14, 1, false, 0, Math.PI), this.archMat);
      top.rotation.set(Math.PI / 2, 0, Math.PI / 2);
      top.position.set(k * 5.2, 11, -9.1);
      m.add(top);
    }
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 8, 3, 28), this.whiteMat);
    drum.position.y = 21.5;
    m.add(drum);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(7.5, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), this.whiteMat);
    dome.position.y = 23;
    m.add(dome);
    const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.25, 3, 6), this.grayMat);
    fin.position.y = 31;
    m.add(fin);
    m.position.set(30, 0, 0);
    m.rotation.y = Math.PI / 2 + 0.25;
    g.add(m);
    g.userData.landmark = m;
  }

  /** Mosque with minaret (left side skyline) */
  private addMosque(g: THREE.Group) {
    const m = new THREE.Group();
    const hall = new THREE.Mesh(new THREE.BoxGeometry(16, 12, 16), this.whiteMat);
    hall.position.y = 6;
    m.add(hall);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(6, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), this.whiteMat);
    dome.position.y = 12;
    m.add(dome);
    for (const s of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 26, 10), this.whiteMat);
      tower.position.set(s * 9.5, 13, 8);
      m.add(tower);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(1.3, 3, 10), new THREE.MeshLambertMaterial({ color: 0x2e8b57 }));
      cap.position.set(s * 9.5, 27.5, 8);
      m.add(cap);
    }
    m.position.set(-30, 0, 0);
    g.add(m);
    g.userData.landmark = m;
  }
}
