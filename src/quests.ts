// Daily, weekly and lifetime missions: counters, claiming and the list on the Missions page.
import { DIA_ICON, fmt } from './economy';
import { writeSave, type MissionKind, type SaveData } from './save';
import { claimFx } from './claim';

export interface Quests { day: string; week: string; d: Record<string, number>; w: Record<string, number>; all: Record<string, number>; claimed: string[] }
export function newQuests(): Quests { return { day: '', week: '', d: {}, w: {}, all: {}, claimed: [] }; }

type Tab = 'd' | 'w' | 'a';
interface Q { id: string; k: MissionKind; n: number; coins: number; gold?: number; dia?: number }
const q = (id: string, k: MissionKind, n: number, coins: number, gold = 0, dia = 0): Q => ({ id, k, n, coins, gold, dia });
const LISTS: Record<Tab, Q[]> = {
  d: [q('d1', 'dist', 5500, 100), q('d2', 'coins', 80, 80), q('d3', 'powers', 5, 120), q('d4', 'jumps', 30, 90)],
  w: [q('w1', 'dist', 20000, 300), q('w2', 'coins', 500, 300), q('w3', 'powers', 20, 300), q('w4', 'jumps', 150, 250),
    q('w5', 'slides', 100, 250), q('w6', 'dist', 40000, 500, 1), q('w7', 'coins', 1200, 500, 1, 1)],
  a: [q('a1', 'dist', 100000, 1000, 2, 2), q('a2', 'coins', 5000, 1000, 2, 2), q('a3', 'powers', 100, 800, 1, 1), q('a4', 'jumps', 1000, 800, 1, 1), q('a5', 'slides', 750, 800, 1, 1)],
};
const TEXT: Record<MissionKind, [string, string]> = {
  dist: ['Run # metres', 'dist'], coins: ['Collect # coins', 'coins'], powers: ['Activate # power-ups', 'powers'],
  jumps: ['Jump # times', 'dist'], slides: ['Slide # times', 'jumps'],
};

/** A new day or week starts its counters and claims afresh. */
function roll(s: SaveData) {
  const t = new Date(), day = t.toDateString();
  t.setDate(t.getDate() - ((t.getDay() + 6) % 7));
  const week = t.toDateString(), x = s.quests;
  if (x.day !== day) { x.day = day; x.d = {}; x.claimed = x.claimed.filter((i) => i[0] !== 'd'); }
  if (x.week !== week) { x.week = week; x.w = {}; x.claimed = x.claimed.filter((i) => i[0] !== 'w'); }
}

export function bumpQuests(s: SaveData, k: MissionKind, n: number) {
  roll(s);
  for (const c of [s.quests.d, s.quests.w, s.quests.all]) c[k] = (c[k] ?? 0) + n;
}

let tab: Tab = 'd';
const el = (id: string) => document.getElementById(id)!;

export function renderQuests(s: SaveData, changed: () => void) {
  roll(s);
  const x = s.quests;
  const have = (t: Tab, m: Q) => Math.min(m.n, (t === 'd' ? x.d : t === 'w' ? x.w : x.all)[m.k] ?? 0);
  const pay = (id: string, coins: number, gold = 0, dia = 0, from?: HTMLElement) => {
    if (x.claimed.includes(id)) return; // one claim only: saved before the effect starts
    const rect = from?.getBoundingClientRect();
    const before = { coins: s.coins, gold: s.tokens, dia: s.diamonds };
    x.claimed.push(id); s.coins += coins; s.tokens += gold; s.diamonds += dia; writeSave(s); changed();
    if (rect) claimFx(rect, { coins, gold, dia }, before, changed);
  };
  el('questList').replaceChildren(...LISTS[tab].map((m) => {
    const got = have(tab, m), claimed = x.claimed.includes(m.id), ready = got >= m.n && !claimed;
    const row = document.createElement('div');
    row.className = 'qrow';
    row.innerHTML = `<img src="ui/m_${TEXT[m.k][1]}.webp" alt=""><div><span>${TEXT[m.k][0].replace('#', String(m.n))}</span><p><i style="width:${(got / m.n) * 100}%"></i><b>${got} / ${m.n}</b></p></div>`
      + `<em><i class="cn"></i>${m.coins}${m.gold ? ` +${m.gold}<img src="tex/goldbar.webp" alt="gold">` : ''}${m.dia ? ` +${m.dia}${DIA_ICON}` : ''}</em><button class="${ready ? 'claim' : ''}">${claimed ? '✓' : ready ? 'CLAIM' : 'GO'}</button>`;
    const b = row.querySelector('button')!;
    b.disabled = claimed;
    b.onclick = () => { if (ready) pay(m.id, m.coins, m.gold, m.dia, b); else { el('pageBack').click(); el('playBtn').click(); } };
    return row;
  }));
  const done = LISTS.w.filter((m) => have('w', m) >= m.n).length, total = LISTS.w.length;
  el('qBar').style.width = `${(done / total) * 100}%`;
  el('qCount').textContent = `${done} / ${total}`;
  const chest = el('qChest') as HTMLButtonElement, got = x.claimed.includes('wAll'), ready = done === total && !got;
  chest.textContent = got ? '✓' : ready ? 'CLAIM' : 'VIEW';
  chest.disabled = got;
  chest.classList.toggle('claim', ready);
  chest.onclick = () => { if (ready) pay('wAll', 1500, 3, 1, chest); else { tab = 'w'; renderQuests(s, changed); } };
  el('mulBox').classList.toggle('hidden', tab !== 'a');
  el('setCoins2').textContent = (s.coins >= 1e6 ? (s.coins / 1e6).toFixed(2) + 'M' : s.coins >= 1e4 ? (s.coins / 1e3).toFixed(1) + 'K' : String(s.coins));
  el('setGold2').textContent = String(s.tokens);
  document.querySelectorAll<HTMLButtonElement>('.qtabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.q === tab);
    b.onclick = () => { tab = b.dataset.q as Tab; renderQuests(s, changed); };
  });
}
