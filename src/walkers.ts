import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { C } from './config';

const X = 4.5; // pavement, outside the three lanes (±2.2): decoration only, never hit

type Walker = { obj: THREE.Group; model: THREE.Object3D; hips: THREE.Object3D; mixer: THREE.AnimationMixer; yaw: number; speed: number; dir: number };

/** New City: people with their own recorded walk ("Just People" by Miguelangelo Rosario, CC-BY-4.0) on both pavements. */
export class Walkers {
  private list: Walker[] = [];
  private started = false;
  private p = new THREE.Vector3();

  constructor(private scene: THREE.Object3D) {}

  /** downloaded only when the New City is shown */
  private load() {
    this.started = true;
    const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const people = Array.from({ length: 8 }, (_, i) =>
      gl.loadAsync(`models/extra/walker-${i}.glb`).then((g) => this.add(g.scene, g.animations[0], i))
        .catch((e) => console.warn('[Walkers]', i, e)));
    // v135: the big police FBX (3.6 MB) is parsed on the main thread: do it after the people, in its own time slice, not in the same frame as everything else
    void Promise.all(people)
      .then(() => new Promise<void>((r) => window.setTimeout(r, 400)))
      .then(() => this.addPolice())
      .catch((e) => console.warn('[Walkers] police', e));
  }

  /** v113: police officers standing and talking on both pavements (owner's Talking clip on the game's police model) */
  private async addPolice() {
    const loader = new FBXLoader();
    const talk = (await loader.loadAsync('models/police/Talk.fbx')).animations[0];
    const bare = (n: string) => n.replace(/^mixamorig\d*/, '');
    const base = await loader.loadAsync('models/police/Police.fbx'); // v135: parsed ONCE; the second officer is a skeleton-safe clone (it used to parse the 3.6 MB file twice)
    for (const side of [1, -1]) {
      const model = side === 1 ? base : cloneSkinned(base);
      const bones = new Map<string, string>();
      let hips: THREE.Object3D | undefined;
      model.traverse((o) => {
        if ((o as THREE.Bone).isBone) { bones.set(bare(o.name), o.name); if (bare(o.name) === 'Hips') hips ??= o; }
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false;
      });
      if (!hips) return;
      // rotations only, matched by bone name (same way as the chasing officer)
      const clip = talk.clone();
      clip.tracks = clip.tracks.filter((t) => {
        const [node, prop] = t.name.split('.');
        const to = bones.get(bare(node));
        if (!to || prop !== 'quaternion') return false;
        t.name = `${to}.quaternion`;
        return true;
      });
      const mixer = new THREE.AnimationMixer(model);
      mixer.clipAction(clip).play();
      mixer.update(0);
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model, true);
      model.position.y = -box.min.y;
      const holder = new THREE.Group(), obj = new THREE.Group();
      holder.add(model);
      holder.scale.setScalar((C.VISUAL_H * 1.02) / Math.max(box.max.y - box.min.y, 1e-6));
      obj.add(holder);
      obj.position.set(side * (X + 0.2), C.FLOOR_Y, side > 0 ? -22 : -58);
      this.scene.add(obj);
      this.list.push({ obj, model, hips, mixer, yaw: (side * Math.PI) / 2, speed: 0, dir: 1 });
    }
  }

  private add(model: THREE.Object3D, clip: THREE.AnimationClip, i: number) {
    let hips: THREE.Object3D | undefined;
    model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh) { m.frustumCulled = false; hips ??= m.skeleton.bones[1]; }
    });
    if (!hips) return;
    const mixer = new THREE.AnimationMixer(model);
    mixer.clipAction(clip).play();
    const at = (t: number) => { mixer.setTime(t); model.updateMatrixWorld(true); return hips!.getWorldPosition(new THREE.Vector3()); };
    const a = at(0), b = at(1);
    mixer.setTime(0); model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    const k = (C.VISUAL_H * (0.9 + (i % 3) * 0.04)) / Math.max(box.max.y - box.min.y, 1e-6);
    const holder = new THREE.Group(), obj = new THREE.Group();
    model.position.y = -box.min.y; // soles on the pavement
    holder.add(model);
    holder.scale.setScalar(k);
    obj.add(holder);
    const dir = i % 2 ? 1 : -1; // +1 walks towards the camera
    obj.position.set((i % 4 < 2 ? 1 : -1) * (X + (i % 3) * 0.25), C.FLOOR_Y, -10 - i * 11);
    this.scene.add(obj);
    // walk as fast as the recorded steps do, so the feet do not slide
    const speed = Math.min(Math.hypot(b.x - a.x, b.z - a.z) * k, 2.2) || 1.2;
    this.list.push({ obj, model, hips, mixer, yaw: Math.atan2(b.x - a.x, b.z - a.z), speed, dir });
  }

  /** v135: how many of the people are drawn at all (Low quality: fewer skinned characters) */
  private static readonly LIMIT: Record<string, number> = { low: 4, medium: 7, high: 10 };

  update(dt: number, dz: number, show: boolean, quality = 'high') {
    if (show && !this.started) this.load();
    const limit = Walkers.LIMIT[quality] ?? 10;
    let n = 0;
    for (const w of this.list) {
      if (!show) { w.obj.visible = false; continue; }
      w.obj.position.z += dz + w.dir * w.speed * dt;
      if (w.obj.position.z > 10) w.obj.position.z = -60 - Math.random() * 30;
      // v135: people that are far away (or over the quality limit) are neither animated nor drawn: all of them have frustumCulled off, so they were drawn even when out of sight
      const z = w.obj.position.z;
      const near = z < 12 && z > -75 && n < limit;
      w.obj.visible = near;
      if (!near) continue;
      n++;
      w.mixer.update(dt);
      // keep the person on the spot (the clip walks away by itself) and facing the way we move him
      w.obj.rotation.y = (w.dir > 0 ? 0 : Math.PI) - w.yaw;
      w.model.position.x = 0; w.model.position.z = 0;
      w.obj.updateMatrixWorld(true);
      w.model.parent!.worldToLocal(w.hips.getWorldPosition(this.p));
      w.model.position.x = -this.p.x; w.model.position.z = -this.p.z;
    }
  }
}
