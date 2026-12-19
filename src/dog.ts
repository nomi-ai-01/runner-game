import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { C } from './config';

/**
 * A terrier that chases the runner during the 5 s after a stumble (the window in which a second hit ends the run).
 * Purely visual: it has no collision, never touches the score / coins / speed, and if its file fails to load the game just goes on without it.
 * Model: public/models/dog/Dog.glb (rigged, 21 joints; clips Idle / Look / Bark / Run - only Run is used). It faces +z, the runner runs towards -z.
 */
const NEAR = 1.2; // z of the dog's middle while chasing: right behind the runner's heels, low on screen
const FAR = 6.5; // behind the camera (z 5.4): out of sight
const HIDE_Z = 5.9; // beyond this the dog is not drawn
const SCALE = 1.5; // the dog is 0.71 m tall in the file, the runner about 2.3 m

export interface DogTarget {
  x: number;
  y: number; // runner height above the surface it stands on
  floorY: number; // surface height (0 on the ground, higher on a ramp / roof)
  hover: number; // > 0 while the jetpack is on
}

export class Dog {
  private root = new THREE.Group();
  private mixer?: THREE.AnimationMixer;
  private run?: THREE.AnimationAction;
  private headBones: { bone: THREE.Object3D; q: THREE.Quaternion }[] = [];
  private barkT = 0.3;
  /** called when the dog barks (set by the game: plays the bark sound) */
  onBark?: () => void;
  private idle?: THREE.AnimationAction;
  private loading = false;
  private x = 0;
  private y = 0;
  private z = FAR;

  constructor(scene: THREE.Object3D) {
    this.root.visible = false;
    scene.add(this.root);
  }

  get ready() {
    return !!this.mixer;
  }

  async load(url = 'models/dog/Dog.glb') {
    if (this.loading || this.mixer) return;
    this.loading = true;
    try {
      const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
      const model = gltf.scene;
      model.traverse((o: THREE.Object3D) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false; // skinned bounds come from the bind pose
      });
      for (const n of ['neck', 'head']) { const b = model.getObjectByName(n); if (b) this.headBones.push({ bone: b, q: b.quaternion.clone() }); } // v33: bind pose = looking straight ahead
      model.scale.setScalar(SCALE);
      model.rotation.y = Math.PI; // the file faces +z
      this.root.add(model);
      const mixer = new THREE.AnimationMixer(model);
      const clip = THREE.AnimationClip.findByName(gltf.animations, 'Run');
      if (!clip) throw new Error('Dog.glb has no Run clip');
      this.run = mixer.clipAction(clip);
      const idleClip = THREE.AnimationClip.findByName(gltf.animations, 'Idle');
      if (idleClip) this.idle = mixer.clipAction(idleClip);
      this.run.play();
      this.mixer = mixer;
    } catch (e) {
      console.warn('[Dog] not loaded, the game goes on without it', e);
      this.loading = false;
    }
  }

  /** Menu: the dog sits beside the runner (Idle clip). */
  menu(dt: number) {
    if (!this.mixer || !this.idle) return;
    if (!this.idle.isRunning()) { this.mixer.stopAllAction(); this.idle.play(); }
    this.root.visible = true;
    this.root.position.set(0.95, C.FLOOR_Y, 0.35);
    this.root.rotation.y = Math.PI - 0.5;
    this.mixer.update(dt);
  }

  /** Not running (menu, game over, revive): the dog is gone. */
  reset() {
    this.z = FAR;
    this.root.visible = false;
  }

  /** `chasing` = the stumble window is on. Only called while the game is running and not paused. */
  update(dt: number, speed: number, p: DogTarget, chasing: boolean) {
    if (!this.mixer || !this.run) return;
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
    if (!this.run.isRunning()) { this.mixer.stopAllAction(); this.run.play(); }
    this.run.timeScale = THREE.MathUtils.clamp(speed / 12, 0.8, 1.6);
    this.mixer.update(dt);
    for (const h of this.headBones) h.bone.quaternion.copy(h.q); // the run clip tilts the head up / back: keep it straight, snout forward
    if (want === NEAR && this.z < 3.5) {
      this.barkT -= dt;
      if (this.barkT <= 0) { this.onBark?.(); this.barkT = 0.9 + Math.random() * 0.6; }
    } else this.barkT = Math.min(this.barkT, 0.25);
  }
}
