// Sound effects: mp3 files in public/audio/ (coin, jump, slide, thud, crash, die, start, step, click, horn, whoosh, jet) + music.mp3 (background).
// To use your own recordings replace a file with the same name, then check its row in CUT below.
type Sfx = 'coin' | 'coinold' | 'shield' | 'jump' | 'slide' | 'thud' | 'crash' | 'die' | 'start' | 'step' | 'click' | 'horn' | 'whoosh' | 'jet' | 'bark' | 'whistle' | 'police' | 'ambulance' | 'shipHorn';
const NAMES: Sfx[] = ['coin', 'coinold', 'shield', 'jump', 'slide', 'thud', 'crash', 'die', 'start', 'step', 'click', 'horn', 'whoosh', 'jet', 'bark', 'whistle', 'police', 'ambulance', 'shipHorn'];

/**
 * The useful part of every file: `at` = where it starts (s), `dur` = how long it plays (s, then a short fade-out),
 * `gain` = levels all files to the same peak (0.7). Measured from the supplied files; several of them carry long silent
 * tails or, like slide.mp3 (3 bursts in 7.7 s), more than one take.
 */
const CUT: Record<Sfx, { at: number; dur: number; gain: number }> = {
  coin: { at: 0, dur: 0.18, gain: 0.7 }, // v89: the owner's retro coin (driken5482), 0.18 s, already at full level
  coinold: { at: 0.17, dur: 0.4, gain: 2.33 }, // v89: the previous coin sound, now used for gold bars and milestones
  shield: { at: 0, dur: 0.88, gain: 0.7 }, // v89: freesound_community shield-guard, 0.89 s
  jump: { at: 0.04, dur: 0.56, gain: 1.27 },
  slide: { at: 0, dur: 0.624, gain: 1.05 }, // v137: owner's new short slide whoosh; starts immediately
  thud: { at: 0.31, dur: 0.7, gain: 0.48 },
  crash: { at: 0.21, dur: 1.0, gain: 0.66 },
  die: { at: 0.09, dur: 0.32, gain: 0.89 },
  start: { at: 0, dur: 1.3, gain: 2.38 },
  step: { at: 0.13, dur: 0.3, gain: 12 },
  click: { at: 0.1, dur: 0.25, gain: 0.72 },
  whoosh: { at: 0.05, dur: 0.32, gain: 0.64 },
  jet: { at: 0.09, dur: 0.8, gain: 0.87 },
  horn: { at: 0, dur: 0.9, gain: 0.82 },
  bark: { at: 0, dur: 1.032, gain: 0.9 },
  whistle: { at: 0, dur: 0.914, gain: 0.85 },
  police: { at: 0, dur: 3.72, gain: 0.65 },
  ambulance: { at: 0, dur: 5.5, gain: 0.55 },
  shipHorn: { at: 0, dur: 1.28, gain: 0.85 },
};
const MUSIC_VOL = 0.35;

class AudioManager {
  private ctx?: AudioContext;
  private master?: GainNode;
  private raw = new Map<Sfx, Promise<ArrayBuffer | undefined>>();
  private buffers = new Map<Sfx, AudioBuffer>();
  private decoding = false;
  muted = false;
  musicEnabled = true;
  private music?: HTMLAudioElement;
  private musicLoading = false;
  private musicWanted = false; // a run is on
  private suspended = false; // paused / tab hidden

  constructor() {
    // download the tiny files right away: no audio context is needed for that
    for (const n of NAMES) {
      this.raw.set(
        n,
        fetch(`audio/${({
          coinold: 'coin_old', bark: 'dog', whistle: 'police-whistle', police: 'police-siren',
          ambulance: 'ambulance-siren', shipHorn: 'ship-horn',
        } as Partial<Record<Sfx, string>>)[n] ?? n}.mp3`)
          .then((r) => (r.ok ? r.arrayBuffer() : undefined))
          .catch(() => undefined),
      );
    }
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.prepareMusic();
    if (this.musicWanted) this.syncMusic(); // a browser may refuse play() outside a tap: try again on the next one
    if (!this.decoding) {
      this.decoding = true;
      const ctx = this.ctx;
      for (const n of NAMES) {
        this.raw
          .get(n)
          ?.then((ab) => (ab ? ctx.decodeAudioData(ab.slice(0)) : undefined))
          .then((b) => {
            if (b) this.buffers.set(n, b);
          })
          .catch(() => {});
      }
    }
  }

  suspend() {
    this.suspended = true;
    this.syncMusic();
    if (this.ctx?.state === 'running') void this.ctx.suspend().catch(() => {});
  }

  resume() {
    this.suspended = false;
    this.syncMusic();
    if (this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => {});
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.02);
    this.syncMusic();
  }

  /** Background music is loaded as a blob: <audio> needs HTTP range requests, which a service-worker cache cannot answer on every browser. */
  private prepareMusic() {
    if (this.music || this.musicLoading) return;
    this.musicLoading = true;
    // v85: two race tracks, one picked at random each time the game opens; if the rock one cannot be fetched the original is used
    const first = Math.random() < 0.5 ? 'audio/music-rock.mp3' : 'audio/music.mp3';
    fetch(first)
      .then((r) => (r.ok || first === 'audio/music.mp3' ? r : fetch('audio/music.mp3')))
      .catch(() => fetch('audio/music.mp3'))
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('music.mp3 ' + r.status))))
      .then((b) => {
        const m = new Audio();
        m.src = URL.createObjectURL(b);
        m.loop = true;
        m.volume = MUSIC_VOL;
        this.music = m;
        this.syncMusic();
      })
      .catch((e) => {
        this.musicLoading = false; // tried again on the next tap
        console.warn('[Audio] music not loaded', e);
      });
  }

  /** Music plays only while a run is on, music is enabled, sound is not muted and the game is not paused / hidden. */
  private syncMusic() {
    const should = this.musicWanted && this.musicEnabled && !this.muted && !this.suspended;
    const m = this.music;
    if (should) {
      this.prepareMusic();
      if (m && m.paused) void m.play().catch(() => {});
    } else if (m && !m.paused) m.pause();
  }

  private play(n: Sfx, vol = 1, rate = 1) {
    if (!this.ctx || !this.master) return;
    const b = this.buffers.get(n);
    if (!b) return;
    const c = CUT[n];
    const now = this.ctx.currentTime;
    const real = c.dur / rate; // seconds it really lasts (pitched sounds are shorter / longer)
    const level = vol * c.gain;
    const fadeOut = Math.min(0.06, real * 0.4);
    const s = this.ctx.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(level, now + 0.004); // no click at the start
    g.gain.setValueAtTime(level, now + real - fadeOut);
    g.gain.linearRampToValueAtTime(0, now + real); // nor at the end
    s.connect(g).connect(this.master);
    s.start(now, c.at, c.dur);
  }

  /** gold bar: two higher pings so it sounds different from a coin */
  gold() {
    this.play('coinold', 1, 1.35);
    window.setTimeout(() => this.play('coinold', 1, 1.8), 90);
  }
  /** Original dog bark recording supplied for Trackoo. */
  bark() { this.play('bark', 0.85); }
  policeWhistle() { this.play('whistle', 0.75); }
  policeSiren() { this.play('police', 0.55); }
  ambulanceSiren() { this.play('ambulance', 0.5); }
  shipHorn() { this.play('shipHorn', 0.8); }
  coin() {
    this.play('coin', 0.9);
  }
  /** v89: shield picked up / shield pops */
  shield() {
    this.play('shield', 1);
  }
  jump() {
    this.play('jump', 0.8);
  }
  slide() {
    this.play('slide', 1.0);
  }
  swish() {
    this.play('whoosh', 0.5);
  }
  horn() {
    this.play('shipHorn', 0.8);
  }
  whoosh() {
    this.play('whoosh', 0.5);
  }
  /** jetpack take-off */
  jet() {
    this.play('jet', 0.7);
  }
  /** hitting a train / barrier head-on: impact, then the sad "die" notes */
  crash() {
    this.play('crash', 1);
    window.setTimeout(() => this.play('die', 0.9), 450);
  }
  /** scraping the side of a train */
  thud() {
    this.play('thud', 1);
  }
  step() {
    this.play('step', 0.45, 0.9 + Math.random() * 0.25);
  }
  click() {
    this.play('click', 0.6);
  }
  start() {
    this.play('start', 0.8);
  }
  /** har power-up ki apni awaaz (ek hi jingle, alag pitch) */
  power(rate: number) {
    this.play('start', 0.8, rate);
  }
  /** coin meter / mission poora hone par */
  milestone() {
    this.play('coinold', 1, 1.5);
    window.setTimeout(() => this.play('coinold', 1, 2), 120);
  }
  setMusicEnabled(enabled: boolean) {
    this.musicEnabled = enabled;
    this.syncMusic();
  }
  /** a run starts (or goes on after a revive): start jingle + the music loop (audio/music.mp3) */
  startMusic() {
    this.musicWanted = true;
    if (this.musicEnabled) this.start();
    this.syncMusic();
  }
  stopMusic() {
    this.musicWanted = false;
    this.syncMusic();
  }
}

export const audio = new AudioManager();
