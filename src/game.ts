import { dogView } from './dogView';
import { initShowroom, DOG_POWER } from './showroom';
import { initPremium, recordRun, addDogHouse, showOverDog } from './premium';
import { makeChakraPlatform } from './chakraPlatform';
import { PlayDecal } from './playDecal';
import { DOG_SKINS, dogSkin } from './dogSkins';
import { FACES } from './faceData';
import { makeOwnerStage, OLD_STAGE } from './ownerStage';
import { renderOffers, type Boost } from './offers';
import { bumpQuests, renderQuests } from './quests';
import { setLanguage } from './i18n';
import * as THREE from 'three';
import { C } from './config';
import type { Assets } from './assets';
import { World } from './world';
import { Spawner, SKY_COUNT, SKY_GAP } from './spawner';
import type { Obstacle, PowerType } from './spawner';
import { Player, CHARACTERS } from './player';
import { Dog } from './dog';
import { Police } from './police';
import { SetPieces } from './setpieces';
import { audio } from './audio';
import { playClap } from './heroMusic';
import { BOARDS, boardDef } from './boards';
import { BIKES, bikeDef } from './bikes';
import { Walkers } from './walkers';
import { HeroStage } from './heroStage';
import { loadSave, writeSave, resetProgress, migrateChars, migrateBoards, migrateBikes, type RideId, type GraphicsQuality, type MissionKind } from './save';
import { ECON, DIA_ICON, coin, gold, fmt } from './economy';
import { claimFx } from './claim';
import { loadCityAssets } from './assets';
import { newMissionSet, missionText, multiplierFor, superBoxReward, DAILY_REWARDS } from './missions';


type State = 'menu' | 'run' | 'dead';

const $ = (id: string) => document.getElementById(id) as HTMLElement;

const JET_HEIGHT = 19; // v34 (was 15.5): higher flight // jetpack flight height: above the footbridges (deck 12.8 m, railings up to 13.9 m) and their pillars

const BOARD_FALLBACK_SVG = '<svg viewBox="0 0 64 40"><ellipse cx="32" cy="34" rx="22" ry="3" fill="#0006"/><path d="M6 22c6-8 46-8 52 0-6 8-46 8-52 0z" fill="#3b6fe0" stroke="#cfe6ff" stroke-width="2"/><ellipse cx="32" cy="20" rx="20" ry="4" fill="#7fe3ff"/></svg>';


// v59: crisp vector stat icons (glossy, no pixels to blur)
const SV = (body: string) => `<svg class="hi" viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="gy" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3a0"/><stop offset=".5" stop-color="#ffc21f"/><stop offset="1" stop-color="#e07a00"/></linearGradient><linearGradient id="gr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff7a7a"/><stop offset="1" stop-color="#c4101f"/></linearGradient><linearGradient id="gb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fd3ff"/><stop offset="1" stop-color="#1c63e0"/></linearGradient></defs>${body}</svg>`;
const HERO_ICONS = ['Energy', 'Magnet', 'Rocket', 'XP'].map((n) => `<img class="hi" src="ui/op/T_OPI_${n}.webp" alt="">`); // v84: the game's 3D icons

export class Game {
  private renderer: THREE.WebGLRenderer;
  private heroStage = new HeroStage();

  /** people on the pavements: New City only, and not on the Heroes page */
  private walk(dt: number, dz: number) {
    (this.walkers ??= new Walkers(this.scene)).update(dt, dz, this.spawner.cityMode && (this.state !== 'menu' || this.menuTab !== 'characters'), this.save.quality);
  }
  private walkers?: Walkers;
  private sparks: THREE.Sprite[] = [];
  private sparkN = 0;

  /** A tiny gold flash where a coin was taken; 6 sprites are reused, drawn by code (no download). */
  private sparkle() {
    if (!this.sparks.length) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const x = c.getContext('2d')!;
      x.fillStyle = '#fff3a0';
      x.beginPath();
      for (let i = 0; i < 8; i++) { const r = i % 2 ? 7 : 30; x.lineTo(32 + r * Math.cos(i * Math.PI / 4), 32 + r * Math.sin(i * Math.PI / 4)); }
      x.fill();
      const map = new THREE.CanvasTexture(c);
      for (let i = 0; i < 6; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        s.visible = false;
        this.scene.add(s);
        this.sparks.push(s);
      }
    }
    const s = this.sparks[this.sparkN++ % this.sparks.length];
    s.position.set(this.player.x + (Math.random() - 0.5) * 0.8, this.player.y + 1 + Math.random() * 0.6, -0.3);
    s.visible = true;
    const t0 = performance.now();
    const step = () => {
      const k = (performance.now() - t0) / 250;
      s.visible = k < 1;
      s.scale.setScalar(0.3 + k * 0.6);
      s.material.opacity = 1 - k;
      if (k < 1) requestAnimationFrame(step);
    };
    step();
  }
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private world: World;
  private spawner: Spawner;
  private player: Player;
  private dog: Dog;
  private police: Police;
  private podium!: THREE.Group;
  /** v62: the real 3D stage replaces the plain cylinders of the Heroes podium (same size: top face at local 0.4). Called once the stage has loaded. */
  get heroSpinRoot(): THREE.Object3D { return this.player.root; }
  useStage() {
    if (!this.podium) return;
    this.podium.clear();
    this.podium.add(OLD_STAGE ? makeChakraPlatform() : makeOwnerStage()); // v67: the owner's own stage file (fallback: the Chakra podium)
  }
  // v66: the Chakra platform (CC-BY, consciousfractal, see CREDITS.md): a 3D pedestal with the model's top view baked into a crisp texture
  private chakra = makeChakraPlatform();
  private playDecal = new PlayDecal(); // v149: PLAY lies flat on the chakra (3D), #playBtn is only the invisible tap area
  /** v138: Lucky Spin: while the wheel runs the chakra angle comes from here (null = idle turning); spinCam = look down at the wheel */
  spinAngle: number | null = null;
  spinCam = false;
  private chakraH = 0.4 * 0.62; // pedestal height on the home screen (top face at local 0.4, scaled 0.72)
  private menuRing = new THREE.Group(); // v62: glowing ring on the rails; the hero stands exactly in its centre
  private sets: SetPieces;
  private clock = new THREE.Clock();
  private loopStarted = false;
  private contextLost = false;
  private pr = 1;
  private invuln = 0;
  private stumbleT = 0;
  private bonusScore = 0; // coin meter inaam
  private coinMilestone = 0;
  private distAcc = 0;
  private toastTimer = 0;
  private resuming = false;
  private dailyDay = 0;
  private reviveCount = 0; // is run mein kitni baar revive hua
  private coinsBanked = 0; // is run ke kitne coins save mein pehle hi jama ho chuke
  private hitSlowT = 0; // after scraping the side of a train the runner is slowed down for a moment
  private stepT = 0;
  private camY = 0; // smoothed height of the runner: the camera rises with him on ramps / roofs
  private buf: 'jump' | 'slide' | null = null;
  private bufT = 0;
  private tmpPos = new THREE.Vector3();
  private tmpLook = new THREE.Vector3();
  private skyDome: THREE.Mesh;

  private state: State = 'menu';
  private paused = false;
  private dist = 0;
  private speed = 0;
  private elapsed = 0;
  private coinsRun = 0;
  private x2Coins = false; // shop offer, this run only
  private pendingBoost = '';
  private lastMeter = 0;
  private sun!: THREE.DirectionalLight; // v85: tinted warmer on the New City map
  private hemi!: THREE.HemisphereLight;
  private menuTab = 'play'; // which menu panel is open: decides where the runner stands on the screen
  private goldRun = 0; // gold bars picked up in this run (shown in the HUD)
  private score = 0;
  private save = loadSave();
  private readonly weeklyDoubleCoins = Math.floor(Date.now() / 604800000) % 2 === 0;
  private shake = 0;
  private camBase = 0;
  private kmShown = 0;
  private skyFall = false; // protected from the end of the jetpack until safely down
  private deadT = 0;
  private viewCleared = false; // v136: the Game Over view is cleared once per death
  private newBestRun = false;
  private hudT = 0;
  private camHigh = false; // jetpack: the camera follows the runner up to the flight height
  private camPos = new THREE.Vector3(1.2, 1.6, 4.2);
  private camLook = new THREE.Vector3(0, 1.0, 0);

  constructor(private host: HTMLElement, private assets: Assets) {
    if (migrateChars(this.save, CHARACTERS.map((c) => c.id))) writeSave(this.save); // v22: new character ids, K-Star removed
    if (migrateBoards(this.save, BOARDS.map((b) => b.id))) writeSave(this.save); // hoverboards are bought one by one
    if (migrateBikes(this.save, BIKES.map((b) => b.id))) writeSave(this.save); // v62: so are the motorbikes
    if (this.save.missions.length === 0) { this.save.missions = newMissionSet(this.save.missionSet); writeSave(this.save); }
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.pr = Math.min(window.devicePixelRatio || 1, 2); // v130: never above 2 (sharp, and 2.5 x costs 56 % more pixels)
    this.renderer.setPixelRatio(this.pr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = false; // real-time shadows were the biggest slowdown; the player keeps a blob shadow
    host.appendChild(this.renderer.domElement);

    // sharper textures at grazing angles (tracks, ground, buildings)
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    for (const t of Object.values(assets)) if (t instanceof THREE.Texture) t.anisotropy = maxAniso;

    const sky = new THREE.Color(0xc4e2ff);
    this.scene.background = new THREE.Color(0x70b8f4);
    this.skyDome = this.makeSkyDome();
    this.scene.add(this.skyDome);
    this.scene.fog = new THREE.Fog(sky, 85, 175);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xd8c8a8, 2.7);
    this.scene.add(this.hemi, new THREE.AmbientLight(0xffffff, 1.1));
    const sun = new THREE.DirectionalLight(0xfff0d0, 4.0);
    this.sun = sun;
    sun.position.set(-10, 18, -17);
    sun.target.position.set(0, 0, -25);
    this.scene.add(sun, sun.target);

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 195);
    this.world = new World(assets);
    this.scene.add(this.world.root);
    this.spawner = new Spawner(this.scene, assets);
    this.spawner.setEquippedRide(this.save.equippedRide);
    this.spawner.onHorn = (x) => { if (Math.abs(x - this.player.x) < 1) audio.horn(); };
    this.spawner.onPoliceSiren = () => audio.policeSiren();
    this.spawner.onAmbulanceSiren = () => audio.ambulanceSiren();
    this.player = new Player(assets);
    this.player.addTo(this.scene);
    this.sets = new SetPieces(this.scene, assets, this.world);
    this.sets.coin = (x, y, z) => this.spawner.addBonusCoin(x, y, z);
    this.sets.ambient = { count: () => this.spawner.ambientCount(), block: (on) => { this.spawner.ambientBlocked = on; } };
    this.dog = new Dog(this.scene);
    this.police = new Police(this.scene);
    this.chakra.scale.setScalar(0.62);
    this.chakra.visible = false;
    this.scene.add(this.chakra);
    this.scene.add(this.playDecal.mesh);
    {
      const ringMat = new THREE.MeshBasicMaterial({ color: 0x4fd8ff, transparent: true, opacity: 0.95 });
      const outer = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.06, 10, 72), ringMat); outer.rotation.x = Math.PI / 2;
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1.05, 64), new THREE.MeshBasicMaterial({ color: 0x1b8cff, transparent: true, opacity: 0.22, depthWrite: false })); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.002;
      const inner = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.025, 8, 64), new THREE.MeshBasicMaterial({ color: 0xbff3ff, transparent: true, opacity: 0.7 })); inner.rotation.x = Math.PI / 2;
      this.menuRing.add(outer, disc, inner);
      this.menuRing.visible = false;
      this.scene.add(this.menuRing);
    }
    {
      const pod = new THREE.Group();
      const M = (c: number, e = 0) => new THREE.MeshLambertMaterial({ color: c, emissive: e });
      const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; pod.add(m); return m; };
      add(new THREE.CylinderGeometry(1.32, 1.4, 0.62, 64), M(0x0a1f5c, 0x040d2a), -0.13); // dark blue body, sunk to the sleepers
      add(new THREE.CylinderGeometry(1.2, 1.3, 0.16, 64), M(0x1d56d8, 0x0a2a78), 0.26); // lighter step
      const rim = add(new THREE.TorusGeometry(1.2, 0.055, 12, 96), M(0xffc83a, 0x7a4c00), 0.34); rim.rotation.x = Math.PI / 2; // gold rim
      add(new THREE.CylinderGeometry(1.14, 1.14, 0.06, 64), M(0x2d86ff, 0x0f4fb8), 0.37); // glossy top
      const glow = add(new THREE.TorusGeometry(0.98, 0.04, 12, 96), new THREE.MeshBasicMaterial({ color: 0x8ff2ff }), 0.41); glow.rotation.x = Math.PI / 2; // cyan ring
      const glow2 = add(new THREE.TorusGeometry(1.28, 0.03, 12, 96), new THREE.MeshBasicMaterial({ color: 0x4fd8ff, transparent: true, opacity: 0.8 }), 0.1); glow2.rotation.x = Math.PI / 2;
      pod.position.y = 0.5 - 0.4 * 0.58; // the top face (local 0.4, scaled 0.58) sits at 0.5 where the runner stands
      pod.visible = false;
      pod.scale.setScalar(0.58);
      this.podium = pod;
      this.scene.add(pod);
    }
    this.dog.onBark = () => audio.bark();
    this.dog.setSkin(this.save.ownedDogs.includes(this.save.dog) ? this.save.dog : 'terrier'); // optional: if the file is missing the game simply has no dog

    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    this.renderer.domElement.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.contextLost = true;
      if (this.state === 'run' && !this.paused) this.setPaused(true);
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.refreshGpu();
      this.resize();
      this.clock.start();
    });
    try { if (!localStorage.getItem('trackoo_hq35')) { this.save.quality = 'high'; writeSave(this.save); localStorage.setItem('trackoo_hq35', '1'); } } catch { /* private mode */ } // v35: everybody starts on High once; the Settings page can still change it
    // v79: once, pick the graphics level from what the phone has; Settings can change it afterwards
    try {
      if (!localStorage.getItem('trackoo_auto79')) {
        const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
        const cores = navigator.hardwareConcurrency || 4;
        this.save.quality = mem <= 2 || (mem <= 3 && cores <= 4) ? 'low' : mem <= 4 ? 'medium' : 'high';
        writeSave(this.save);
        localStorage.setItem('trackoo_auto79', '1');
      }
    } catch { /* private mode */ }
    this.applyQuality(this.save.quality);
    audio.setMuted(!this.save.soundEnabled);
    audio.setMusicEnabled(this.save.musicEnabled);
    this.resize();
    this.bindInput();
    this.bindUi();
    setTimeout(initPremium, 0);
    initShowroom({ boards: () => this.assets.boards, peek: async (id) => {
      if (id === 'city') await loadCityAssets(this.assets).catch(() => {});
      if (!document.body.classList.contains('peek')) return; // closed while loading
      this.world.setMap(id); this.sets?.setCity(id === 'city'); }, unpeek: () => this.refreshMenu() });
    addDogHouse(() => this.save.dog, () => audio.bark()); // after the side buttons exist
    // the phone's tab switcher / recent apps does not always hide the page: stop all sound when it loses focus
    const quiet = () => { if (this.state === 'run' && !this.paused) this.setPaused(true); audio.suspend(); };
    const wake = () => { if (!document.hidden && !this.paused) audio.resume(); };
    window.addEventListener('blur', quiet);
    window.addEventListener('pagehide', quiet);
    document.addEventListener('freeze', quiet);
    window.addEventListener('focus', wake);
    window.addEventListener('pointerdown', wake);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.state === 'run' && !this.paused) this.setPaused(true);
        audio.suspend();
      } else {
        this.refreshGpu();
        this.resize();
        this.clock.start();
        if (!this.paused) audio.resume();
      }
    });
  }

  /** After the phone's browser was in the background: ask three.js to re-upload everything (guards against black coins / props). */
  private refreshGpu() {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if ((m as THREE.InstancedMesh).isInstancedMesh) {
        const im = m as THREE.InstancedMesh;
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) mat.needsUpdate = true;
    });
  }

  async init() {
    this.spawner.reset();
    this.refreshMenu();
    this.setReady(false);
    // the menu opens right away; the character appears as soon as its files arrive
    $('charName').textContent = 'Loading...';
    this.playerLoad = this.player.load(this.save.char ?? 'sumilee').catch((err) => { console.warn('[Player] saved hero not available, using Sumilee', err); return this.player.load('sumilee'); }).then(() => {
      this.showCharName();
      this.refreshMenu();
    });
    await this.playerLoad;
  }
  private playerLoad: Promise<void> = Promise.resolve();

  private ready = false;
  private setReady(r: boolean) {
    this.ready = r;
    const b = $('playBtn');
    b.textContent = r ? 'PLAY' : 'LOADING...';
    b.classList.toggle('wait', !r);
    if (r) this.refreshPlayBtn();
  }

  /** The second loading stage (trains, power-ups) is done: build the materials once, then PLAY opens. */
  async onAssetsReady() {
    await this.playerLoad;
    this.spawner.prewarm();
    if (this.menuTab === 'shop') this.refreshPreviews();
    this.renderer.compile(this.scene, this.camera);
    this.spawner.menuScene(); // the warm-up trains (some stood beside the tracks) are replaced by a tidy row
    this.setReady(true);
    if (!document.getElementById('menu')?.classList.contains('panel-open')) this.checkDailyReward(); // v119: never cover a sub-page (Rewards page still offers it)
  }

  run() {
    if (this.loopStarted) return;
    this.loopStarted = true;
    this.clock.start();
    // v130: ?fps=1 shows a small FPS / draw-call overlay (for checking a real phone)
    let fpsEl: HTMLDivElement | null = null;
    let fpsN = 0, fpsT = 0;
    if (/[?&]fps=1/.test(location.search)) {
      fpsEl = document.createElement('div');
      fpsEl.id = 'fpsOverlay';
      fpsEl.style.cssText = 'position:fixed;left:6px;bottom:34px;z-index:99999;padding:3px 8px;border-radius:8px;background:rgba(5,13,36,.85);border:1px solid #ffd76a;color:#ffd76a;font-size:12px;line-height:1.3;font-weight:700;pointer-events:none;white-space:pre';
      document.body.appendChild(fpsEl);
    }
    const loop = () => {
      requestAnimationFrame(loop);
      const raw = this.clock.getDelta();
      const dt = THREE.MathUtils.clamp(raw, 0, 0.05);
      if (this.contextLost || this.renderer.getContext().isContextLost()) return;
      // v174: at high speed (2x star) one slow frame could move 2-4 m and skip past the ramp top, so the runner fell into the train.
      // The run is now updated in small steps: never more than 0.8 m at a time.
      const steps = this.state === 'run' && !this.paused ? Math.max(1, Math.ceil((this.speed * dt) / 0.8)) : 1;
      for (let i = 0; i < steps; i++) this.update(dt / steps);
      this.updateRatio(raw);
      if (this.state === 'menu' && this.menuTab === 'characters') this.heroStage.render(this.renderer, this.scene, this.camera, this.player.root, this.podium, (this.player as unknown as { shadow?: THREE.Object3D }).shadow, C.VISUAL_H);
      else this.renderer.render(this.scene, this.camera);
      this.grabFace();
      if (fpsEl) {
        fpsN++; fpsT += raw;
        if (fpsT >= 0.5) {
          const r = this.renderer.info.render;
          fpsEl.textContent = `${Math.round(fpsN / fpsT)} FPS  ${this.state}\n${r.calls} calls  ${Math.round(r.triangles / 1000)}k tri  x${this.pr.toFixed(2)}`;
          fpsN = 0; fpsT = 0;
        }
      }
    };
    loop();
  }

  // -------------------------------------------------------------- setup

  private makeSkyDome() {
    const geometry = new THREE.SphereGeometry(190, 24, 12);
    const positions = geometry.getAttribute('position');
    const colors: number[] = [];
    const horizon = new THREE.Color(0xd8edff);
    const zenith = new THREE.Color(0x2587e8);
    const c = new THREE.Color();
    for (let i = 0; i < positions.count; i++) {
      const y = THREE.MathUtils.clamp((positions.getY(i) / 190 + 0.08) / 1.08, 0, 1);
      c.copy(horizon).lerp(zenith, y * y * (3 - 2 * y));
      colors.push(c.r, c.g, c.b);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, depthTest: false });
    const dome = new THREE.Mesh(geometry, material);
    dome.frustumCulled = false;
    dome.renderOrder = -1000;
    return dome;
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth || window.innerWidth);
    const h = Math.max(1, this.host.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 1 ? 61 : 52; // v34: a tighter picture (was 68 / 55): less empty ground at the sides
    this.camera.updateProjectionMatrix();
  }

  private bindInput() {
    window.addEventListener('keydown', (e) => {
      audio.unlock();
      if (e.repeat) return;
      switch (e.code) {
        case 'ArrowLeft':
        case 'KeyA':
          this.act('left');
          break;
        case 'ArrowRight':
        case 'KeyD':
          this.act('right');
          break;
        case 'ArrowUp':
        case 'KeyW':
        case 'Space':
          this.act('jump');
          break;
        case 'ArrowDown':
        case 'KeyS':
          this.act('slide');
          break;
        case 'KeyP':
        case 'Escape':
          if (this.state === 'run') this.setPaused(!this.paused);
          break;
        case 'Enter':
          if (this.state === 'menu') this.startGame();
          else if (this.state === 'dead' && this.deadT > 1) this.startGame();
          break;
      }
    });

    // swipe: triggers as soon as the finger has moved far enough, then re-arms
    const el = this.renderer.domElement;
    let sx = 0;
    let sy = 0;
    let down = false;
    let fired = false;
    let lastTapT = 0;
    let lastTapX = 0;
    let lastTapY = 0;
    let downT = 0;
    el.addEventListener('pointerdown', (e) => {
      audio.unlock();
      downT = performance.now();
      down = true;
      fired = false;
      sx = e.clientX;
      sy = e.clientY;
    });
    el.addEventListener('pointermove', (e) => {
      if (!down || fired) return;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 30) return;
      fired = true; // one swipe = one move (lift your finger for the next one)
      if (Math.abs(dx) > Math.abs(dy)) this.act(dx > 0 ? 'right' : 'left');
      else this.act(dy > 0 ? 'slide' : 'jump');
    });
    // v34: a tap = a short touch that does not move; two taps close together = the ride. Swipes (even quick left-right-left) never count.
    el.addEventListener('pointerup', (e) => {
      const now = performance.now();
      const still = down && !fired && Math.hypot(e.clientX - sx, e.clientY - sy) < 12 && now - downT < 230;
      if (this.save.controls === 'tap') {
        // tap mode: a short tap moves, holding for half a second uses the ride
        if (down && !fired && Math.hypot(e.clientX - sx, e.clientY - sy) < 20) { if (now - downT > 450) this.useRide(); else this.tapAct(e.clientX, e.clientY); }
      } else if (still) {
        if (now - lastTapT < 340 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 50) { this.useRide(); lastTapT = 0; } else { lastTapT = now; lastTapX = e.clientX; lastTapY = e.clientY; }
      } else lastTapT = 0;
      down = false;
    });
    el.addEventListener('pointercancel', () => { down = false; lastTapT = 0; });
  }

  private bindUi() {
    document.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) audio.click();
    });
    let px = 0, py = 0;
    $('playBtn').addEventListener('pointerdown', (e) => { px = e.clientX; py = e.clientY; });
    $('playBtn').onclick = (e) => {
      if (e.detail && Math.hypot(e.clientX - px, e.clientY - py) > 12) return; // slide karne par game start na ho
      if (this.picking || !this.ready) return; // character / trains still loading
      audio.unlock();
      if (!this.isOwned(this.player.charId)) { this.buyChar(); return; }
      this.requestStartGame();
    };
    $('tutorialBtn')?.addEventListener('click', () => { this.save.tutorialSeen = true; writeSave(this.save); this.show('tutorial', false); this.startGame(); });
    $('retryBtn').onclick = () => this.startGame();
    $('reviveBtn').onclick = () => this.revive();
    $('homeBtn').onclick = () => this.toMenu();
    $('pauseBtn').onclick = () => this.setPaused(true);
    $('resumeBtn').onclick = () => this.resumeWithCountdown();
    $('dailyClaim').onclick = () => this.claimDaily();
    const rwd = document.getElementById('rwDaily'); if (rwd) rwd.onclick = () => this.checkDailyReward(); // v117: opens the same daily card as at start-up
    $('quitBtn').onclick = () => {
      this.setPaused(false);
      this.toMenu();
    };
    const pick = async (d: number) => {
      if (this.state !== 'menu' || this.picking) return;
      this.picking = true;
      const i = CHARACTERS.findIndex((c) => c.id === this.player.charId);
      const next = CHARACTERS[(i + d + CHARACTERS.length) % CHARACTERS.length];
      $('charName').textContent = 'Loading...';
      try {
        playClap(true); // Start crowd + clapping on the hero-selection tap, not after the model load.
        await this.player.select(next.id);
        if (this.isOwned(this.player.charId)) { this.save.char = this.player.charId; writeSave(this.save); }
      } catch (err) {
        console.warn('[Game] character switch failed', err);
      } finally {
        this.picking = false;
        this.showCharName();
      }
    };
    $('heroAct').onclick = () => { if (!this.isOwned(this.player.charId)) this.buyChar(); else { playClap(true); ($('pageBack') as HTMLElement).click(); } };
    $('heroPlus').onclick = () => document.querySelector<HTMLElement>('[data-menu-tab="missions"]')?.click(); // earn more coins
    $('heroL').onclick = () => $('heroThumbs').scrollBy({ left: -200 });
    $('heroR').onclick = () => $('heroThumbs').scrollBy({ left: 200 });
    $('heroThumbs').onclick = (e) => {
      const b = (e.target as HTMLElement).closest('button');
      const to = CHARACTERS.findIndex((c) => c.id === b?.getAttribute('data-hid'));
      const from = CHARACTERS.findIndex((c) => c.id === this.player.charId);
      if (to >= 0 && to !== from) pick(to - from);
    };
    $('charPrev').onclick = () => pick(-1);
    $('charNext').onclick = () => pick(1);
    const mute = $('muteBtn');
    mute.textContent = this.save.soundEnabled ? '\u{1F50A}' : '\u{1F507}';
    mute.onclick = () => {
      audio.unlock();
      this.save.soundEnabled = !this.save.soundEnabled;
      audio.setMuted(!this.save.soundEnabled);
      mute.textContent = this.save.soundEnabled ? '\u{1F50A}' : '\u{1F507}';
      const sound = document.getElementById('soundToggle') as HTMLInputElement | null;
      if (sound) sound.checked = this.save.soundEnabled;
      writeSave(this.save);
    };
    this.bindMenuTabs();
    this.bindSettings();
    this.bindShop();
    document.getElementById('mysteryBtn')?.addEventListener('click', () => this.buyMysteryBox());
    const soundToggle = document.getElementById('soundToggle') as HTMLInputElement | null;
    const musicToggle = document.getElementById('musicToggle') as HTMLInputElement | null;
    const qualitySelect = document.getElementById('qualitySelect') as HTMLSelectElement | null;
    if (soundToggle) { soundToggle.checked = this.save.soundEnabled; soundToggle.onchange = () => { this.save.soundEnabled = soundToggle.checked; audio.setMuted(!soundToggle.checked); $('muteBtn').textContent = soundToggle.checked ? '\u{1F50A}' : '\u{1F507}'; writeSave(this.save); }; }
    if (musicToggle) { musicToggle.checked = this.save.musicEnabled; musicToggle.onchange = () => { this.save.musicEnabled = musicToggle.checked; audio.setMusicEnabled(musicToggle.checked); writeSave(this.save); }; }
    if (qualitySelect) { qualitySelect.value = this.save.quality; qualitySelect.onchange = () => { this.save.quality = qualitySelect.value as GraphicsQuality; this.applyQuality(this.save.quality); writeSave(this.save); }; }
  }

  private bindSettings() {
    const lang = $('langSelect') as HTMLSelectElement, ctl = $('controlSelect') as HTMLSelectElement;
    lang.value = this.save.language; ctl.value = this.save.controls; setLanguage(this.save.language);
    lang.onchange = () => { this.save.language = lang.value === 'ur' ? 'ur' : 'en'; setLanguage(this.save.language); writeSave(this.save); };
    ctl.onchange = () => { this.save.controls = ctl.value === 'tap' ? 'tap' : 'swipe'; writeSave(this.save); };
    let armed = 0;
    $('resetBtn').onclick = () => {
      if (armed) { clearTimeout(armed); resetProgress(this.save); location.reload(); return; }
      $('resetBtn').textContent = 'SURE?';
      armed = window.setTimeout(() => { armed = 0; $('resetBtn').textContent = 'RESET'; }, 3000);
    };
    $('saveBtn').onclick = () => {
      writeSave(this.save); $('saveBtn').textContent = 'SAVED \u2713';
      window.setTimeout(() => { $('saveBtn').textContent = 'SAVE'; }, 1200);
    };
  }

  /** Tap controls: left / right third changes track, middle top jumps, middle bottom slides. */
  private tapAct(x: number, y: number) {
    this.act(x < innerWidth / 3 ? 'left' : x > (innerWidth * 2) / 3 ? 'right' : y < innerHeight * 0.6 ? 'jump' : 'slide');
  }

  // -------------------------------------------------------------- state

  private act(a: 'left' | 'right' | 'jump' | 'slide') {
    if (this.state !== 'run' || this.paused) return;
    let ok = false;
    if ((a === 'jump' || a === 'slide') && !(a === 'jump' ? this.player.canJump() : this.player.canSlide())) {
      this.buf = a; // remember the swipe for a moment (Subway Surfers style input buffer)
      this.bufT = 0.18;
    }
    if (a === 'left') ok = this.player.moveLeft();
    else if (a === 'right') ok = this.player.moveRight();
    else if (a === 'jump') {
      ok = this.player.jump();
      if (ok) { this.trackMission('jumps', 1); audio.jump(); }
      return;
    } else {
      ok = this.player.slide();
      if (ok) { this.trackMission('slides', 1); audio.slide(); }
      return;
    }
    if (ok) audio.swish(); // soft whoosh when changing track
  }

  private coinBuzzAt = -1;
  private vibrate(p: number | number[]) {
    if (!this.save.soundEnabled) return;
    try { navigator.vibrate?.(p); } catch { /* vibration not supported */ }
  }

  private toast(msg: string, ms = 2200, kind: 'star' | 'mission' | 'set' | 'info' = 'star') {
    const el = $('toast');
    el.dataset.kind = kind;
    const cut = msg.search(/ \+| \u00B7 /);
    const title = cut > 0 ? msg.slice(0, cut) : msg;
    const rest = cut > 0 ? msg.slice(cut).replace(/^ \u00B7 /, '').replace(/ \u00B7 /g, '   ').trim() : '';
    el.innerHTML = `<b>${title}</b>${rest ? `<em>${rest}</em>` : ''}`;
    // park it on the right, right under the HUD counters, so it never covers a button or counter
    const hud = document.getElementById('hudRight');
    const hb = hud && !hud.closest('.hidden') ? hud.getBoundingClientRect().bottom : 0;
    el.style.top = hb > 0 ? `${Math.round(hb + 10)}px` : '';
    el.classList.remove('hidden');
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.add('hidden'), ms);
  }

  /** Pause ke baad 3-2-1 ginti, phir game chalti hai */
  private resumeWithCountdown() {
    if (this.resuming || this.state !== 'run' || !this.paused) return;
    this.resuming = true;
    this.show('pause', false);
    this.show('countdown', true);
    let n = 3;
    const el = $('countdown');
    const tick = () => {
      if (n <= 0) {
        this.show('countdown', false);
        this.resuming = false;
        this.setPaused(false);
        return;
      }
      el.textContent = String(n);
      el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; // each number pops in again
      this.vibrate(25);
      n--;
      window.setTimeout(tick, 800);
    };
    tick();
  }

  private show(id: string, on: boolean) {
    $(id).classList.toggle('hidden', !on);
  }

  private picking = false;
  private static readonly CHAR_PRICE: Record<string, number> = { sumilee: 0, liveon: gold(110), junior: gold(100), ember: 0, marble: gold(70), cobalt: gold(90), lagoon: gold(130), cotton: gold(200) }; // gold bars only (economy.ts)
  // v44: hero stats (3 = normal, Zayn is unchanged). speed = star (2x) time, magnet / jet = power-up time, score = score gain
  private static readonly STATS: Record<string, number[]> = { sumilee: [5, 5, 4, 5], liveon: [4, 4, 4, 5], junior: [4, 4, 5, 4], ember: [4, 2, 3, 3], marble: [2, 4, 2, 4], cobalt: [3, 3, 4, 3], lagoon: [3, 4, 4, 4], cotton: [6, 5, 5, 6] };
  private static readonly DESC: Record<string, string> = { sumilee: 'Strong in every run.', liveon: 'Stylish and score-hungry.', junior: 'Quick on his feet.', ember: 'Fast feet, short magnet.', marble: 'Loves coins. Magnet master.', cobalt: 'Quick and balanced.', lagoon: 'Great at everything.', cotton: 'The best of the best!' };
  private stat(i: number) { return (Game.STATS[this.player.charId] ?? [3, 3, 3, 3])[i]; }
  private statMul(i: number, k = 0.08) { return 1 + (this.stat(i) - 3) * k; }
  // v45: a round 3D portrait of each hero, cut out of the game's own picture the first time that hero is shown on the Heroes page, then kept on the phone
  private faceId = '';
  private faceAt = 0;
  private faceKey(id: string) { return 'trackoo.face.' + id; }
  private faceSrc(id: string) { return FACES[id] ?? `faces/${id}.webp?v=62`; } // 3D head shots rendered from the models
  private grabFace() {
    if (this.menuTab === 'characters') return; // v60: portraits are shipped in faces/
    if (!this.faceId || performance.now() < this.faceAt || this.menuTab !== 'characters' || this.state !== 'menu' || Math.abs(this.camera.position.z - 3.75) > 0.15) return;
    const id = this.faceId;
    this.faceId = '';
    if (id !== this.player.charId) return;
    try {
      const el = this.renderer.domElement;
      let bone: THREE.Object3D | undefined;
      (this.player as unknown as { main: THREE.Object3D }).main.traverse((o) => { if (!bone && /head$/i.test(o.name)) bone = o; });
      if (!bone) return;
      const hp = bone.getWorldPosition(new THREE.Vector3());
      hp.y += C.VISUAL_H * 0.025; hp.x -= C.VISUAL_H * 0.03;
      const head = hp.clone().project(this.camera);
      const edge = hp.clone().add(new THREE.Vector3(C.VISUAL_H * 0.105, 0, 0)).project(this.camera);
      const r = Math.abs(edge.x - head.x) * el.width / 2 * 1.15;
      const cx = (head.x * 0.5 + 0.5) * el.width, cy = (-head.y * 0.5 + 0.5) * el.height;
      const c = document.createElement('canvas');
      c.width = c.height = 112;
      const x = c.getContext('2d')!;
      x.beginPath(); x.arc(56, 56, 56, 0, Math.PI * 2); x.clip();
      x.drawImage(el, cx - r, cy - r, r * 2, r * 2, 0, 0, 112, 112);
      localStorage.setItem(this.faceKey(id), c.toDataURL('image/webp', 0.85));
      this.showHero();
    } catch { /* no storage: letters stay */ }
  }
  private wantFace() { if (!this.faceSrc(this.player.charId)) { this.faceId = this.player.charId; this.faceAt = performance.now() + 900; } }
  private showHero() {
    const id = this.player.charId;
    $('heroDesc').textContent = Game.DESC[id] ?? '';
    const names = ['Speed', 'Magnet', 'Jetpack', 'Score Boost'];
    $('heroBars').innerHTML = names.map((n, i) => `<div class="hb">${HERO_ICONS[i]}<span>${n}</span><b>${Array.from({ length: 7 }, (_, k) => `<i class="${k < this.stat(i) ? 'on' : ''}"></i>`).join('')}</b></div>`).join('');
    const owned = this.isOwned(id);
    const hname = CHARACTERS.find((c) => c.id === id)?.name ?? '';
    $('heroTitle').innerHTML = `${hname}<span class="tprice${owned ? ' own' : ''}">${owned ? '&#10003; OWNED' : `<img class="gi" src="tex/goldbar.webp" alt=""> ${this.charPrice(id)}`}</span>`; // v149: the price is written next to the name
    $('heroState').innerHTML = owned ? '<b><i class="ok">&#10003;</i>SELECTED</b>' : `<b><i class="lockicon"></i><img class="gi" src="tex/goldbar.webp" alt="gold"> ${this.charPrice(id)}</b>`;
    $('heroCoins').textContent = fmt(this.save.coins);
    $('heroGold').textContent = fmt(this.save.tokens);
    const act = $('heroAct');
    act.innerHTML = owned ? 'EQUIP' : `UNLOCK<span class="pr"><img class="gi" src="tex/goldbar.webp" alt=""> ${this.charPrice(id)}</span>`;
    act.setAttribute('aria-label', owned ? 'EQUIP' : `UNLOCK ${this.charPrice(id)} gold`);
    act.classList.toggle('buy', !owned);
    act.classList.toggle('sel', owned);
    $('heroThumbs').innerHTML = CHARACTERS.map((c) => `<button data-hid="${c.id}" class="${c.id === id ? 'cur' : ''}">${this.faceSrc(c.id) ? `<img class="face" src="${this.faceSrc(c.id)}" alt="">` : `<em>${c.name[0]}</em>`}<span>${c.name}</span>${this.isOwned(c.id) ? '<small class="pr own">&#10003;</small>' : `<small class="pr"><img class="gi" src="tex/goldbar.webp" alt=""> ${this.charPrice(c.id)}</small><i class="lockicon"></i>`}</button>`).join('');
  }
  /** all three currencies on the Exchange page */
  private showBalances() {
    const e = document.getElementById('xbal');
    if (e) e.innerHTML = `<span>\u{1FA99} ${fmt(this.save.coins)}<br>COINS</span><span><img class="gi" src="tex/goldbar.webp" alt=""> ${fmt(this.save.tokens)}<br>GOLD</span><span>\u{1F48E} ${fmt(this.save.diamonds)}<br>DIAMOND</span>`;
  }
  private charPrice(id: string) { return Game.CHAR_PRICE[id] ?? gold(60); } // gold bars
  private isOwned(id: string) { return this.save.unlockedChars.includes(id); }
  private showCharName() {
    const id = this.player.charId;
    const name = CHARACTERS.find((c) => c.id === id)?.name ?? '';
    const tag = document.getElementById('homeName');
    if (tag) tag.innerHTML = this.isOwned(id) ? name : `${name}<i class="lockicon"></i>`;
    $('charName').innerHTML = this.isOwned(id) ? name : `${name}<span class="lockrow"><i class="lockicon"></i><img class="gi" src="tex/goldbar.webp" alt="gold">${this.charPrice(id)}</span>`; // v30: lock + gold bar picture instead of emoji / text
    this.refreshPlayBtn();
    this.showHero();
    this.wantFace();
  }
  private refreshPlayBtn() {
    if (!this.ready) return;
    const id = this.player.charId;
    $('playBtn').textContent = this.isOwned(id) ? 'PLAY' : `UNLOCK\n${this.charPrice(id)} GOLD`;
    $('playBtn').classList.toggle('locked', !this.isOwned(id));
  }
  private buyChar() {
    const id = this.player.charId;
    const price = this.charPrice(id);
    if (this.isOwned(id)) return;
    if (this.save.tokens < price) {
      const el = $('charName');
      el.textContent = 'GOLD KAM HAI';
      window.setTimeout(() => this.showCharName(), 1400);
      return;
    }
    this.save.tokens -= price; // characters cost gold bars
    this.save.unlockedChars.push(id);
    this.save.char = id;
    writeSave(this.save);
    this.refreshMenu();
    this.showCharName();
    audio.milestone();
    playClap(true);
    this.player.celebrate();
  }

  /** v108: late building downloads are done */
  refreshScenery() {
    this.applyMap(); // v135: the saved map is switched on only now that every file of it is here (no half-loaded city at start-up)
    this.world.refresh();
  }

  /** v85: put the chosen map on: building set + ground (world.ts) and a warmer evening light on the New City; cheap and safe to call often */
  /** v135: the New City download is running (buttons locked, a later tap cannot flip the map back and forth) / how many times it failed */
  private mapLoading = false;
  private cityTries = 0;
  private cityGaveUp = false;

  private applyMap() {
    if (document.body.classList.contains('peek')) return; // live map preview is showing
    const wantCity = this.save.map === 'city' && this.save.ownedMaps.includes('city');
    // v135: the city is shown only when all its files are here (or after two failed downloads: then with what there is); never in the middle of a run
    const city = wantCity && (!!this.assets.cityReady || this.cityGaveUp);
    if (this.state !== 'run') {
      this.world.setMap(city ? 'city' : 'karachi');
      this.sets?.setCity(city); // v117: no railway tunnel / station / bridge in the New City
      if (this.spawner.cityMode !== city) {
        this.spawner.cityMode = city; // v89: buses / trucks on a road instead of trains on rails
        if (this.state === 'menu') this.spawner.menuScene();
      }
      this.sun?.color.setHex(city ? 0xffc890 : 0xfff0d0);
      this.hemi?.color.setHex(city ? 0xffe6d0 : 0xffffff);
    }
    const shown = this.spawner.cityMode;
    const k = document.getElementById('mapK') as HTMLButtonElement | null;
    const c = document.getElementById('mapC') as HTMLButtonElement | null;
    if (k) { k.textContent = shown ? 'USE' : 'PLAYING'; k.disabled = !shown || this.mapLoading; }
    if (c) {
      const owned = this.save.ownedMaps.includes('city');
      c.textContent = shown ? 'PLAYING' : this.mapLoading ? 'LOADING' : owned ? 'USE' : 'UNLOCK';
      c.disabled = shown || this.mapLoading;
    }
  }

  private refreshMenu() {
    $('menuBest').textContent = String(this.save.best);
    $('menuCoins').textContent = fmt(this.save.coins);
    $('setCoins').textContent = fmt(this.save.coins);
    for (const id of ['setCoinsM', 'setCoinsX', 'setCoinsR']) { const e = document.getElementById(id); if (e) e.textContent = fmt(this.save.coins); } // v116: Maps / Exchange pages
    const tokens = document.getElementById('menuTokens'); if (tokens) tokens.textContent = fmt(this.save.tokens);
    const dia = document.getElementById('menuDiamonds'); if (dia) dia.textContent = String(this.save.diamonds);
    this.applyMap();
    this.refreshShop();
    this.refreshRewards();
    this.ensureDailyMission();
  }

  /** v117: Rewards page: the daily reward can be opened from here until it is claimed (once per day, saved before the effect: also after reload) */
  private refreshRewards() {
    const b = document.getElementById('rwDaily') as HTMLButtonElement | null;
    if (!b) return;
    const claimed = this.save.loginDate === this.todayStr();
    b.textContent = claimed ? 'CLAIMED \u2713' : 'CLAIM';
    b.disabled = claimed;
    const t = document.getElementById('rwDailyTxt');
    if (t) t.textContent = claimed ? 'Come back tomorrow' : 'Your reward is waiting';
  }

  private deferredInstall: (Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }) | null = null;
  private bindInstall() {
    const pop = document.getElementById('installPop');
    const hubInstall = document.getElementById('hubInstall');
    const hide = () => pop?.classList.add('hidden');
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstall = e as never;
      hubInstall?.classList.remove('hidden');
      window.setTimeout(() => { if (this.state === 'menu' && this.menuTab === 'play' && !sessionStorage.getItem('trackoo_ipop')) { pop?.classList.remove('hidden'); sessionStorage.setItem('trackoo_ipop', '1'); } }, 2500);
    });
    // v85: the chip belongs to the plain home screen only: if a menu page (Missions, Shop...) is opened or a run starts while it is up, it goes away (it used to stay on top of the Missions list)
    window.setInterval(() => {
      if (pop && !pop.classList.contains('hidden') && (this.state !== 'menu' || this.menuTab !== 'play')) hide();
    }, 250);
    window.addEventListener('appinstalled', () => { this.deferredInstall = null; hide(); hubInstall?.classList.add('hidden'); });
    const go = async () => {
      const d = this.deferredInstall;
      hide();
      if (!d) return;
      try { await d.prompt(); await d.userChoice; } catch { /* ignored */ }
      this.deferredInstall = null;
      hubInstall?.classList.add('hidden');
    };
    document.getElementById('installBtn')?.addEventListener('click', go);
    hubInstall?.addEventListener('click', () => { document.getElementById('hub')?.classList.add('hidden'); void go(); });
    document.getElementById('installLater')?.addEventListener('click', hide);
  }

  private trapOn = false;
  /** the phone's back button: closes the menu page / hub, pauses a run, leaves a game-over screen; at the plain home screen it leaves the page as usual (one extra history entry is kept while something can be closed) */
  private ensureTrap() {
    if (this.trapOn) return;
    history.pushState({ trackoo: 1 }, '');
    this.trapOn = true;
  }
  private bindBack() {
    window.addEventListener('popstate', () => {
      this.trapOn = false;
      const hub = document.getElementById('hub');
      if (hub && !hub.classList.contains('hidden')) { hub.classList.add('hidden'); return; }
      if (this.state === 'menu' && this.menuTab !== 'play') { this.setMenuTab('play'); return; }
      if (this.state === 'run') { if (!this.paused) this.setPaused(true); this.ensureTrap(); return; }
      if (this.state === 'dead') { this.show('over', false); this.toMenu(); }
    });
  }

  private bindMenuTabs() {
    this.bindBack();
    this.bindInstall();
    document.getElementById('hubClose')?.addEventListener('click', () => document.getElementById('hub')?.classList.add('hidden'));
    document.getElementById('hubBtn')?.addEventListener('click', () => { const h = document.getElementById('hub'); h?.classList.toggle('hidden'); if (h && !h.classList.contains('hidden')) this.ensureTrap(); });
    document.getElementById('hub')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) document.getElementById('hub')?.classList.add('hidden'); });
    document.querySelectorAll<HTMLButtonElement>('[data-menu-tab]').forEach((button) => {
      button.addEventListener('click', () => { const t = button.dataset.menuTab || 'play'; this.setMenuTab(t === this.menuTab && t !== 'play' ? 'play' : t); }); // tapping the open panel's button closes it
    });
  }

  private setMenuTab(tab: string) {
    this.menuTab = tab;
    if (tab === 'characters') this.showHero(); // refresh the wallet pill and the cards
    if (tab !== 'play') this.ensureTrap();
    if (tab === 'shop') { this.refreshPreviews(); this.renderShopExtras(); }
    if (tab === 'rewards') { this.renderShopExtras(); this.refreshRewards(); } // v117: the 2x offer card lives on the Rewards page now
    document.getElementById('menu')?.classList.toggle('panel-open', tab !== 'play');
    document.getElementById('menu')?.classList.toggle('page-full', false);
    document.getElementById('menu')?.classList.toggle('page-heroes', tab === 'characters');
    document.getElementById('menu')?.classList.toggle('page-set', tab === 'settings' || tab === 'missions' || tab === 'shop' || tab === 'maps' || tab === 'exchange' || tab === 'rewards');
    if (tab === 'missions') this.ensureDailyMission();
    document.getElementById('hub')?.classList.add('hidden');
    this.showBalances();
    const titles: Record<string, string> = { characters: 'HEROES', shop: 'SHOP', missions: 'MISSIONS', settings: 'SETTINGS', maps: 'MAPS', exchange: 'EXCHANGE', rewards: 'REWARDS' };
    const pt = document.getElementById('pageTitle');
    if (pt) pt.textContent = titles[tab] ?? '';
    document.querySelectorAll<HTMLElement>('[data-menu-panel]').forEach((panel) => panel.classList.toggle('hidden', panel.dataset.menuPanel !== tab));
    document.querySelectorAll<HTMLButtonElement>('[data-menu-tab]').forEach((button) => button.classList.toggle('active', button.dataset.menuTab === tab));
  }

  private renderShopExtras() {
    renderOffers(this.save, () => { this.refreshMenu(); this.renderShopExtras(); });
    $('shopCoins').textContent = fmt(this.save.coins);
  }

  private bindShop() {
    const bind = (id: string, fn: () => void) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    for (const ride of ['bike'] as const) {
      bind(`buy-${ride}-coins`, () => this.buyRide(ride, 'coins'));
      bind(`buy-${ride}-tokens`, () => this.buyRide(ride, 'tokens'));
      bind(`equip-${ride}`, () => this.equipRide(ride));
    }
    // v86: exchange both ways (rates in economy.ts): coins -> gold -> diamond and back
    const xmsg = (t: string) => { const e = document.getElementById('xmsg'); if (e) e.textContent = t; };
    const done = (t: string) => { writeSave(this.save); audio.milestone(); this.refreshMenu(); this.showBalances(); xmsg(t); };
    const buyGold = (n: number) => {
      if (this.save.coins < n * ECON.coinsPerGold) { xmsg('Not enough coins'); return; }
      this.save.coins -= n * ECON.coinsPerGold; this.save.tokens += n; done(`+${n} GOLD`);
    };
    const buyCoins = (n: number) => {
      if (this.save.tokens < n) { xmsg('Not enough gold'); return; }
      this.save.tokens -= n; this.save.coins += n * ECON.goldSellCoins; done(`+${fmt(n * ECON.goldSellCoins)} COINS`);
    };
    const buyDiamond = (n: number) => {
      if (this.save.tokens < n * ECON.goldPerDiamond) { xmsg('Not enough gold'); return; }
      this.save.tokens -= n * ECON.goldPerDiamond; this.save.diamonds += n; done(`+${n} DIAMOND`);
    };
    const sellDiamond = (n: number) => {
      if (this.save.diamonds < n) { xmsg('Not enough diamonds'); return; }
      this.save.diamonds -= n; this.save.tokens += n * ECON.diamondSellGold; done(`+${n * ECON.diamondSellGold} GOLD`);
    };
    bind('xd1', () => buyDiamond(1)); bind('xd10', () => buyDiamond(10));
    bind('xs1', () => sellDiamond(1)); bind('xs10', () => sellDiamond(10));
    // the rates written on the exchange rows always come from economy.ts
    const rate: Record<string, string> = { cpg: fmt(ECON.coinsPerGold), gsell: fmt(ECON.goldSellCoins), gpd: String(ECON.goldPerDiamond), dsell: String(ECON.diamondSellGold), map: String(ECON.mapCityDiamonds) };
    document.querySelectorAll<HTMLElement>('[data-x]').forEach((el) => { el.textContent = rate[el.dataset.x!] ?? ''; });
    // maps: Trackoo is always open; the New City costs diamonds once, then it is just selected / deselected
    const mapmsg = (t: string) => { const e = document.getElementById('mapmsg'); if (e) e.textContent = t; };
    bind('mapK', () => {
      if (this.mapLoading) return;
      this.save.map = 'karachi'; writeSave(this.save); this.refreshMenu(); mapmsg('');
    });
    bind('mapC', () => {
      if (this.mapLoading) return; // v135: one download at a time
      if (!this.save.ownedMaps.includes('city')) {
        if (this.save.diamonds < ECON.mapCityDiamonds) { mapmsg(`Need ${ECON.mapCityDiamonds} diamonds`); return; }
        this.save.diamonds -= ECON.mapCityDiamonds; this.save.ownedMaps.push('city'); audio.milestone();
        writeSave(this.save); // paid once: saved before the city files are downloaded
      }
      // v98: the New City files are downloaded the first time it is chosen; the map switches when they are here
      this.mapLoading = true;
      mapmsg('Loading city...');
      this.refreshMenu();
      loadCityAssets(this.assets).catch(() => { /* handled below through cityReady */ }).then(() => {
        this.mapLoading = false;
        if (this.assets.cityReady) {
          this.cityTries = 0;
          this.save.map = 'city'; writeSave(this.save); this.refreshMenu(); mapmsg('NEON HARBOR ready');
        } else if (++this.cityTries >= 2) {
          // second failed try: play the city with the files that did arrive (a missing file only means fewer cars / buildings)
          this.cityGaveUp = true;
          this.save.map = 'city'; writeSave(this.save); this.refreshMenu(); mapmsg('NEON HARBOR ready (some files are missing: check your connection and reload)');
        } else {
          this.refreshMenu(); mapmsg('Some city files did not load. Check your connection and tap USE again.');
        }
      });
    });
    bind('xg1', () => buyGold(1)); bind('xg10', () => buyGold(10));
    bind('xc1', () => buyCoins(1)); bind('xc10', () => buyCoins(10));
    this.renderBoardCards();
    this.renderBikeCards();
    this.renderDogCards();
    const tabs = document.querySelectorAll<HTMLButtonElement>('.shop-tabs button');
    tabs.forEach((t) => t.addEventListener('click', () => {
      tabs.forEach((o) => o.classList.toggle('on', o === t));
      document.querySelector<HTMLElement>('.shop-grid')!.dataset.show = t.dataset.cat;
      if (t.dataset.cat === 'dogs') void this.refreshDogPreviews();
    }));
  }

  /** One shop card per hoverboard (boards.ts): buy with gold, then use / take off. */
  private boardEls = new Map<string, { status: HTMLElement; btn: HTMLButtonElement }>();
  private renderBoardCards() {
    const host = document.getElementById('boardCards');
    if (!host) return;
    host.textContent = '';
    for (const b of BOARDS) {
      const card = document.createElement('div');
      card.className = 'shop-item gem';
      card.setAttribute('aria-label', b.name);
      const prev = document.createElement('div');
      prev.className = 'preview';
      prev.dataset.board = b.id;
      prev.innerHTML = BOARD_FALLBACK_SVG;
      const title = document.createElement('strong');
      title.textContent = b.name;
      const status = document.createElement('small');
      const btn = document.createElement('button');
      btn.addEventListener('click', () => this.boardAction(b.id));
      card.append(title, prev, status, btn);
      host.appendChild(card);
      this.boardEls.set(b.id, { status, btn });
    }
  }

  /** v62: one shop card per motorbike (bikes.ts): buy with gold, then use / take off. */
  private bikeEls = new Map<string, { status: HTMLElement; btn: HTMLButtonElement }>();
  private renderBikeCards() {
    const BIKES_REMOVED = (() => true)();
    const host = document.getElementById('bikeCards');
    if (!host) return;
    if (BIKES_REMOVED) { host.style.display = 'none'; return; } // v126: bikes removed from the shop (saved bike data is kept untouched)
    host.textContent = '';
    for (const b of BIKES) {
      const card = document.createElement('div');
      card.className = 'shop-item gem';
      card.dataset.cat = 'bikes';
      card.setAttribute('aria-label', b.name);
      const prev = document.createElement('div');
      prev.className = 'preview';
      prev.dataset.bike = b.id;
      prev.innerHTML = BOARD_FALLBACK_SVG;
      const title = document.createElement('strong');
      title.textContent = b.name;
      const status = document.createElement('small');
      const btn = document.createElement('button');
      btn.addEventListener('click', () => this.bikeAction(b.id));
      card.append(title, prev, status, btn);
      host.appendChild(card);
      this.bikeEls.set(b.id, { status, btn });
    }
  }
  /** v150: one shop card per dog skin (dogSkins.ts): buy with gold, then use. The dog is the one that chases the runner after a stumble. */
  private dogEls = new Map<string, { status: HTMLElement; btn: HTMLButtonElement }>();
  private renderDogCards() {
    const host = document.getElementById('dogCards');
    if (!host) return;
    host.textContent = '';
    for (const d of DOG_SKINS) {
      const card = document.createElement('div');
      card.className = 'shop-item gem';
      card.dataset.cat = 'dogs';
      card.setAttribute('aria-label', d.name + ' dog');
      const prev = document.createElement('div');
      prev.className = 'preview';
      prev.dataset.dog = d.id;
      prev.innerHTML = BOARD_FALLBACK_SVG;
      const title = document.createElement('strong');
      title.textContent = d.name;
      const status = document.createElement('small');
      const btn = document.createElement('button');
      btn.addEventListener('click', () => this.dogAction(d.id));
      card.addEventListener('click', () => this.showHouseDog(d.id)); // v168: tap any dog to see it in the house
      card.append(title, prev, status, btn);
      host.appendChild(card);
      this.dogEls.set(d.id, { status, btn });
    }
  }
  private dogAction(id: string) {
    const def = dogSkin(id);
    if (!this.save.ownedDogs.includes(def.id)) {
      if (this.save.tokens < def.price) return;
      this.save.tokens -= def.price;
      this.save.ownedDogs.push(def.id);
    }
    this.save.dog = def.id;
    this.dog.setSkin(def.id);
    writeSave(this.save); this.refreshMenu();
    this.showHouseDog();
  }
  /** the dog cards show the real dog, rendered once from its own file (the file is downloaded the first time the DOGS tab is opened) */
  private dogPreviewsBusy = false;
  private async refreshDogPreviews() {
    if (this.dogPreviewsBusy) return;
    this.dogPreviewsBusy = true;
    try {
      for (const d of DOG_SKINS) {
        const el = document.querySelector(`.preview[data-dog="${d.id}"]`);
        if (el) (el as HTMLElement).parentElement!.title = DOG_POWER[d.id];
        if (!el || this.previews.has('dog-' + d.id)) continue;
        const url = await this.dog.previewUrl(d.id, (o) => this.previewOf(o));
        if (url) { el.innerHTML = `<img alt="" src="${url}">`; this.previews.add('dog-' + d.id); this.showHouseDog(); }
      }
      this.showHouseDog();
    } finally { this.dogPreviewsBusy = false; }
  }

  private houseFree: (() => void) | null = null;
  private houseId = '';
  /** v168: live 3D dog in the Dog House; `id` = the card that was tapped */
  private showHouseDog(id?: string) {
    const house = document.querySelector<HTMLElement>('.tkHouse');
    if (!house || !house.clientWidth) return;
    const want = id ?? this.save.dog;
    if (want === this.houseId && house.querySelector('canvas')) return;
    this.houseFree?.();
    house.querySelector('img')?.remove();
    let box = house.querySelector<HTMLElement>('.house3d');
    if (!box) { box = document.createElement('div'); box.className = 'house3d'; box.style.cssText = 'width:100%;height:170px'; house.append(box); }
    this.houseId = want;
    this.houseFree = dogView(box, want);
    if (id) house.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  private bikeAction(id: string) {
    const def = bikeDef(id);
    if (!def) return;
    if (!this.save.ownedBikes.includes(id)) {
      if (this.save.tokens < def.price) return;
      this.save.tokens -= def.price;
      this.save.ownedBikes.push(id);
      if (!this.save.ownedRides.includes('bike')) this.save.ownedRides.push('bike');
    }
    const on = this.save.bike === id && this.save.equippedRide === 'bike';
    if (on) this.save.equippedRide = null;
    else { this.save.bike = id; this.save.equippedRide = 'bike'; }
    this.spawner.setEquippedRide(this.save.equippedRide);
    writeSave(this.save); this.refreshMenu();
  }

  /** v30: the shop shows the real skin of each hoverboard / the bike (rendered once from the game's own model), not a name. */
  private previews = new Set<string>();
  private refreshPreviews() {
    const jobs: Array<[string, THREE.Object3D | undefined, string]> = BOARDS.map((b) => [b.id, this.assets.boards[b.id], `.preview[data-board="${b.id}"]`]);
    for (const b of BIKES) jobs.push([`bike-${b.id}`, this.assets.bikes[b.id], `.preview[data-bike="${b.id}"]`]);
    for (const [id, model, sel] of jobs) {
      if (!model || this.previews.has(id)) continue;
      const url = this.previewOf(model);
      const el = document.querySelector(sel);
      if (!url || !el) continue;
      el.innerHTML = `<img alt="" src="${url}">`;
      this.previews.add(id);
    }
  }
  private previewOf(obj: THREE.Object3D): string | null {
    const size = 512;
    const r = this.renderer;
    const prevRT = r.getRenderTarget();
    const prevColor = new THREE.Color();
    r.getClearColor(prevColor);
    const prevAlpha = r.getClearAlpha();
    const rt = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    try {
      const sc = new THREE.Scene();
      sc.add(new THREE.AmbientLight(0xffffff, 1.7));
      const dl = new THREE.DirectionalLight(0xffffff, 2.4);
      dl.position.set(2, 4, 3);
      sc.add(dl);
      const clone = obj.userData.noClone ? obj : obj.clone(true);
      clone.visible = true;
      sc.add(clone);
      const box = new THREE.Box3().setFromObject(clone);
      const c = box.getCenter(new THREE.Vector3());
      const sz = box.getSize(new THREE.Vector3());
      clone.position.sub(c);
      const cam = new THREE.PerspectiveCamera(28, 1, 0.05, 60);
      const d = Math.max(sz.x, sz.y, sz.z) * 3;
      cam.position.set(d * 0.62, d * 0.5, d * 0.78);
      cam.lookAt(0, 0, 0);
      r.setRenderTarget(rt);
      r.setClearColor(0x000000, 0);
      r.clear();
      r.render(sc, cam);
      const buf = new Uint8Array(size * size * 4);
      r.readRenderTargetPixels(rt, 0, 0, size, size, buf);
      const cv = document.createElement('canvas');
      cv.width = cv.height = size;
      const ctx = cv.getContext('2d');
      if (!ctx) return null;
      const img = ctx.createImageData(size, size);
      for (let y = 0; y < size; y++) img.data.set(buf.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
      ctx.putImageData(img, 0, 0);
      let x0 = size, y0 = size, x1 = -1, y1 = -1;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (img.data[(y * size + x) * 4 + 3] > 12) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      if (x1 < 0) return null;
      const w = x1 - x0 + 1, h = y1 - y0 + 1, side = Math.ceil(Math.max(w, h) * 1.08);
      const cut = document.createElement('canvas');
      cut.width = cut.height = side;
      cut.getContext('2d')!.drawImage(cv, x0, y0, w, h, (side - w) / 2, (side - h) / 2, w, h);
      return cut.toDataURL('image/png');
    } catch (e) {
      console.warn('[shop] preview failed', e);
      return null;
    } finally {
      r.setRenderTarget(prevRT);
      r.setClearColor(prevColor, prevAlpha);
      rt.dispose();
    }
  }
  private boardAction(id: string) {
    const def = boardDef(id);
    if (!def) return;
    if (!this.save.ownedBoards.includes(id)) {
      if (this.save.tokens < def.price) return;
      this.save.tokens -= def.price;
      this.save.ownedBoards.push(id);
      if (!this.save.ownedRides.includes('hoverboard')) this.save.ownedRides.push('hoverboard');
    }
    const on = this.save.board === id && this.save.equippedRide === 'hoverboard';
    if (on) this.save.equippedRide = null; // take it off
    else { this.save.board = id; this.save.equippedRide = 'hoverboard'; }
    this.spawner.setEquippedRide(this.save.equippedRide);
    writeSave(this.save); this.refreshMenu();
  }

  private requestStartGame() {
    if (!this.save.tutorialSeen) { this.show('tutorial', true); return; }
    this.startGame();
  }

  private buyMysteryBox() {
    const cost = ECON.boxCost;
    if (this.save.coins < cost) return;
    this.save.coins -= cost;
    let message: string;
    const roll = Math.random();
    // v86: with gold worth thousands of coins the odds were cut so that the box never pays more than it costs (checked against the sell-back rate)
    if (roll < 0.03) { this.save.coins += 2500; this.save.tokens += 2; message = 'JACKPOT! +2500 COINS +2 GOLD'; }
    else if (roll < 0.10) { this.save.tokens += 1; message = 'LUCKY! +1 GOLD BAR'; }
    else if (roll < 0.105) { this.save.diamonds += 1; message = 'RARE! +1 DIAMOND'; }
    else { const prize = 350 + Math.floor(Math.random() * 901); this.save.coins += prize; message = `MYSTERY BOX: +${prize} COINS`; }
    const result = document.getElementById('mysteryResult');
    if (result) result.textContent = message;
    writeSave(this.save); this.refreshMenu();
  }

  /** Missions ka panel + weekly event dobara banao */
  private ensureDailyMission() {
    renderQuests(this.save, () => this.refreshMenu());
    // v98: a finished set's Super Mystery Box waits here (all tabs) until CLAIM is pressed
    const ql = document.getElementById('questList');
    if (ql) {
      let box = document.getElementById('setReward');
      if (!box) { box = document.createElement('div'); box.id = 'setReward'; ql.parentElement!.insertBefore(box, ql); }
      const ps = this.save.pendingSet;
      if (!ps) box.replaceChildren();
      else {
        const row = document.createElement('div');
        row.className = 'mrow setclaim';
        row.innerHTML = `<img src="ui/m_chest.webp" alt="" style="width:44px;height:44px"><div style="flex:1"><span>SUPER MYSTERY BOX</span><small><i class="cn"></i>${ps.coins}${ps.tokens ? ` +${ps.tokens}<img src="tex/goldbar.webp" alt="gold" style="width:16px;vertical-align:middle">` : ''}${ps.dia ? ` +${ps.dia}${DIA_ICON}` : ''}</small></div><button class="claim">CLAIM</button>`;
        const cb = row.querySelector('button')!;
        cb.onclick = () => this.claimSetReward(cb);
        box.replaceChildren(row);
      }
    }
    const mult = multiplierFor(this.save.missionSet);
    const head = document.getElementById('missionHead');
    if (head) head.textContent = `SET ${this.save.missionSet + 1} \u00B7 SCORE x${mult}`;
    const list = document.getElementById('missionList');
    if (list) {
      list.innerHTML = '';
      const ICON: Record<MissionKind, string> = { dist: 'dist', jumps: 'dist', coins: 'coins', powers: 'powers', slides: 'jumps' };
      for (const m of this.save.missions) {
        const have = Math.min(m.progress, m.target);
        const done = have >= m.target;
        const row = document.createElement('div');
        row.className = 'mrow' + (done ? ' done' : '');
        row.innerHTML = `<img src="ui/m_${ICON[m.k]}.webp" alt=""><div><span></span><p><i style="width:${(have / m.target) * 100}%"></i><b>${have} / ${m.target}</b></p></div><button>${done ? '&#10003; DONE' : 'GO'}</button>`;
        row.querySelector('span')!.textContent = missionText(m);
        const go = row.querySelector('button')!;
        go.disabled = done;
        go.onclick = () => { $('pageBack').click(); $('playBtn').click(); };
        list.appendChild(row);
      }
      const hint = document.createElement('small');
      hint.textContent = mult < 4 ? `Finish all 3: score x${mult + 1} + Super Mystery Box` : 'Finish all 3: Super Mystery Box';
      list.appendChild(hint);
    }
    const event = document.getElementById('weeklyEvent');
    if (event) event.textContent = this.weeklyDoubleCoins ? '2\u00D7 COINS are active this week!' : 'No double coins this week';
  }

  /** Mission ki progress barhao; teeno poore hon to set complete */
  private trackMission(kind: MissionKind, amount: number) {
    if (amount <= 0) return;
    bumpQuests(this.save, kind, amount);
    let changed = false;
    for (const m of this.save.missions) {
      if (m.k !== kind || m.progress >= m.target) continue;
      m.progress = Math.min(m.target, m.progress + amount);
      changed = true;
      if (m.progress >= m.target) {
        this.toast('MISSION DONE', 2200, 'mission');
        audio.milestone();
        this.vibrate([40, 40, 40]);
      }
    }
    if (!changed) return;
    if (this.save.missions.every((m) => m.progress >= m.target)) this.completeMissionSet();
  }

  private completeMissionSet() {
    // v98: the Super Mystery Box is no longer paid automatically: it waits as a reward with its own CLAIM button (saved, so it survives a reload)
    const reward = superBoxReward();
    const p = this.save.pendingSet ?? { coins: 0, tokens: 0, dia: 0 };
    this.save.pendingSet = { coins: p.coins + reward.coins, tokens: p.tokens + reward.tokens, dia: p.dia + reward.dia };
    this.save.missionSet += 1;
    this.save.missions = newMissionSet(this.save.missionSet);
    writeSave(this.save);
    const mult = multiplierFor(this.save.missionSet);
    this.toast(`SET COMPLETE \u00B7 x${mult} \u00B7 CLAIM IN MISSIONS`, 3000, 'set');
    this.refreshMenu();
  }

  private claimSetReward(btn: HTMLElement) {
    const p = this.save.pendingSet;
    if (!p) return; // already claimed
    const rect = btn.getBoundingClientRect();
    const before = { coins: this.save.coins, gold: this.save.tokens, dia: this.save.diamonds };
    this.save.pendingSet = null; // cleared and saved first: cannot be claimed twice, also after a reload
    this.save.coins += p.coins; this.save.tokens += p.tokens; this.save.diamonds += p.dia;
    writeSave(this.save);
    this.refreshMenu();
    claimFx(rect, { coins: p.coins, gold: p.tokens, dia: p.dia }, before, () => this.refreshMenu());
  }

  // ------------------------------------------------------- daily login reward
  private todayStr(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  private checkDailyReward() {
    if (this.save.loginDate === this.todayStr()) return;
    // kal inaam liya tha to silsila jaari, warna 1 din se dobara
    this.dailyDay = this.save.loginDate === this.todayStr(-1) ? this.save.loginDay % DAILY_REWARDS.length : 0;
    const grid = $('dailyGrid');
    grid.innerHTML = '';
    DAILY_REWARDS.forEach((r, i) => {
      const cell = document.createElement('div');
      cell.className = 'dday' + (i < this.dailyDay ? ' got' : i === this.dailyDay ? ' now' : '');
      const label = document.createElement('small');
      label.textContent = `DAY ${i + 1}`;
      const val = document.createElement('b');
      val.innerHTML = `<span><i class="cn"></i>${r.coins}</span>` + (r.tokens ? `<span><img class="gi" src="tex/goldbar.webp" alt="gold">${r.tokens}</span>` : '') + (r.dia ? `<span>${DIA_ICON}${r.dia}</span>` : '');
      if (i === DAILY_REWARDS.length - 1) val.insertAdjacentHTML('beforeend', '<span>+ BOARD</span>');
      cell.append(label, val);
      grid.appendChild(cell);
    });
    this.show('daily', true);
  }

  private claimingDaily = false;
  private claimDaily() {
    if (this.claimingDaily || this.save.loginDate === this.todayStr()) return; // once per day
    this.claimingDaily = true;
    const btn = $('dailyClaim');
    const rect = btn.getBoundingClientRect();
    const r = DAILY_REWARDS[this.dailyDay];
    const before = { coins: this.save.coins, gold: this.save.tokens, dia: this.save.diamonds };
    this.save.coins += r.coins;
    this.save.tokens += r.tokens;
    let gold = r.tokens;
    if (r.dia) this.save.diamonds += r.dia;
    // v77: the 7th day in a row gives a free hoverboard (20 extra gold when every board is owned)
    if (this.dailyDay === DAILY_REWARDS.length - 1) {
      const gift = BOARDS.find((b) => !this.save.ownedBoards.includes(b.id));
      if (gift) {
        this.save.ownedBoards.push(gift.id);
        if (!this.save.ownedRides.includes('hoverboard')) this.save.ownedRides.push('hoverboard');
        this.save.board ||= gift.id;
        this.toast(`FREE BOARD: ${gift.name}`, 2500, 'info');
      } else { this.save.tokens += 20; gold += 20; }
    }
    this.save.loginDate = this.todayStr();
    this.save.loginDay = (this.dailyDay + 1) % DAILY_REWARDS.length;
    writeSave(this.save); // saved first: today's reward can never be taken twice
    (btn as HTMLButtonElement).disabled = true;
    this.refreshMenu();
    claimFx(rect, { coins: r.coins, gold, dia: r.dia ?? 0 }, before, () => this.refreshMenu());
    window.setTimeout(() => { this.show('daily', false); (btn as HTMLButtonElement).disabled = false; this.claimingDaily = false; }, 1100);
  }

  private readonly ridePrices: Record<'bike', { coins: number; tokens: number }> = { bike: { coins: coin(500), tokens: gold(5) } }; // tokens = gold bars

  private buyRide(ride: 'bike', currency: 'coins' | 'tokens') {
    if (this.save.ownedRides.includes(ride)) return;
    const price = this.ridePrices[ride][currency];
    if (this.save[currency] < price) return;
    this.save[currency] -= price; this.save.ownedRides.push(ride);
    writeSave(this.save); this.refreshMenu();
  }

  private equipRide(ride: RideId) {
    if (!this.save.ownedRides.includes(ride)) return;
    this.save.equippedRide = this.save.equippedRide === ride ? null : ride;
    this.spawner.setEquippedRide(this.save.equippedRide);
    writeSave(this.save); this.refreshMenu();
  }

  private refreshShop() {
    const tokens = document.getElementById('shopTokens'); if (tokens) tokens.textContent = fmt(this.save.tokens);
    const coins = document.getElementById('shopCoins'); if (coins) coins.textContent = fmt(this.save.coins);
    const enabled: [string, boolean][] = [
      ['xg1', this.save.coins >= ECON.coinsPerGold], ['xg10', this.save.coins >= 10 * ECON.coinsPerGold],
      ['xc1', this.save.tokens >= 1], ['xc10', this.save.tokens >= 10],
      ['xd1', this.save.tokens >= ECON.goldPerDiamond], ['xd10', this.save.tokens >= 10 * ECON.goldPerDiamond],
      ['xs1', this.save.diamonds >= 1], ['xs10', this.save.diamonds >= 10],
    ];
    for (const [id, ok] of enabled) { const b = document.getElementById(id) as HTMLButtonElement | null; if (b) b.disabled = !ok; }
    const mystery = document.getElementById('mysteryBtn') as HTMLButtonElement | null;
    if (mystery) { mystery.disabled = this.save.coins < ECON.boxCost; mystery.innerHTML = `<i class="cn"></i>${fmt(ECON.boxCost)}`; }
    for (const b of BOARDS) {
      const el = this.boardEls.get(b.id);
      if (!el) continue;
      const owned = this.save.ownedBoards.includes(b.id);
      const on = owned && this.save.board === b.id && this.save.equippedRide === 'hoverboard';
      el.status.textContent = on ? 'IN USE' : owned ? 'OWNED' : '';
      el.btn.innerHTML = on ? 'TAKE OFF' : owned ? 'USE' : `<img class="gi" src="tex/goldbar.webp" alt="gold">${b.price} BUY`;
      el.btn.disabled = !owned && this.save.tokens < b.price;
    }
    for (const d of DOG_SKINS) {
      const el = this.dogEls.get(d.id);
      if (!el) continue;
      const owned = this.save.ownedDogs.includes(d.id);
      const on = owned && this.save.dog === d.id;
      el.status.textContent = on ? 'IN USE' : owned ? 'OWNED' : '';
      el.btn.innerHTML = on ? 'IN USE' : owned ? 'USE' : `<img class="gi" src="tex/goldbar.webp" alt="gold">${d.price} BUY`;
      el.btn.disabled = on || (!owned && this.save.tokens < d.price);
    }
    for (const b of BIKES) {
      const el = this.bikeEls.get(b.id);
      if (!el) continue;
      const owned = this.save.ownedBikes.includes(b.id);
      const on = owned && this.save.bike === b.id && this.save.equippedRide === 'bike';
      el.status.textContent = on ? 'IN USE' : owned ? 'OWNED' : '';
      el.btn.innerHTML = on ? 'TAKE OFF' : owned ? 'USE' : `<img class="gi" src="tex/goldbar.webp" alt="gold">${b.price} BUY`;
      el.btn.disabled = !owned && this.save.tokens < b.price;
    }
    for (const ride of ['bike'] as const) {
      const owned = this.save.ownedRides.includes(ride);
      const equipped = this.save.equippedRide === ride;
      const status = document.getElementById(`${ride}-status`); if (status) status.textContent = equipped ? 'EQUIPPED' : owned ? 'OWNED' : 'LOCKED';
      for (const currency of ['coins', 'tokens'] as const) { const btn = document.getElementById(`buy-${ride}-${currency}`) as HTMLButtonElement | null; if (btn) btn.disabled = owned || this.save[currency] < this.ridePrices[ride][currency]; }
      const equip = document.getElementById(`equip-${ride}`) as HTMLButtonElement | null; if (equip) { equip.disabled = !owned; equip.textContent = equipped ? 'UNEQUIP' : 'EQUIP'; }
    }
  }

  // v28: the screen was drawn at only 1.5 x on a 2.6 x phone screen (Medium) = soft / blurry. Menu and game-over now use the full screen resolution (up to 2.5 x);
  // during the run it is up to 2.25 x (High) / 1.75 x (Medium) and drops step by step if the phone cannot hold ~38 fps.
  private resScale = 1;
  private frameEma = 0.016;
  private ratioCheckT = 0;
  private pendingCut = false;
  private pendingStep = false;
  private updateRatio(raw: number) {
    // v35: the resolution is the same in the menu and in the run (the old switch made the picture blink and drop in quality when a run started).
    // Only if the phone is clearly too slow, the resolution goes down one step, and only between runs (never in the middle of one).
    const running = this.state === 'run' && !this.paused;
    if (running) {
      this.frameEma += (Math.min(raw, 0.1) - this.frameEma) * 0.03;
      this.ratioCheckT += raw;
      if (this.ratioCheckT > 4 && this.elapsed > 8) {
        this.ratioCheckT = 0;
        if (false && this.frameEma > (1 / 45) && this.resScale > 0.8) this.pendingCut = true; // v125: preserve crisp output; do not auto-soften the game
        else if (false && this.frameEma > (1 / 40) && this.save.quality !== 'low') this.pendingStep = true; // v125: preserve selected texture/render quality; no automatic softening
      }
      return;
    }
    this.ratioCheckT = 0;
    if (this.pendingStep) {
      this.pendingStep = false;
      this.save.quality = this.save.quality === 'high' ? 'medium' : 'low';
      writeSave(this.save);
      this.applyQuality(this.save.quality);
      const qs = document.getElementById('qualitySelect') as HTMLSelectElement | null;
      if (qs) qs.value = this.save.quality;
      return;
    }
    if (this.pendingCut) {
      this.pendingCut = false;
      this.resScale = Math.max(0.8, this.resScale - 0.1);
      const q = this.save.quality;
      const dpr = window.devicePixelRatio || 1;
      const base = q === 'low' ? 1 : q === 'medium' ? Math.min(dpr, 1.6) : Math.min(dpr, 2);
      const want = Math.max(1, base * this.resScale);
      if (Math.abs(want - this.pr) > 0.05) { this.pr = want; this.renderer.setPixelRatio(want); this.resize(); }
    }
  }

  private applyQuality(quality: GraphicsQuality) {
    const dpr = window.devicePixelRatio || 1;
    const ratio = quality === 'low' ? Math.min(dpr, 1.5) : Math.min(dpr, 2); // v136: Low was 1.0 = blurry on phones
    document.body.dataset.q = quality;
    this.renderer.setPixelRatio(ratio); this.pr = ratio; this.resize(); this.resScale = 1;
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog) fog.far = quality === 'low' ? 125 : quality === 'medium' ? 155 : 175;
    this.sets?.setEnabled(quality !== 'low'); // the big scenery models are skipped on low graphics
  }

  private startGame() {
    this.ensureTrap();
    if (!this.ready) return;
    this.applyMap(); // v135: a map that finished loading while the menu was not showing is put on before the run starts
    this.spawner.reset();
    audio.start(); // v144: the run-start jingle
    this.endPower(true);
    this.dist = 0;
    this.elapsed = 0;
    this.speed = C.BASE_SPEED * 0.7;
    this.kmShown = 0;
    window.setTimeout(() => { if (this.state === 'run') this.toast('GOOD LUCK', 1600, 'info'); }, 600);
    this.rideCoolT = 0;
    this.coinsRun = 0;
    this.x2Coins = this.save.x2Run; this.pendingBoost = this.save.boost;
    if (this.x2Coins || this.pendingBoost) { this.save.x2Run = false; this.save.boost = ''; writeSave(this.save); }
    this.goldRun = 0;
    this.score = 0;
    this.runId = Date.now();
    this.shake = 0;
    this.deadT = 0; this.viewCleared = false;
    this.newBestRun = false;
    this.paused = false;
    this.buf = null;
    this.invuln = 0;
    this.clearShield();
    this.stumbleT = 0;
    this.hitSlowT = 0;
    this.reviveCount = 0;
    this.coinsBanked = 0;
    this.bonusScore = 0;
    this.coinMilestone = 0; this.coinBuzzAt = -1;
    this.distAcc = 0;
    this.player.setMenu();
    this.player.startRun();
    this.state = 'run';
    this.show('menu', false);
    this.show('over', false);
    this.show('pause', false);
    this.show('tutorial', false);
    this.show('hud', true);
    this.updateHud(true);
    audio.unlock();
    audio.startMusic();
  }

  private toMenu() {
    if (this.state === 'run') {
      // quitting from the pause screen mid-run: bank the coins / best score collected so far (they were lost before)
      this.save.coins += this.coinsRun - this.coinsBanked;
      this.coinsBanked = this.coinsRun;
      if (this.score > this.save.best) this.save.best = this.score;
      writeSave(this.save);
    }
    this.spawner.menuScene();
    this.player.setMenu();
    this.state = 'menu';
    this.paused = false;
    audio.stopMusic();
    this.show('hud', false);
    this.show('over', false);
    this.show('pause', false);
    this.show('tutorial', false);
    this.show('menu', true);
    this.refreshMenu();
  }

  private setPaused(p: boolean) {
    if (this.state !== 'run' || this.paused === p) return;
    this.paused = p;
    this.show('pause', p);
    // Reset the frame clock on both edges so time spent in the overlay is never
    // integrated into gameplay when Android throttles requestAnimationFrame.
    this.clock.start();
    if (p) audio.suspend();
    else audio.resume();
  }

  private deadHit?: Obstacle;
  private crash(hit?: Obstacle) {
    this.state = 'dead';
    this.spawner.stopMoving(); // the train that hit the runner stops
    this.endPower(true);
    this.clearShield();
    this.deadHit = hit && (hit.kind === 'train' || hit.kind === 'container') ? hit : undefined;
    if (this.deadHit) this.player.z = THREE.MathUtils.clamp(this.deadHit.z + this.deadHit.len / 2 + 0.9, 0, 4);
    this.deadT = 0; this.viewCleared = false;
    this.shake = 0.5;
    this.player.die(!!this.deadHit);
    const why = document.getElementById('overWhy'); // small line on the game-over card: what killed the runner (helps to report bugs)
    if (why) why.textContent = `hit: ${hit ? hit.kind : 'power'} | y ${this.player.y.toFixed(1)} | floor ${this.player.floorY.toFixed(1)} | speed ${this.speed.toFixed(0)}`;
    audio.stopMusic();
    audio.crash();
    this.vibrate(220);
    this.save.coins += this.coinsRun - this.coinsBanked; // revive ke baad dobara na jodein
    this.coinsBanked = this.coinsRun;
    if (this.score > this.save.best) {
      this.save.best = this.score;
      this.newBestRun = true;
    }
    writeSave(this.save);
  }

  // ------------------------------------------------------------- update

  private update(dt: number) {
    if (this.state !== 'run') {
      this.player.setBlink(false, 0);
      this.dog.reset();
      this.sets.reset();
      if (this.state === 'dead') this.police.hide();
    }
    if (this.state === 'run' && !this.paused) {
      this.elapsed += dt;
      const ramp = Math.min(1, this.elapsed / 3);
      const base = Math.min(C.MAX_SPEED, C.BASE_SPEED + this.elapsed * C.RAMP);
      this.hitSlowT = Math.max(0, this.hitSlowT - dt);
      const slowF = this.hitSlowT > 0 ? 0.45 + 0.55 * (1 - this.hitSlowT / 1.4) : 1; // drops to 45% then speeds back up
      // 2x power-up = 2x SPEED: eases up to double and, when it ends, eases back to the normal speed of that moment
      this.boostF += ((this.power?.type === 'double' ? 2 : 1) - this.boostF) * (1 - Math.exp(-dt * 2.5));
      this.speed = Math.min(C.MAX_SPEED * 1.7, base * (0.7 + 0.3 * ramp) * slowF * (this.power?.type === 'bike' ? (bikeDef(this.save.bike)?.speed ?? 1.2) : this.power?.type === 'jetpack' ? 1.12 : 1) * this.statMul(0, 0.04) * this.boostF);
      const dz = this.speed * dt;
      this.dist += dz;
      if (this.pendingBoost) { this.takePower(this.pendingBoost as Boost); this.pendingBoost = ''; }
      this.distAcc += dz;
      if (this.distAcc >= 10) {
        const m = Math.floor(this.distAcc / 10) * 10;
        this.distAcc -= m;
        this.trackMission('dist', m);
      }
      this.world.update(dz);
      this.sets.update(dz); // tunnel / station / coach / bridge scenery now and then
      this.spawner.update(dz, dt, this.dist, this.speed);
      this.walk(dt, dz);
      this.player.floorY = this.spawner.surfaceAt(this.player.x, this.player.y, this.player.previousSupport());
      this.player.update(dt, this.speed);
      if (this.elapsed > 0.1 && this.elapsed - dt <= 0.1) { audio.policeWhistle(); audio.bark(); } // start of a run
      this.dog.update(dt, this.speed, this.player, this.stumbleT > 0 || this.elapsed < 5); // chases for the 5 s after a stumble
      this.police.chase(dt, this.player.x, this.player.floorY < 0.05 && this.player.hover <= 0, this.stumbleT > 0 || this.elapsed < 5); // v153: the police is seen behind the runner at the start of a run
      this.updatePower(dt);
      // footsteps: one per stride while running on the ground (not while sliding, flying or riding)
      this.stepT -= dt;
      if (this.stepT <= 0) {
        const riding = this.power?.type === 'jetpack' || this.power?.type === 'bike' || this.power?.type === 'hoverboard';
        if (this.player.canJump() && this.player.slideT <= 0 && !riding) audio.step();
        this.stepT = THREE.MathUtils.clamp(5.6 / Math.max(this.speed, 12), 0.16, 0.34);
      }
      if (this.buf) {
        this.bufT -= dt;
        if (this.bufT <= 0) this.buf = null;
        else if (this.buf === 'jump' ? this.player.canJump() : this.player.canSlide()) {
          const b = this.buf;
          this.buf = null;
          this.act(b);
        }
      }

      const h = this.player.hitHeight;
      const got = this.spawner.collect(this.player.x, this.player.y, h);
      if (got > 0) {
        this.trackMission('coins', got);
        this.coinsRun += got * (this.weeklyDoubleCoins || this.x2Coins ? 2 : 1);
        audio.coin();
        if (this.elapsed - this.coinBuzzAt > 0.15) { this.coinBuzzAt = this.elapsed; this.vibrate(10); } // short, not on every coin of a line
        this.sparkle();
        // coin meter: har 100 coins par bonus
        const ms = Math.floor(this.coinsRun / 100);
        if (ms > this.coinMilestone) {
          this.coinMilestone = ms;
          this.bonusScore += 1000;
          this.toast('COIN METER +1000');
          audio.milestone();
          this.vibrate([40, 40, 40]);
        }
      }
      this.score = Math.floor((Math.floor(this.dist) + this.coinsRun * 10 + this.bonusScore) * multiplierFor(this.save.missionSet) * this.statMul(3, 0.04) * (this.save.dog === 'beagle' ? 1.1 : 1));
      this.invuln = Math.max(0, this.invuln - dt);
      const km = Math.floor(this.dist / 1000);
      if (km > this.kmShown) { this.kmShown = km; this.toast(`${km * 1000} METERS`, 1800, 'info'); audio.milestone(); }
      if (this.skyFall) {
        const down = this.player.y <= this.player.floorY + 0.05;
        const clear = !this.spawner.collides(this.player.x, this.player.y, this.player.hitHeight);
        if (down && clear) { this.skyFall = false; this.player.skyLand = false; this.invuln = Math.max(this.invuln, 1.2); }
        else this.invuln = Math.max(this.invuln, 0.5);
      }
      this.player.setBlink(this.invuln > 0.35, this.elapsed); // hide-and-seek blink while protected (after a hoverboard / bike crash, revive)
      this.stumbleT = Math.max(0, this.stumbleT - dt);
      const hit = this.invuln <= 0 ? this.spawner.collides(this.player.x, this.player.y, h) : null;
      if (hit && (this.power?.type === 'hoverboard' || this.power?.type === 'bike')) {
        this.breakRide(); // the board / bike takes the hit instead of the runner (Subway Surfers rule)
      } else if (hit && this.shieldT > 0) {
        this.breakShield(); // v82: the shield takes the hit
      } else if (hit) {
        // Subway Surfers rule: scraping the SIDE of something while changing lane = stumble (go back, keep running).
        // Running into the FRONT of a train / barrier, or a second hit within 5 s, ends the run.
        const front = hit.pz + hit.len / 2; // end of the obstacle that faces the player (one frame ago)
        const alongside = front > C.PLAYER_HD + 0.6; // its front had already passed the player: a side scrape
        const side = alongside && this.player.laneOffset() > 0.45 && this.player.prevLane !== this.player.lane;
        if (side && this.stumbleT <= 0) {
          this.player.bounce();
          this.stumbleT = 5;
          audio.policeWhistle();
          this.invuln = 0.4;
          this.shake = 0.3;
          this.hitSlowT = 1.4;
          audio.thud();
          this.vibrate(80);
        } else this.crash(hit);
      }
      this.hudT -= dt;
      if (this.hudT <= 0) this.updateHud();
    } else if (this.state === 'dead') {
      this.player.setBlink(false, 0);
      this.deadT += dt;
      if (this.deadT > 0.5) { this.viewCleared = true; this.spawner.clearView(-16, 6); } // v139: every frame (not once): a moving train / car or a coin that arrives later can never enter the Game Over view
      this.speed *= Math.exp(-dt * 6);
      const dz = this.speed * dt;
      this.world.update(dz);
      this.spawner.update(dz, dt, this.dist, 0);
      if (this.deadHit) {
        // the runner falls IN FRONT of the train, never inside it
        const front = this.deadHit.z + this.deadHit.len / 2 + 0.9;
        this.player.z = THREE.MathUtils.clamp(Math.max(this.player.z, front), 0, 4);
      }
      this.player.update(dt, 0);
      if (this.deadT > 1.7 && $('over').classList.contains('hidden')) this.showGameOver();
    } else if (this.state === 'menu') {
      this.spawner.update(0, dt, 0, 0); // side trains keep passing behind the menu
      this.walk(dt, 0);
      this.player.dancing = this.menuTab === 'characters';
      // v138: the hero stands ON the chakra and turns with it (Lucky Spin drives the angle while the wheel runs)
      const onChakra0 = this.menuTab === 'play' || this.menuTab === 'shop' || this.menuTab === 'missions' || this.menuTab === 'settings' || this.menuTab === 'maps' || this.menuTab === 'exchange' || this.menuTab === 'rewards';
      if (onChakra0) { if (this.spinAngle !== null) this.chakra.rotation.y = this.spinAngle; else this.chakra.rotation.y += dt * 0.3; }
      this.player.chakraYaw = onChakra0 ? this.chakra.rotation.y : null;
      this.player.update(dt, 0);
      // v49: on the Heroes page the runner stands ON the podium (its top is 0.48), never inside it
      if (this.menuTab === 'characters') this.player.root.position.y += 0.5 - C.FLOOR_Y;
      this.police.hide(); this.dog.reset(); // v62: the menu shows only the hero, standing in the middle of the ring
      const onChakra = this.menuTab === 'play' || this.menuTab === 'shop' || this.menuTab === 'missions' || this.menuTab === 'settings' || this.menuTab === 'maps' || this.menuTab === 'exchange' || this.menuTab === 'rewards';
      this.chakra.visible = onChakra;
      if (onChakra) { this.player.root.position.y += this.chakraH; this.chakra.position.set(this.player.root.position.x, C.FLOOR_Y, this.player.root.position.z); }
      this.menuRing.visible = false;
      this.podium.visible = this.menuTab === 'characters';
      if (this.podium.visible) { this.podium.position.x = this.player.root.position.x; this.podium.position.z = this.player.root.position.z; }
    }
    // v73: the menu podiums never follow the runner into a race or the game over screen
    if (this.state !== 'menu') { this.chakra.visible = false; this.menuRing.visible = false; if (this.podium) this.podium.visible = false; }
    this.updateCamera(dt);
    this.placePlay();
  }

  // v145: the PLAY button is written on the chakra the hero stands on (flat on its top, in front of his feet)
  private chakraDims?: { r: number; top: number };
  private playHome?: { parent: HTMLElement; next: ChildNode | null };
  private playClock = 0;
  private placePlay() {
    const b = $('playBtn');
    const now = performance.now();
    const dt = this.playClock ? Math.min(0.1, (now - this.playClock) / 1000) : 0.016;
    this.playClock = now;
    const on = this.state === 'menu' && this.menuTab === 'play' && this.chakra.visible && !$('menu').classList.contains('panel-open');
    if (!on) {
      this.playDecal.hide();
      if (b.classList.contains('onChakra')) { b.classList.remove('onChakra'); b.style.cssText = ''; }
      if (this.playHome) { this.playHome.parent.insertBefore(b, this.playHome.next); this.playHome = undefined; } // back into the bottom bar
      return;
    }
    // v147: while it is written on the chakra the button lives directly in the full-screen #menu overlay, so its position is plain viewport coordinates
    const menuEl = $('menu');
    if (b.parentElement !== menuEl) { this.playHome = { parent: b.parentElement as HTMLElement, next: b.nextSibling }; menuEl.appendChild(b); }
    // v160: the whole chakra is the tap area; the PLAY pill (CSS ::after) sits on its front edge, always below the shoes
    const R = 1.32 * this.chakra.scale.x;
    const p = this.chakra.position;
    const topY = p.y + 0.4 * this.chakra.scale.x;
    this.camera.updateMatrixWorld();
    const W = window.innerWidth, H = window.innerHeight;
    const scr = (x: number, y: number, z: number) => { const v = new THREE.Vector3(x, y, z).project(this.camera); return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H }; };
    const l = scr(p.x - R * 1.1, topY, p.z), r = scr(p.x + R * 1.1, topY, p.z);
    const top = scr(p.x, topY, p.z - R * 1.15).y, bottom = scr(p.x, p.y, p.z + R * 1.14).y;
    const feet = scr(p.x, topY, p.z + 0.35).y, rim = scr(p.x, topY, p.z + R).y;
    const w = Math.max(200, r.x - l.x);
    const pillTop = Math.max(feet + 10, rim - 34);
    const height = Math.max(bottom, pillTop + 96) - top;
    // PLAY chakra ke upar flat chipka hua, joote ke neeche/aage
    const s = this.chakra.scale.x;
    this.playDecal.setText(b.textContent || 'PLAY', b.classList.contains('wait'));
    this.playDecal.place(p.x, topY + 0.015, p.z, 2.64 * s, dt, this.chakra.rotation.y);
    b.classList.add('onChakra');
    b.style.setProperty('--tapW', `${Math.round(w)}px`);
    b.style.setProperty('--tapH', `${Math.round(height)}px`);
    b.style.setProperty('--pillTop', `${Math.round(pillTop - top)}px`);
    b.style.left = `${Math.round((l.x + r.x - w) / 2)}px`;
    b.style.top = `${Math.round(top)}px`;
  }

  // ------------------------------------------------------------ power-ups
  private power: { type: Exclude<PowerType, 'token'>; t: number; dur: number } | null = null;
  private skyT = 0;
  private boostF = 1; // current speed factor of the 2x power-up (1 = normal)
  private static readonly POWER_TIME: Record<Exclude<PowerType, 'token'>, number> = { magnet: 25, jetpack: 13, hoverboard: 20, bike: 14, double: 10, sneakers: 12, shield: 20 };

  private rideCoolT = 0;
  /** double tap while running: the hoverboard / bike you bought and equipped (Shop) starts, once every 30 s */
  private useRide() {
    if (this.state !== 'run' || this.paused || this.power || this.resuming) return;
    if (this.elapsed < this.rideCoolT) return;
    // v32: the hoverboard (with the skin chosen in the Shop) is always there; if you bought and equipped the bike, the bike comes instead
    const ride: 'hoverboard' | 'bike' = 'hoverboard'; // v136: bikes removed // use the equipped ride on double-tap; never spawn a road pickup
    this.rideCoolT = this.elapsed + 30;
    this.takePower(ride);
  }

  // ---- v82: Shield = its own state (works together with magnet / jetpack / ...): absorbs ONE hit, also frees the runner from police and dog
  private shieldT = 0;
  private shieldBubble: THREE.Mesh | null = null;
  private giveShield() {
    audio.shield();
    this.trackMission('powers', 1);
    this.shieldT = Game.POWER_TIME.shield * (this.save.dog === 'husky' ? 1.3 : 1);
    this.stumbleT = 0; // a shield picked up during a chase ends the chase (police and dog leave)
    // v137: keep the road shield pickup and its one-hit protection, but do not wrap the hero in the oversized bubble.
  }
  private clearShield() {
    this.shieldT = 0;
    if (this.shieldBubble) { this.shieldBubble.visible = false; this.shieldBubble.removeFromParent(); }
    document.getElementById('shield')?.classList.add('hidden');
  }
  /** the shield takes the hit: it pops, the runner hops into a free lane (if any) and is safe for a moment; police and dog are gone */
  private breakShield() {
    const h = this.player.hitHeight;
    this.clearShield();
    for (const d of [-1, 1]) {
      const nl = this.player.lane + d;
      if (nl < 0 || nl >= C.LANES.length) continue;
      if (!this.spawner.collides(C.LANES[nl], this.player.y, h)) {
        if (d < 0) this.player.moveLeft(); else this.player.moveRight();
        break;
      }
    }
    this.stumbleT = 0;
    this.invuln = Math.max(this.invuln, 2.5);
    this.shake = 0.45;
    audio.shield();
    this.vibrate(80);
    this.toast('SHIELD SAVED YOU!', 1400, 'info');
  }
  private updateShield(dt: number) {
    if (this.shieldT <= 0) return;
    this.shieldT -= dt;
    if (this.shieldT <= 0) { this.clearShield(); return; }
    // The shield is intentionally visualized only in the HUD; no large bubble around the hero.
    const box = document.getElementById('shield');
    if (box) { box.classList.remove('hidden'); ($('sfill') as HTMLElement).style.width = `${Math.max(0, Math.min(100, (this.shieldT / Game.POWER_TIME.shield) * 100))}%`; }
  }

  private takePower(type: Exclude<PowerType, 'token'>) {
    if (type === 'shield') { this.giveShield(); return; }
    const rates: Record<string, number> = { magnet: 1, jetpack: 1.25, hoverboard: 0.85, bike: 0.95, double: 1.5, sneakers: 1.15 };
    audio.power(rates[type] ?? 1);
    this.vibrate(45);
    this.trackMission('powers', 1);
    this.endPower(false);
    const dur = Game.POWER_TIME[type] * (type === 'magnet' ? this.statMul(1) : type === 'jetpack' ? this.statMul(2) : type === 'double' ? this.statMul(0) : 1)
      * (type === 'magnet' && this.save.dog === 'dalmatian' ? 1.25 : type === 'double' && this.save.dog === 'terrier' ? 1.15 : 1);
    this.power = { type, t: dur, dur };
    if (type === 'jetpack') {
      audio.jet();
      this.player.setRide('jetpack');
      this.player.hover = JET_HEIGHT;
      this.spawner.clearOverhead(-12); // v117: take-off: no beam right above the runner
      this.skyT = 0;
      // a long coin line is there from the very first second (the regular lines below start at -77 m): fill -11 .. -75 m now
      // two lines per lane now (-11 .. -73 m); the regular line, one line-length further, is spawned at -77 m by updatePower
      for (const z0 of [-11, -11 - SKY_COUNT * SKY_GAP]) this.spawner.addSkyPattern(JET_HEIGHT + 0.9, z0);
    } else if (type === 'hoverboard' || type === 'bike') {
      if (type === 'hoverboard') {
        // the board you bought / chose; a hoverboard pick-up without one bought uses the first board
        const def = boardDef(this.save.board) ?? BOARDS[0];
        const bm = this.assets.boards[def.id];
        this.player.setBoard(bm, (bm?.userData?.deck as number | undefined) ?? def.deck, !!def.skate);
      }
      if (type === 'bike') { const bd = bikeDef(this.save.bike) ?? BIKES[0]; this.player.setBike(this.assets.bikes[bd.id], bd); }
      this.player.setRide(type);
    }
    else if (type === 'sneakers') this.player.jumpBoost = 1.55; // super sneakers: higher jumps (reach roofs, cross gaps)
  }

  /** Hoverboard / bike absorbs one crash: it breaks, the runner hops to a free lane (if any) and is safe for a moment. */
  private breakRide() {
    const h = this.player.hitHeight;
    this.endPower(false);
    for (const d of [-1, 1]) {
      const nl = this.player.lane + d;
      if (nl < 0 || nl >= C.LANES.length) continue;
      if (!this.spawner.collides(C.LANES[nl], this.player.y, h)) {
        if (d < 0) this.player.moveLeft();
        else this.player.moveRight();
        break;
      }
    }
    this.player.kick(); // Flying Bicycle Kick as the board / bike breaks (ground only)
    this.invuln = Math.max(this.invuln, 2.5); // enough to get clear of a train front
    this.shake = 0.45;
    audio.thud();
  }

  /** @param silent true when a run starts / ends (no landing protection needed) */
  private endPower(silent: boolean) {
    const p = this.power;
    this.power = null;
    this.spawner.setMagnet(false, 0, 0);
    this.player.hover = 0;
    this.player.jumpBoost = 1;
    if (silent) this.boostF = 1;
    this.player.setRide(null);
    this.skyFall = !silent && p?.type === 'jetpack';
    this.player.skyLand = this.skyFall;
    if (!silent && p?.type === 'jetpack') this.spawner.clearOverhead(-(Math.max(this.speed, 12) * 1.4 + 10)); // v117: fall from 19 m takes ~1.2 s: no beams in the landing zone
    if (p && !silent && p.type !== 'magnet' && p.type !== 'double' && p.type !== 'sneakers') this.invuln = Math.max(this.invuln, p.type === 'jetpack' ? 1.6 : 1.0); // safe landing
  }

  private updatePower(dt: number) {
    this.updateShield(dt);
    const got = this.spawner.collectPower(this.player.x, this.player.y);
    if (got === 'token') {
      this.save.tokens += 1; this.goldRun += 1; writeSave(this.save); this.refreshMenu(); audio.gold();
    } else if (got) this.takePower(got);
    const p = this.power;
    if (!p) return;
    p.t -= dt;
    if (p.type === 'magnet') this.spawner.setMagnet(true, this.player.x, this.player.y + 0.9);
    else {
      if (p.type === 'jetpack') this.invuln = Math.max(this.invuln, 0.3); // only the jetpack (flying above everything) is untouchable
      if (p.type === 'jetpack') {
        this.skyT -= dt;
        if (this.skyT <= 0) {
          this.skyT = (SKY_COUNT * SKY_GAP) / Math.max(this.speed, 8); // exactly one line-length of travel: the next line starts where the last one ended
          this.spawner.addSkyPattern(JET_HEIGHT + 0.9); // coins up in the sky: lines / waves / zigzag
        }
      }
      // it only blinks in the last 2 seconds as a warning, it never disappears before that
      this.player.setRideVisible(p.t > 2 || Math.floor(p.t * 6) % 2 === 0);
    }
    if (p.t <= 0) this.endPower(false);
  }

  private updateHud(force = false) {
    this.hudT = 0.08;
    $('score').textContent = String(this.score).padStart(6, '0');
    $('coins').textContent = String(this.coinsRun);
    $('goldRun').textContent = String(this.goldRun);
    $('multPill').textContent = `x${multiplierFor(this.save.missionSet)}`;
    const mv = this.coinsRun % 100;
    const fillEl = $('cmeterFill');
    if (mv < this.lastMeter) { fillEl.style.transition = 'none'; fillEl.style.width = '0%'; } else fillEl.style.transition = 'width .2s ease-out';
    if (mv !== this.lastMeter) fillEl.style.width = `${mv}%`;
    this.lastMeter = mv;
    if (force) $('score').textContent = '000000';
    const box = document.getElementById('power');
    if (box) {
      const cur = this.power;
      box.classList.toggle('hidden', !cur);
      if (cur) {
            const pic = (n: string) => `<img src="ui/op/T_OPI_${n}.webp" alt="">`; // v84: the game's 3D icons (hoverboard / bike / sneakers have none: emoji stays)
            const icons: Record<string, string> = { magnet: pic('Magnet'), jetpack: pic('Rocket'), hoverboard: '\u{1F6F9}', bike: '\u{1F6F5}', double: `${pic('Energy')}<span>2×</span>`, sneakers: '\u{1F45F}', shield: pic('Shield') };
            const html = icons[cur.type] ?? '';
            if ($('powerIcon').dataset.k !== cur.type) { $('powerIcon').innerHTML = html; $('powerIcon').dataset.k = cur.type; }
        $('pfill').style.width = `${Math.max(0, Math.min(100, (cur.t / cur.dur) * 100))}%`;
      }
    }
  }

  private runId = 0;
  private showGameOver() {
    recordRun(this.runId, this.score, this.coinsRun);
    setTimeout(() => { if (this.state === 'dead') showOverDog(this.save.dog, () => audio.bark()); }, 0); // after the card is shown
    this.player.showGameOverPose(); // v125: all crash types transition to the selected hero's sad defeated animation
    $('overScore').textContent = String(this.score);
    $('overBest').textContent = String(this.save.best);
    $('overCoins').textContent = String(this.coinsRun);
    $('newBest').classList.toggle('hidden', !this.newBestRun);
    const btn = $('reviveBtn') as HTMLButtonElement;
    const cost = this.reviveCost();
    const canRevive = this.reviveCount < Game.MAX_REVIVES;
    btn.classList.toggle('hidden', !canRevive);
    btn.disabled = this.save.coins < cost;
    btn.textContent = this.save.coins < cost ? `\u25B6 CONTINUE · NEED ${fmt(cost)} COINS` : `\u25B6 CONTINUE · ${fmt(cost)} COINS`;
    // v125: the live 3D player remains behind the translucent Game Over panel;
    // Player's defeated clip supplies the selected hero's sad/slumped animation.
    this.show('hud', false);
    this.show('over', true);
  }

  private static readonly MAX_REVIVES = 3;
  /** 1st revive 500, 2nd 1000, 3rd 2000 coins (coin(100) x 2^n, coin() = x5) */
  private reviveCost() {
    return coin(100) * 2 ** this.reviveCount;
  }

  /** "Save me": coins de kar wahin se dobara chalo */
  private revive() {
    if (this.state !== 'dead' || this.reviveCount >= Game.MAX_REVIVES) return;
    const cost = this.reviveCost();
    if (this.save.coins < cost) return;
    this.save.coins -= cost;
    writeSave(this.save);
    this.reviveCount++;
    this.spawner.clearAround(-18, 8); // aage peeche ki rukawatein hatao
    this.player.revive();
    this.state = 'run';
    this.deadT = 0; this.viewCleared = false;
    this.deadHit = undefined;
    this.invuln = 3; // 3 sec koi takkar nahi
    this.stumbleT = 0;
    this.hitSlowT = 0;
    this.shake = 0;
    this.show('over', false);
    this.show('hud', true);
    this.updateHud(true);
    audio.startMusic();
  }

  private updateCamera(dt: number) {
    const px = this.player.x;
    // the camera rises together with the runner (ramp, roof, jump) a little faster than it sinks, and follows him fully
    // v36: camera stays steady on jumps; it only follows the floor (ground / train roof) and the jetpack
    const py = this.player.y;
    if (this.state !== 'run' || this.camHigh || this.player.hover > 0 || py <= this.player.floorY + 0.05 || py < this.camBase) this.camBase = py;
    const camTarget = Math.max(this.camBase + (py - this.camBase) * 0.25, py - 3);
    this.camY += (camTarget - this.camY) * (1 - Math.exp(-dt * (camTarget > this.camY ? 10 : 5)));
    const cy = this.camY * 1.0;
    const pos = this.tmpPos;
    const look = this.tmpLook;
    if (this.state !== 'run') this.camHigh = false;
    if (this.state === 'menu') {
      if (this.menuTab === 'characters') {
        pos.set(0.14, 1.9, 3.75); // v59: big runner and podium, left of centre, clear of the card and above the strip
        look.set(0.14, 0.98, 0);
      } else if (this.menuTab === 'play' && this.spinCam) {
        // v138: Lucky Spin: from above and in front, far enough back that the whole prize ring fits the screen width
        const cx = this.player.root.position.x, cz = this.player.root.position.z;
        const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
        const d = Math.max(7, 2.75 / (t * Math.min(1, this.camera.aspect)));
        const el = THREE.MathUtils.degToRad(48);
        look.set(cx, C.FLOOR_Y + 0.55, cz);
        pos.set(cx, C.FLOOR_Y + 0.55 + Math.sin(el) * d, cz + Math.cos(el) * d);
      } else if (this.menuTab === 'play') {
        // v26: the runner stands on the left of the screen (camera moved to the right), a little below the middle; a bit of ground is lowered into view so there is less sky
        pos.set(0.1, 2.0, 4.9);
        look.set(0.1, 1.2, 0);
      } else if (this.menuTab === 'shop' || this.menuTab === 'missions' || this.menuTab === 'maps' || this.menuTab === 'exchange' || this.menuTab === 'rewards') {
        pos.set(1.15, 1.9, 12.4); // v66: the Shop list starts higher: the whole hero and his platform stay above the tabs
        look.set(1.15, -2.45, 0);
      } else if (this.menuTab === 'settings' || this.menuTab === 'missions' || this.menuTab === 'shop') {
        pos.set(0.95, 1.9, 8.2); // hero stands top left, above the settings rows
        look.set(0.95, -0.9, 0);
      } else {
        // a panel covers the lower half: step back so the whole runner is in the top left
        pos.set(0.9, 1.9, 7.4);
        look.set(0.9, -0.1, 0);
      } // close: the runner fills about half of the screen height (was 6.2 m away = a third); a little above him so he sits low, clear of the logo
    } else if (this.state === 'dead') {
      // v129: camera in FRONT of the hero (he runs towards -z). It follows the hero's real bounding box, so the face and the sad
      // pose stay in the frame even when the defeated clip moves or lowers the body.
      // v133: fixed, bounding-box-free framing (the box included flames / shadow planes and sent the camera to the ground).
      // Camera in front of the hero at chest height, aimed lower so he sits in the open space between the banner and the score cards.
      const fy = this.player.floorY + 0.95;
      pos.set(px, fy + 0.35, this.player.z - 5.3);
      look.set(px, fy - 0.8, this.player.z);
    } else {
      // Subway-Surfer style chase camera: higher and further back
      // the camera stays in the runner's own lane (the lane next to it can hold a train that passes right beside the camera)
      // on foot the camera never rises above 4.3 m of lift (7.4 m high): above that it would fly into the overhead arm / wires and the
      // footbridges, and it looks up at the runner instead. With the jetpack (flight height 15.5 m, above everything) it follows him all the way
      // up and, while he falls back down, until he is below 5 m again (so the camera never jumps).
      if (this.player.hover > 0) this.camHigh = true;
      else if (this.player.y < 5) this.camHigh = false;
      const lift = this.camHigh ? cy : Math.min(cy, 4.3);
      const up = this.camHigh ? 0 : THREE.MathUtils.clamp((cy - 4.3) / 6, 0, 1);
      const onRoof = this.player.floorY > 1 && this.player.hover <= 0 ? 1 : 0; // v34: on a train roof the camera goes higher and looks further ahead, so the view is never blocked
      const onBoard = this.power?.type === 'hoverboard' ? 1 : 0; // v40: higher camera on the board, so the track ahead stays visible
      pos.set(px, 3.1 + lift + 0.5 * onRoof + 2.6 * onBoard, 5.4 + 0.6 * onRoof + 1.8 * onBoard); // v136: higher and a bit further back on the hoverboard: the track ahead is easy to see
      look.set(px * 0.7, 1.3 + cy - 0.3 * onBoard, -12 + 7 * up - 8 * onRoof);
    }
    const k = 1 - Math.exp(-dt * (this.state === 'menu' ? 4 : 10));
    this.camPos.lerp(pos, k);
    this.camLook.lerp(look, k);
    this.camera.position.copy(this.camPos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 1.5);
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.5;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.5;
    }
    this.camera.lookAt(this.camLook);
    this.world.setWireFade(this.camera.position.y);
    this.skyDome.position.copy(this.camera.position);
  }
}
