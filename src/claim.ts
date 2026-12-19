// v98: one shared "claim" effect for every reward: coins / gold / diamonds fly from the CLAIM button to the counter,
// the counter counts up, a sound plays and a small "Claimed!" message floats up. The save is always written BEFORE this
// runs, so a reward can only be taken once (also after a reload); this file only draws the effect.
import { audio } from './audio';
import { DIA_ICON, fmt } from './economy';

export interface Amounts { coins: number; gold: number; dia: number }
type Cur = keyof Amounts;

const TARGETS: Record<Cur, string[]> = {
  coins: ['menuCoins', 'heroCoins', 'shopCoins', 'setCoins2', 'setCoinsM', 'setCoinsX'],
  gold: ['menuTokens', 'heroGold', 'shopTokens', 'setGold2'],
  dia: ['menuDiamonds'],
};

let styled = false;
function addStyle() {
  if (styled) return;
  styled = true;
  const s = document.createElement('style');
  s.textContent = `
.claim-fly{position:fixed;left:0;top:0;width:30px;height:30px;z-index:100000;pointer-events:none;will-change:transform,opacity;filter:drop-shadow(0 2px 3px #0008)}
.claim-fly.coin{background:url("ui/op/T_OPI_Coin.webp") center/contain no-repeat}
.claim-fly img,.claim-fly svg{width:100%;height:100%;display:block}
.claim-msg{position:fixed;z-index:100001;pointer-events:none;transform:translateX(-50%);padding:6px 16px;border-radius:999px;font:900 16px/1 system-ui,sans-serif;letter-spacing:.06em;color:#fff;background:linear-gradient(#53d84a,#16851d);border:2px solid #d9ffc4;box-shadow:0 3px 0 #0d5a12,0 6px 12px #0007;text-shadow:0 1px 0 #0d5a12;white-space:nowrap}
.claim-bump{animation:claimBump .22s ease-out}
@keyframes claimBump{50%{transform:scale(1.35)}}
.mrow.setclaim{border-color:#ffd75a;background:linear-gradient(#1d3a78,#0a1c44)}
.mrow.setclaim button,.mrow.setclaim .claim{background:linear-gradient(#8cf26a,#1b8a1c);border:2px solid #e6ffc8;box-shadow:0 4px 0 #0d5a12;color:#fff;font-weight:900;border-radius:12px;padding:8px 14px}
.mrow.setclaim{margin:0 auto 8px;width:calc(100% - 14px);box-sizing:border-box;gap:8px}
#setReward{width:100%;box-sizing:border-box}
.mrow.setclaim span{display:block;font-weight:900;font-size:14px;white-space:nowrap}
.mrow.setclaim small{display:flex;align-items:center;gap:4px;white-space:nowrap;opacity:.95;font-weight:800;font-size:13px;margin-top:2px}
.mrow.setclaim small .diaico,.mrow.setclaim small img{width:16px;height:16px}
.mrow.setclaim small .cn{margin:0;width:16px;height:16px}
`;
  document.head.appendChild(s);
}

const isVisible = (e: HTMLElement | null): e is HTMLElement => {
  if (!e) return false;
  const r = e.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  const cv = (e as HTMLElement & { checkVisibility?: () => boolean }).checkVisibility;
  return cv ? cv.call(e) : true;
};
const target = (c: Cur) => TARGETS[c].map((id) => document.getElementById(id)).find(isVisible) ?? null;

function makeIcon(c: Cur): HTMLElement {
  const d = document.createElement('div');
  d.className = 'claim-fly' + (c === 'coins' ? ' coin' : '');
  if (c === 'gold') d.innerHTML = '<img src="tex/goldbar.webp" alt="">';
  else if (c === 'dia') d.innerHTML = DIA_ICON;
  return d;
}

/** small floating "Claimed!" message above a point */
export function claimedMessage(x: number, y: number, text = 'Claimed!') {
  addStyle();
  const m = document.createElement('div');
  m.className = 'claim-msg';
  m.textContent = text;
  m.style.left = `${Math.max(70, Math.min(window.innerWidth - 70, x))}px`;
  m.style.top = `${Math.max(60, y)}px`;
  document.body.appendChild(m);
  const a = m.animate([{ opacity: 0, transform: 'translateX(-50%) translateY(10px) scale(.8)' }, { opacity: 1, transform: 'translateX(-50%) translateY(-6px) scale(1)', offset: 0.2 }, { opacity: 1, transform: 'translateX(-50%) translateY(-30px) scale(1)', offset: 0.75 }, { opacity: 0, transform: 'translateX(-50%) translateY(-48px) scale(1)' }], { duration: 1500, easing: 'ease-out' });
  a.onfinish = () => m.remove();
  window.setTimeout(() => m.remove(), 2200);
}

/**
 * Play the claim effect.
 * @param from  the CLAIM button (or its rectangle, taken BEFORE the list is redrawn)
 * @param gain  what was paid
 * @param before the wallet before the payment (the counters count up from here)
 * @param done  called when the effect is over: redraw the real numbers there
 */
export function claimFx(from: HTMLElement | DOMRect, gain: Amounts, before: Amounts, done?: () => void, text = 'Claimed!') {
  addStyle();
  const r = from instanceof DOMRect ? from : from.getBoundingClientRect();
  const sx = r.left + r.width / 2, sy = r.top + r.height / 2;
  claimedMessage(sx, r.top - 8, text);
  try { audio.gold(); } catch { /* sound is optional */ }
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const kinds = (['coins', 'gold', 'dia'] as Cur[]).filter((c) => gain[c] > 0);
  let pending = kinds.length;
  const finish = () => { if (--pending <= 0) done?.(); };
  if (!kinds.length) { done?.(); return; }
  let lastTick = 0;
  kinds.forEach((c, ci) => {
    const el = target(c);
    const n = c === 'coins' ? Math.min(10, 5 + Math.floor(gain.coins / 400)) : Math.min(4, gain[c]);
    const from0 = before[c], to0 = from0 + gain[c];
    const show = (v: number) => { if (el) el.textContent = c === 'dia' ? String(v) : fmt(v); };
    if (!el || reduce) { show(to0); finish(); return; }
    show(from0);
    const t = el.getBoundingClientRect();
    const tx = t.left + t.width / 2, ty = t.top + t.height / 2;
    let arrived = 0;
    for (let i = 0; i < n; i++) {
      const icon = makeIcon(c);
      document.body.appendChild(icon);
      const jx = (Math.random() - 0.5) * 70, jy = (Math.random() - 0.5) * 40;
      const x0 = sx - 15 + jx, y0 = sy - 15 + jy, x1 = tx - 15, y1 = ty - 15;
      const mx = (x0 + x1) / 2 + (Math.random() - 0.5) * 120, my = Math.min(y0, y1) - 40 - Math.random() * 50;
      const delay = ci * 120 + i * 70;
      const a = icon.animate([
        { transform: `translate(${x0}px,${y0}px) scale(.4)`, opacity: 0 },
        { transform: `translate(${x0}px,${y0 - 24}px) scale(1.1)`, opacity: 1, offset: 0.18 },
        { transform: `translate(${mx}px,${my}px) scale(1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${x1}px,${y1}px) scale(.55)`, opacity: 1 },
      ], { duration: 720, delay, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'both' });
      a.onfinish = () => {
        icon.remove();
        arrived++;
        el.classList.remove('claim-bump'); void el.offsetWidth; el.classList.add('claim-bump');
        show(Math.round(from0 + (gain[c] * arrived) / n)); // the counter counts up with every icon that lands
        const now = performance.now();
        if (c === 'coins' && now - lastTick > 70) { lastTick = now; try { audio.coin(); } catch { /* optional */ } }
        if (arrived === n) { show(to0); finish(); }
      };
    }
  });
  window.setTimeout(() => { if (pending > 0) { pending = 1; finish(); } }, 3500); // safety: never leave the counters wrong
}

// the claim row / message styles are needed before the first claim, so they are added when the page loads
if (typeof document !== 'undefined') addStyle();
