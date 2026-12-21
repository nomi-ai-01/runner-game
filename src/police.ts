import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { C } from './config';

/** Police officer: stands in the menu, chases during the stumble window. Visual only. */
export class Police {
  private root = new THREE.Group();
  private mixer?: THREE.AnimationMixer;
  private idle?: THREE.AnimationAction;
  private run?: THREE.AnimationAction;
  private ring: THREE.Mesh;
  private z = 7;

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
      const loader = new FBXLoader();
      const [model, runFile] = await Promise.all([loader.loadAsync('models/police/Police.fbx'), loader.loadAsync('models/shared/Run.fbx')]);
      const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
      model.scale.multiplyScalar(2.15 / size.y);
      const bare = (n: string) => n.replace(/^mixamorig\d*/, '');
      const bones = new Map<string, string>();
      model.traverse((o) => {
        if ((o as THREE.Bone).isBone) bones.set(bare(o.name), o.name);
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false;
      });
      // retarget the shared run clip: rotations only, matched by bone name
      const clip = runFile.animations[0].clone();
      clip.tracks = clip.tracks.filter((t) => {
        const [node, prop] = t.name.split('.');
        const to = bones.get(bare(node));
        if (!to || prop !== 'quaternion') return false;
        t.name = `${to}.quaternion`;
        return true;
      });
      this.mixer = new THREE.AnimationMixer(model);
      this.idle = this.mixer.clipAction(model.animations[0]);
      this.run = this.mixer.clipAction(clip);
      this.root.add(model);
    } catch (e) {
      console.warn('[Police] not loaded', e);
    }
  }

  private play(a?: THREE.AnimationAction) {
    if (!a || a.isRunning()) return;
    this.mixer!.stopAllAction();
    a.play();
  }

  menu(dt: number) {
    this.ring.visible = true;
    if (!this.mixer) return;
    this.play(this.idle);
    this.root.visible = true;
    this.root.position.set(1.15, C.FLOOR_Y, -1.7);
    this.root.rotation.y = -0.25;
    this.mixer.update(dt);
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
    this.root.visible = !!this.mixer && this.z < 5.2;
    if (!this.root.visible) return;
    this.play(this.run);
    this.root.position.set(x - 0.9, C.FLOOR_Y, this.z);
    this.root.rotation.y = Math.PI;
    this.mixer!.update(dt);
  }
}
