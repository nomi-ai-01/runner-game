/** v76: the owner's hip-hop track on the Heroes page. Follows the Music / mute settings. */
import { audio } from './audio';

let track: HTMLAudioElement | undefined;
let loading = false;

/** position in the beat, 0..1 (the track is about 100 bpm, first beat at 0 s); a silent clock when it is not playing */
export function beatPhase(): number {
  const t = track && !track.paused ? track.currentTime * (100 / 60) : performance.now() / 600;
  return ((t % 1) + 1) % 1;
}

function load() {
  if (track || loading) return;
  loading = true;
  // loaded as a blob, like the race music: <audio> range requests can fail from the offline cache
  fetch('audio/heroes.mp3')
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
    .then((b) => {
      track = new Audio(URL.createObjectURL(b));
      track.loop = true;
      track.volume = 0.5;
    })
    .catch((e) => {
      loading = false;
      console.warn('[HeroMusic] not loaded', e);
    });
}

const t0 = performance.now();
setInterval(() => {
  // v83: the track is fetched quietly a few seconds after the game is up, so it starts at once when a hero is opened
  if (!track && !loading && document.body.classList.contains('ready') && performance.now() - t0 > 6000) load();
  const panel = document.querySelector<HTMLElement>('[data-menu-panel="characters"]');
  const a = audio as unknown as { musicEnabled: boolean; muted: boolean };
  const want = !!panel && panel.offsetParent !== null && !document.hidden && !(a as unknown as { suspended: boolean }).suspended && a.musicEnabled && !a.muted;
  if (!want) {
    track?.pause();
    return;
  }
  if (track) {
    if (track.paused) track.play().catch(() => {}); // refused until the first tap: tried again
  } else load();
}, 300);

/** v84: crowd clapping when a hero is equipped / unlocked (follows the Sound / mute settings) */
let clapEl: HTMLAudioElement | undefined;
let crowdEl: HTMLAudioElement | undefined;
export function playClap(onStage = false) {
  // crowd noise + clapping only on the Heroes stage; nowhere else in the game
  if (!onStage) return;
  const a = audio as unknown as { muted: boolean };
  if (a.muted) return;
  try {
    clapEl = clapEl ?? new Audio('audio/clap.mp3');
    clapEl.currentTime = 0;
    clapEl.volume = 0.8;
    clapEl.play().catch(() => {});
    // v85: a short cheering crowd on top (6 s, quieter): the stage music keeps playing underneath
    crowdEl = crowdEl ?? new Audio('audio/crowd.mp3');
    crowdEl.currentTime = 0;
    crowdEl.volume = 0.45;
    crowdEl.play().catch(() => {});
  } catch { /* no audio: ignored */ }
}
