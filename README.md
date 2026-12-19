# Trackoo (Trackoo Dash 3D)

Endless runner (Three.js + Vite + TypeScript) on Trackoo's railway tracks.

```
npm install
npm run dev        # phone: open the Network URL printed in the terminal
npm run build      # production build in dist/ (+ offline cache list)
npm run typecheck
```

Controls: swipe left / right (lane), up (jump), down (slide). Keyboard: arrows / WASD, Space = jump, P / Esc = pause.

- Characters: see CHARACTERS.md. Everything that changed recently: CHANGES.md. Licences of the 3D models: CREDITS.md.
- Animations are Mixamo clips on the standard `mixamorig:` skeleton, so any clip fits any character
  (FBX Binary, Without Skin, 30 FPS). The shared ones live in `public/models/shared/`.
- Sounds: `public/audio/*.mp3`, music in `music.mp3`. How each file is cut: the `CUT` table in `src/audio.ts`.
