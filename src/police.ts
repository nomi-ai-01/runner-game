import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { C } from './config';

/** Police officer: stands in the menu, chases during the stumble window. Visual only. */
export class Police {
  private root = new THREE.Group();
  private bones = new Map<string, THREE.Object3D>();
  private ready = false;
  private t = 0;
  private ring: THREE.Mesh;
  private z = 7;
  private runStep?: (dt: number) => void;

  /** Hero wali Mixamo Run animation police ke skeleton par lagao (world-space rotation copy). */
  private async loadRun(model: THREE.Object3D) {
    const src = await new FBXLoader().loadAsync('models/shared/Run.fbx');
    const clean = (n: string) => n.replace(/^mixamorig\d*:?/, '');
    src.updateMatrixWorld(true);
    model.updateMatrixWorld(true);
    const from = new Map<string, THREE.Object3D>();
    src.traverse((o) => { if (!from.has(clean(o.name))) from.set(clean(o.name), o); });
    const map: { t: THREE.Object3D; s: THREE.Object3D; offset: THREE.Quaternion }[] = [];
    model.traverse((t) => {
      const s = (t as THREE.Bone).isBone ? from.get(clean(t.name)) : undefined;
      if (s) map.push({ t, s, offset: s.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(t.getWorldQuaternion(new THREE.Quaternion())) });
    });
    const mixer = new THREE.AnimationMixer(src);
    mixer.clipAction(src.animations[0]).play();
    const q = new THREE.Quaternion(), pq = new THREE.Quaternion(), mq = new THREE.Quaternion();
    this.runStep = (dt) => {
      mixer.update(dt);
      src.updateMatrixWorld(true);
      model.updateWorldMatrix(true, false);
      model.getWorldQuaternion(mq);
      const home = this.homeQ;
      // traverse order: parent pehle, is liye parent ki rotation hamesha taza hoti hai
      for (const { t, s, offset } of map) {
        s.getWorldQuaternion(q).multiply(offset).premultiply(home.clone().invert()).premultiply(mq);
        t.parent!.updateWorldMatrix(true, false);
        t.quaternion.copy(t.parent!.getWorldQuaternion(pq).invert().multiply(q));
      }
    };
  }
  private homeQ = new THREE.Quaternion();

  constructor(scene: THREE.Object3D) {
    this.root.visible = false;
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.05, 8, 64), new THREE.MeshBasicMaterial({ color: 0x4fd8ff }));
    this.ring.rotation.x = Math.PI / 2;
    this.ring.position.y = C.FLOOR_Y + 0.04;
    scene.add(this.root, this.ring);
    void this.load();
  }

  private async load() {
    try {
      // v163: the railway police officer (own skeleton, T-pose bind, all bone rotations zero); animated here in code
      const model = (await new GLTFLoader().loadAsync('models/police/Police.glb')).scene;
      model.scale.setScalar(2.15);
      model.traverse((o) => {
        if ((o as THREE.Bone).isBone) this.bones.set(o.name.replace(/^mixamorig/, ''), o);
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false;
      });
      this.root.add(model);
      this.homeQ.copy(model.getWorldQuaternion(new THREE.Quaternion()));
      this.ready = true;
      await this.loadRun(model);
    } catch (e) {
      console.warn('[Police] not loaded', e);
    }
  }

  private pose(dt: number, run: boolean) {
    if (run && this.runStep) { this.runStep(dt); return; }
    this.t += dt * (run ? 11 : 2);
    const set = (n: string, x = 0, y = 0, z = 0) => this.bones.get(n)?.rotation.set(x, y, z);
    for (const [side, s] of [['Left', 1], ['Right', -1]] as const) {
      const sw = Math.sin(this.t) * s;
      set(`${side}Arm`, run ? 0.8 * sw : 0, 0, -1.38 * s);
      set(`${side}ForeArm`, 0, -s * (run ? 1.4 : 0.15), 0);
      set(`${side}UpLeg`, run ? -0.75 * sw : 0);
      set(`${side}Leg`, run ? 0.25 + 1.25 * Math.max(0, Math.cos(this.t) * s) : 0);
    }
    set('Spine', run ? 0.18 : 0);
    set('Spine2', run ? 0 : Math.sin(this.t) * 0.02);
    set('Head', 0, run ? 0 : Math.sin(this.t * 0.4) * 0.15);
  }

  menu(dt: number) {
    this.ring.visible = true;
    if (!this.ready) return;
    this.root.visible = true;
    this.root.position.set(1.15, C.FLOOR_Y, -1.7);
    this.root.rotation.y = -0.25;
    this.pose(dt, false);
  }

  hide() {
    this.root.visible = false;
    this.ring.visible = false;
    this.z = 7;
  }

  chase(dt: number, x: number, onGround: boolean, chasing: boolean) {
    this.ring.visible = false;
    const want = chasing && onGround ? 2.4 : 7; // v153: closer, so head and body are on screen
    this.z += (want - this.z) * (1 - Math.exp(-dt * 4));
    this.root.visible = this.ready && this.z < 5.2;
    if (!this.root.visible) return;
    this.root.position.set(x - 0.7, C.FLOOR_Y, this.z);
    this.root.rotation.y = Math.PI;
    this.pose(dt, true);
  }
}
