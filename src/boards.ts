import { gold } from './economy';
/**
 * Hoverboards you can buy with gold bars. Files: public/models/boards/ (each 1.3 m long along Z, nose to -Z, bottom at y=0, centred).
 * `deck` = height of the standing surface above the bottom of the board (m), measured from the model: the runner's soles rest there.
 * To add a board: put the .glb in public/models/boards/, add a line here, and credit the author in CREDITS.md.
 */
export interface BoardDef {
  id: string;
  name: string;
  file: string;
  deck: number;
  price: number; // gold bars (see economy.ts)
  /** v85: a real skateboard (not a hoverboard): the rider pushes with one foot, a wheel-track glows behind it. `rot` = how to turn the raw model so it lies flat, long along Z, top up (radians x, y, z). */
  skate?: boolean;
  rot?: [number, number, number];
}

export const BOARDS: BoardDef[] = [
  { id: 'pod', name: 'Twin Pod', file: 'models/boards/b_poly.glb', deck: 0.185, price: gold(25) },
  { id: 'camo', name: 'Camo Jet', file: 'models/boards/b_camo.glb', deck: 0.166, price: gold(40) },
  { id: 'green', name: 'Green Glide', file: 'models/boards/b_green.glb', deck: 0.128, price: gold(55) },
  { id: 'neon', name: 'Neon Rider', file: 'models/boards/b_fortnite.glb', deck: 0.104, price: gold(70) },
  { id: 'retro', name: 'Retro Flyer', file: 'models/boards/b_bttf.glb', deck: 0.1, price: gold(85) },
  { id: 'fin', name: 'Star Fin', file: 'models/boards/b_beta.glb', deck: 0.25, price: gold(100) },
  { id: 'ice', name: 'Ice Plank', file: 'models/boards/b_ice.glb', deck: 0.032, price: gold(120) },
  { id: 'mint', name: 'Mint Glide', file: 'models/boards/b_mint.glb', deck: 0.092, price: gold(130) },
  { id: 'nova', name: 'Red Nova', file: 'models/boards/b_nova.glb', deck: 0.113, price: gold(140) },
  { id: 'pinkx', name: 'Pink Wave', file: 'models/boards/b_pink.glb', deck: 0.062, price: gold(155) },
  { id: 'pegasus', name: 'Pegasus', file: 'models/boards/b_pegasus.glb', deck: 0.063, price: gold(170) },
  { id: 'turbo', name: 'Turbo Jet', file: 'models/boards/b_turbo.glb', deck: 0.501, price: gold(200) },
  { id: 'kanna', name: 'Kanna Skate', file: 'models/boards/b_kanna.glb', deck: 0.12, price: gold(60), skate: true, rot: [Math.PI / 2, 0, 0] },
  { id: 'sketch', name: 'Street Skate', file: 'models/boards/b_sketch.glb', deck: 0.12, price: gold(75), skate: true, rot: [0, Math.PI / 2, 0] },
];
export const boardDef = (id: string | undefined) => BOARDS.find((b) => b.id === id);
