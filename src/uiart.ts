// v62: every UI picture (ui/*.webp) and hero portrait (faces/*.webp) is bundled INTO the game code.
// So they can never show up as a broken image, even if the public/ui or public/faces folder was not uploaded to GitHub.
const files = import.meta.glob('./uiart/*.webp', { eager: true, query: '?inline', import: 'default' }) as Record<string, string>;
const byName = new Map<string, string>();
for (const [path, data] of Object.entries(files)) byName.set(path.replace('./uiart/', '').replace('.webp', ''), data);

export const art = (name: string): string | undefined => byName.get(name);

function fix(img: HTMLImageElement) {
  const src = img.getAttribute('src') || '';
  const m = src.match(/^(?:\.\/)?(ui|faces)\/([\w-]+)\.webp/);
  if (!m) return;
  const data = byName.get(m[1] === 'faces' ? `face_${m[2]}` : m[2]);
  if (data) img.setAttribute('src', data);
}

export function installArt() {
  document.querySelectorAll('img').forEach(fix);
  new MutationObserver((list) => {
    for (const r of list) {
      if (r.type === 'attributes') { if (r.target instanceof HTMLImageElement) fix(r.target); continue; }
      r.addedNodes.forEach((n) => {
        if (n instanceof HTMLImageElement) fix(n);
        else if (n instanceof Element) n.querySelectorAll('img').forEach(fix);
      });
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
}
