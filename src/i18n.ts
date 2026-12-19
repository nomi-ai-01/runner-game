// Menu language: English or Roman Urdu. Text nodes are swapped in place; the English original is remembered.
const UR: Record<string, string> = {
  PLAY: 'KHELEIN', HEROES: 'HEROES', SHOP: 'DUKAAN', MISSIONS: 'MISSION', SETTINGS: 'SETTINGS',
  SOUND: 'AWAZ', MUSIC: 'MUSIC', GRAPHICS: 'GRAPHICS', LANGUAGE: 'ZUBAAN', CONTROLS: 'CONTROL',
  'RESET PROGRESS': 'DOBARA SHURU', 'Start fresh from the beginning': 'Sab kuch shuru se',
  RESET: 'MITAYEIN', 'SURE?': 'PAKKA?', 'MAIN MENU': 'MAIN MENU', SAVE: 'SAVE', 'SAVED ✓': 'HO GAYA ✓',
  'GAME SETTINGS': 'GAME SETTINGS', 'Customize Your Experience': 'Apni pasand se set karein',
  RESUME: 'JARI RAKHEIN', PAUSED: 'RUKA HUA', MENU: 'MENU', RETRY: 'DOBARA', 'YOUR SCORE': 'AAP KA SCORE',
  'BEST SCORE': 'BEHTREEN SCORE', 'NEW BEST!': 'NAYA RECORD!', 'DAILY REWARD': 'ROZ KA INAAM', CLAIM: 'LE LEIN',
  BUY: 'KHAREEDEIN', EQUIP: 'LAGAYEIN', SELECTED: 'CHUNA HUA', 'WEEKLY EVENT': 'HAFTE KA EVENT',
  DAILY: 'ROZANA', WEEKLY: 'HAFTAWAR', ACHIEVEMENTS: 'INAAMAT', GO: 'CHALEIN', VIEW: 'DEKHEIN',
  Low: 'Kam', Medium: 'Darmiyana', High: 'Zyada', Swipe: 'Swipe', Tap: 'Tap',
};
const orig = new WeakMap<Node, string>();
const shown = new WeakMap<Node, string>();
let lang = 'en';
function apply(root: Node) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n: Node | null = root.nodeType === 3 ? root : w.nextNode(); n; n = w.nextNode()) {
    const now = n.nodeValue ?? '';
    if (shown.get(n) !== now) orig.set(n, now);
    const en = orig.get(n)!;
    const tr = lang === 'ur' ? UR[en.trim()] : undefined;
    const out = tr ? en.replace(en.trim(), tr) : en;
    shown.set(n, out);
    if (out !== now) n.nodeValue = out;
  }
}
new MutationObserver((list) => {
  for (const m of list) if (m.type === 'characterData') apply(m.target); else m.addedNodes.forEach(apply);
}).observe(document.body, { subtree: true, childList: true, characterData: true });
export function setLanguage(l: string) { lang = l; apply(document.body); }
