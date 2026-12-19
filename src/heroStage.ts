import * as THREE from 'three';
import { HERO_SIZE } from './ownerStage';

/** v61 Heroes stage: the game's own 3D track and trains behind, then a real 3D podium and the live runner in front (layer 1). */
export class HeroStage {
  private cam = new THREE.PerspectiveCamera(22, 1, 0.1, 200);
  private key: THREE.DirectionalLight;
  private fill: THREE.DirectionalLight;
  private blob: THREE.Mesh;
  private head?: THREE.Object3D;
  private fitBox?: THREE.Box3;
  private fitKey = -1;
  private fitPts: THREE.Vector3[] = []; // v130: corners of every stage mesh (podium space): a tighter fit than the 8 corners of one big box
  private fitView?: { dist: number; ox: number; oy: number; W: number; H: number };
  private rect?: { x0: number; x1: number; y0: number; y1: number };
  private rectAt = 0;
  private q = new THREE.Quaternion();
  // v67 (opt-in, add ?straight=1 to the address): stand the hero upright on the Heroes page whatever its idle clip does
  private static readonly STRAIGHT = typeof location !== 'undefined' && /[?&]straight=1/.test(location.search);
  private hipsQ = new THREE.Quaternion();
  private _a = new THREE.Vector3();
  private _b = new THREE.Vector3();
  private _q1 = new THREE.Quaternion();
  private _q2 = new THREE.Quaternion();

  constructor() {
    // face lights: they sit on layer 1 only, so the game world is not affected
    this.key = new THREE.DirectionalLight(0xfff1e0, 1.5);
    this.fill = new THREE.DirectionalLight(0x8fd0ff, 0.9);
    this.key.layers.set(1);
    this.fill.layers.set(1);
    this.blob = new THREE.Mesh(new THREE.CircleGeometry(0.34, 40), new THREE.MeshBasicMaterial({ color: 0x04184a, transparent: true, opacity: 0.45, depthWrite: false }));
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.layers.set(1);
  }

  render(r: THREE.WebGLRenderer, scene: THREE.Scene, world: THREE.Camera, runner: THREE.Object3D, podium: THREE.Object3D, shadow: THREE.Object3D | undefined, height: number) {
    const W = Math.max(1, r.domElement.clientWidth), H = Math.max(1, r.domElement.clientHeight);
    const ownStage = podium.getObjectByName('ownerStage')?.userData.ready === true;
    document.body.classList.toggle('stage-on', ownStage);

    // Keep the existing stage-to-hero scale relationship, but use a stable world-unit scale.
    // The camera below now fits the actual animated hero + stage bounds for the current aspect.
    const scale = height * (0.56 / Math.max(HERO_SIZE, 0.01)) / 2.8;
    const floor = runner.position.y + 0.2;
    const shown = [runner.visible, podium.visible, shadow?.visible ?? false];
    runner.visible = false;
    podium.visible = false;
    if (shadow) shadow.visible = false;

    if (ownStage) {
      const clearColor = new THREE.Color();
      const clearAlpha = r.getClearAlpha();
      r.getClearColor(clearColor);
      r.setClearColor(0x0a1a48, 1);
      r.clear();
      r.setClearColor(clearColor, clearAlpha);
    } else {
      r.render(scene, world);
    }

    runner.visible = true;
    podium.visible = true;
    if (!this.blob.parent) scene.add(this.key, this.fill, this.blob);

    podium.scale.setScalar(scale);
    podium.position.set(runner.position.x, floor - 0.4 * scale, runner.position.z);
    podium.traverse((o) => o.layers.set(1));
    runner.traverse((o) => o.layers.enable(1));
    scene.traverse((o) => { if ((o as THREE.Light).isLight && o !== this.key && o !== this.fill) o.layers.enable(1); });
    this.blob.position.set(runner.position.x, floor + 0.006, runner.position.z);
    this.blob.visible = true;
    const p = runner.position;
    this.key.position.set(p.x - 2, p.y + 4, p.z + 5);
    this.fill.position.set(p.x + 4, p.y + 2, p.z + 2);

    // Dance clips can move the feet independently of the character root. Measure the
    // animated foot/toe bones every frame and lift the whole rig only by the real deficit.
    runner.updateMatrixWorld(true);
    let lowestFoot = Infinity;
    runner.traverseVisible((o) => {
      if ((o as THREE.Bone).isBone) { // v133: any bone (hands/head/hips too): floor dances and handstands no longer sink the hero into the stage
        const y = o.getWorldPosition(this._a).y;
        if (Number.isFinite(y)) lowestFoot = Math.min(lowestFoot, y);
      }
    });
    const originalRootY = runner.position.y;
    if (Number.isFinite(lowestFoot)) {
      runner.position.y += Math.max(0, (floor + 0.03) - lowestFoot + 0.04); // only ever lift, never push the hero down into the stage
      runner.updateMatrixWorld(true);
    }

    // Optional upright correction remains opt-in; it is applied after foot-floor correction.
    let hips = undefined as THREE.Object3D | undefined;
    if (HeroStage.STRAIGHT) {
      let hipsFound = undefined as THREE.Object3D | undefined;
      let neckFound = undefined as THREE.Object3D | undefined;
      runner.traverseVisible((o) => {
        if (!hipsFound && /hips$/i.test(o.name)) hipsFound = o;
        if (!neckFound && /neck$/i.test(o.name)) neckFound = o;
      });
      const h = hipsFound as THREE.Object3D | undefined;
      const n = neckFound as THREE.Object3D | undefined;
      if (h && h.parent && n) {
        runner.updateMatrixWorld(true);
        h.getWorldPosition(this._a);
        n.getWorldPosition(this._b).sub(this._a);
        if (this._b.lengthSq() > 1e-6) {
          this._b.normalize();
          this._q1.setFromUnitVectors(this._b, new THREE.Vector3(0, 1, 0));
          this.hipsQ.copy(h.quaternion);
          h.parent.getWorldQuaternion(this._q2);
          h.quaternion.premultiply(this._q2).premultiply(this._q1).premultiply(this._q2.invert());
          runner.updateMatrixWorld(true);
          hips = h;
        }
      }
    }

    // v125: fit the whole stage (rig, screens, crowd) into the free rectangle between the top bar and the hero card.
    // The box is measured once per stage state (beams and confetti ignored), so the camera never pulses while the hero dances.
    podium.updateWorldMatrix(true, true);
    if (this.fitKey !== podium.children.length || !this.fitBox) {
      const inv = new THREE.Matrix4().copy(podium.matrixWorld).invert();
      const bx = new THREE.Box3();
      const pts: THREE.Vector3[] = [];
      podium.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.geometry) return;
        for (let a: THREE.Object3D | null = m; a; a = a.parent) if (a.name === 'stageCrowd') return; // v130: crowd is not part of the fit
        const mat = m.material as THREE.Material & { blending?: number };
        if (Array.isArray(m.material) ? false : mat.blending === THREE.AdditiveBlending) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        const mb = new THREE.Box3().copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld).applyMatrix4(inv);
        bx.union(mb);
        for (let i = 0; i < 8; i++) pts.push(new THREE.Vector3(i & 1 ? mb.max.x : mb.min.x, i & 2 ? mb.max.y : mb.min.y, i & 4 ? mb.max.z : mb.min.z));
      });
      if (!bx.isEmpty()) { this.fitBox = bx; this.fitPts = pts; this.fitKey = podium.children.length; this.fitView = undefined; }
    }
    const bounds = this.fitBox ? this.fitBox.clone().applyMatrix4(podium.matrixWorld) : new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(p.x, floor + height * 0.5, p.z), new THREE.Vector3(4, height + 2, 2));
    bounds.expandByPoint(this._a.set(p.x, floor + height * 1.1, p.z));
    if (this.rectAt++ % 20 === 0 || !this.rect) {
      const bar = document.getElementById('pageBar')?.getBoundingClientRect();
      const card = document.getElementById('heroCard')?.getBoundingClientRect();
      const top = Math.max(0, (bar?.bottom ?? 56)) + 4;
      const bot = card && card.height > 0 ? card.top - 6 : H * 0.7;
      this.rect = { x0: 3, x1: W - 3, y0: top, y1: Math.max(top + 120, bot) };
    }
    const R = this.rect!;
    const rw = R.x1 - R.x0, rh = R.y1 - R.y0;
    this.cam.aspect = W / H; this.cam.fov = 25; this.cam.zoom = 1;
    this.cam.near = 0.05; this.cam.far = 400;
    this.cam.layers.set(1);
    const ctr = bounds.getCenter(this._b);
    const dirv = new THREE.Vector3(0, Math.sin(0.2), Math.cos(0.2));
    // v130: the fit (6 passes over every stage corner) runs only when the rectangle / stage changes, not every frame
    if (!this.fitView || this.fitView.W !== W || this.fitView.H !== H || this.rectAt % 20 === 1) {
      const pts: THREE.Vector3[] = this.fitPts.length ? this.fitPts.map((q) => q.clone().applyMatrix4(podium.matrixWorld)) : [];
      if (!pts.length) for (let i = 0; i < 8; i++) pts.push(new THREE.Vector3(i & 1 ? bounds.max.x : bounds.min.x, i & 2 ? bounds.max.y : bounds.min.y, i & 4 ? bounds.max.z : bounds.min.z));
      pts.push(new THREE.Vector3(p.x, floor + height * 1.1, p.z));
      let dist = Math.max(bounds.getSize(this._a).length() * 1.6, 3);
      let minX = 0, maxX = 0, minY = 0, maxY = 0;
      for (let it = 0; it < 6; it++) {
        this.cam.clearViewOffset();
        this.cam.updateProjectionMatrix();
        this.cam.position.copy(ctr).addScaledVector(dirv, dist);
        this.cam.lookAt(ctr);
        this.cam.updateMatrixWorld(true);
        minX = minY = Infinity; maxX = maxY = -Infinity;
        for (const q of pts) {
          this._a.copy(q).project(this.cam);
          const px = (this._a.x * 0.5 + 0.5) * W, py = (0.5 - this._a.y * 0.5) * H;
          if (px < minX) minX = px; if (px > maxX) maxX = px; if (py < minY) minY = py; if (py > maxY) maxY = py;
        }
        dist *= Math.max((maxX - minX) / rw, (maxY - minY) / rh);
      }
      this.fitView = { dist, ox: (minX + maxX) / 2 - (R.x0 + R.x1) / 2, oy: (minY + maxY) / 2 - (R.y0 + R.y1) / 2, W, H };
    }
    const fv = this.fitView;
    this.cam.clearViewOffset();
    this.cam.updateProjectionMatrix();
    this.cam.position.copy(ctr).addScaledVector(dirv, fv.dist);
    this.cam.lookAt(ctr);
    this.cam.updateMatrixWorld(true);
    this.cam.setViewOffset(W, H, fv.ox, fv.oy, W, H);
    this.cam.updateProjectionMatrix();
    this.cam.updateMatrixWorld(true);

    const bg = scene.background, fog = scene.fog, auto = r.autoClear;
    scene.background = null;
    scene.fog = null;
    r.autoClear = false;
    r.clearDepth();
    r.render(scene, this.cam);
    r.autoClear = auto;
    scene.background = bg;
    scene.fog = fog;

    if (hips) { hips.quaternion.copy(this.hipsQ); runner.updateMatrixWorld(true); }
    runner.position.y = originalRootY;
    this.blob.visible = false;
    runner.visible = shown[0];
    podium.visible = shown[1];
    if (shadow) shadow.visible = shown[2];
  }
}
