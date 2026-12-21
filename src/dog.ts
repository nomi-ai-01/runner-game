import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { C } from './config';
import { dogSkin, type DogSkin } from './dogSkins';

/**
 * A terrier that chases the runner during the 5 s after a stumble (the window in which a second hit ends the run).
 * Purely visual: it has no collision, never touches the score / coins / speed, and if its file fails to load the game just goes on without it.
 * Model: public/models/dog/Dog.glb (rigged, 21 joints; clips Idle / Look / Bark / Run - only Run is used). It faces +z, the runner runs towards -z.
 */
const NEAR = 1.2; // z of the dog's middle while chasing: right behind the runner's heels, low on screen
const FAR = 6.5; // behind the camera (z 5.4): out of sight
const HIDE_Z = 5.9; // beyond this the dog is not drawn

export interface DogTarget {
  x: number;
  y: number; // runner height above the surface it stands on
  floorY: number; // surface height (0 on the ground, higher on a ramp / roof)
  hover: number; // > 0 while the jetpack is on
}

interface Rig {
  skin: DogSkin;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  run: THREE.AnimationAction;
  idle?: THREE.AnimationAction;
  /** neck / head / jaw tracks of the Bark clip, laid over the run clip while the dog barks (legs keep running) */
  bark: { bone: THREE.Object3D; at: THREE.Interpolant }[];
  barkDur: number;
  headBones: { bone: THREE.Object3D; q: THREE.Quaternion }[];
}

export class Dog {
  private root = new THREE.Group();
  private rigs = new Map<string, Rig>(); // every skin that was loaded stays here, so switching skins is instant the second time
  private rig?: Rig;
  private wantId = 'terrier';
  private loading = new Map<string, Promise<void>>(); // one download per skin
  private barkPlay = -1; // seconds into the bark, -1 = not barking
  private barkT = 0.3;
  /** called when the dog barks (set by the game: plays the bark sound) */
  onBark?: () => void;
  private x = 0;
  private y = 0;
  private z = FAR;
  private shadow: THREE.Mesh;

  constructor(scene: THREE.Object3D) {
    this.root.visible = false;
    scene.add(this.root);
    // v149: a soft contact shadow under the dog (it used to look like it floated over the rails)
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d')!;
    const g = x.createRadialGradient(32, 32, 2, 32, 32, 31);
    g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.6, 'rgba(0,0,0,0.28)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.7), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 1;
    this.root.add(this.shadow);
  }

  get ready() {
    return !!this.rig;
  }

  /** v150: choose the skin (Shop > DOGS). The first time a skin is used its file is downloaded; if that fails the dog that is already there stays. */
  setSkin(id: string) {
    this.wantId = dogSkin(id).id;
    const have = this.rigs.get(this.wantId);
    if (have) this.activate(have);
    else void this.load(this.wantId);
  }

  private activate(r: Rig) {
    if (this.rig === r) return;
    if (this.rig) { this.rig.model.visible = false; this.rig.mixer.stopAllAction(); }
    this.rig = r;
    r.model.visible = true;
    r.run.reset().play();
  }

  async load(id = this.wantId) {
    const skin = dogSkin(id);
    if (this.rigs.has(skin.id)) { if (this.wantId === skin.id) this.activate(this.rigs.get(skin.id)!); return; }
    let job = this.loading.get(skin.id);
    if (!job) {
      job = this.fetchRig(skin).finally(() => this.loading.delete(skin.id));
      this.loading.set(skin.id, job);
    }
    await job;
  }

  private async fetchRig(skin: DogSkin) {
    try {
      const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(skin.file);
      const model = gltf.scene;
      model.traverse((o: THREE.Object3D) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false; // skinned bounds come from the bind pose
      });
      const headBones: Rig['headBones'] = [];
      for (const n of skin.head) { const b = model.getObjectByName(n); if (b) headBones.push({ bone: b, q: b.quaternion.clone() }); } // v33: bind pose = looking straight ahead
      model.scale.setScalar(skin.scale);
      model.rotation.y = Math.PI; // the files face +z
      model.visible = false;
      this.root.add(model);
      const mixer = new THREE.AnimationMixer(model);
      const clip = THREE.AnimationClip.findByName(gltf.animations, 'Run');
      if (!clip) throw new Error(`${skin.file} has no Run clip`);
      const run = mixer.clipAction(clip);
      const idleClip = THREE.AnimationClip.findByName(gltf.animations, 'Idle');
      const barkClip = THREE.AnimationClip.findByName(gltf.animations, 'Bark');
      const bark: Rig['bark'] = [];
      for (const t of barkClip?.tracks ?? []) {
        const [name, prop] = t.name.split('.');
        const bone = model.getObjectByName(name);
        if (bone && prop === 'quaternion' && /neck|head|jaw|mouth/i.test(name)) {
          bark.push({ bone, at: (t as THREE.KeyframeTrack & { createInterpolant(): THREE.Interpolant }).createInterpolant() });
        }
      }
      const rig: Rig = { bark, barkDur: barkClip?.duration ?? 0, skin, model, mixer, run, idle: idleClip ? mixer.clipAction(idleClip) : undefined, headBones };
      this.rigs.set(skin.id, rig);
      if (this.wantId === skin.id || !this.rig) this.activate(rig);
    } catch (e) {
      console.warn('[Dog] not loaded, the game goes on without it', e);
    }
  }

  /** v150: a still picture of a skin for the shop card: loads the skin (if needed), draws it once with `render` (the game's preview renderer) and returns the picture. */
  async previewUrl(id: string, render: (o: THREE.Object3D) => string | null): Promise<string | null> {
    const skin = dogSkin(id);
    if (!this.rigs.has(skin.id)) await this.load(skin.id);
    const rig = this.rigs.get(skin.id);
    if (!rig) return null;
    const was = rig.model.visible;
    rig.model.visible = true;
    const clone = cloneSkinned(rig.model); // a skinned model has to be cloned with its skeleton
    rig.model.visible = was;
    clone.userData.noClone = true; // previewOf must not clone it again (a plain clone would share the original skeleton)
    clone.rotation.y = Math.PI * 0.5; // side / three-quarter view
    clone.userData.zoom = 0.6; // a dog is thin: move the camera closer
    return render(clone);
  }

  /** Menu: the dog sits beside the runner (Idle clip). */
  menu(dt: number) {
    const r = this.rig;
    if (!r || !r.idle) return;
    if (!r.idle.isRunning()) { r.mixer.stopAllAction(); r.idle.play(); }
    this.root.visible = true;
    this.root.position.set(0.95, C.FLOOR_Y, 0.35);
    this.root.rotation.y = Math.PI - 0.5;
    r.mixer.update(dt);
  }

  /** Not running (menu, game over, revive): the dog is gone. */
  reset() {
    this.z = FAR;
    this.barkPlay = -1;
    this.root.visible = false;
  }

  /** `chasing` = the stumble window is on. Only called while the game is running and not paused. */
  update(dt: number, speed: number, p: DogTarget, chasing: boolean) {
    const r = this.rig;
    if (!r) return;
    const onGround = p.floorY < 0.05 && p.hover <= 0; // on a ramp / roof / with the jetpack the dog drops back instead of floating
    const want = chasing && onGround ? NEAR : FAR;
    if (!this.root.visible) {
      if (want === FAR) return;
      this.root.visible = true; // it runs in from behind the camera
      this.x = p.x;
      this.y = 0;
      this.z = FAR;
    }
    this.z += (want - this.z) * (1 - Math.exp(-dt * 5));
    this.x += (p.x - this.x) * (1 - Math.exp(-dt * 9));
    this.y += ((onGround ? p.y : 0) - this.y) * (1 - Math.exp(-dt * 25)); // follows the runner's jumps
    if (want === FAR && this.z > HIDE_Z) {
      this.root.visible = false;
      return;
    }
    this.root.position.set(this.x, C.FLOOR_Y + this.y, this.z);
    this.root.rotation.y = 0;
    this.shadow.position.y = -this.y + 0.03; // stays on the ground when the dog hops with the runner
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(1 - this.y * 0.8, 0.3, 1);
    if (!r.run.isRunning()) { r.mixer.stopAllAction(); r.run.play(); }
    r.run.timeScale = THREE.MathUtils.clamp(speed / 12, 0.8, 1.6);
    r.mixer.update(dt);
    for (const h of r.headBones) h.bone.quaternion.copy(h.q); // the run clip tilts the head up / back: keep it straight, snout forward
    if (want === NEAR && this.z < 3.5) {
      this.barkT -= dt;
      if (this.barkT <= 0) { this.onBark?.(); this.barkPlay = 0; this.barkT = 0.9 + Math.random() * 0.6; }
    } else this.barkT = Math.min(this.barkT, 0.25);
    if (this.barkPlay >= 0) {
      for (const b of r.bark) b.bone.quaternion.fromArray(b.at.evaluate(this.barkPlay) as unknown as number[]);
      this.barkPlay += dt;
      if (this.barkPlay > r.barkDur) this.barkPlay = -1;
    }
  }
}
