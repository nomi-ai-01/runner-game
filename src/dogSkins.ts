import { gold } from './economy';

/**
 * v150: the dog that chases the runner after a stumble can have different skins (bought with gold in Shop > DOGS).
 * All skins face +z, stand on y = 0 and have an 'Idle' and a 'Run' clip.
 * To add a skin: put the .glb in public/models/dog/, add a line here, and credit the author in CREDITS.md + the Credits box in index.html.
 */
export interface DogSkin {
  id: string;
  name: string;
  file: string;
  price: number; // gold bars, 0 = free
  scale: number; // the terrier is 0.71 m tall in its file and is drawn x 1.5; every skin is scaled to the same height
  head: string[]; // bones that are kept straight while the run clip plays (neck, head)
}

export const DOG_SKINS: DogSkin[] = [
  { id: 'terrier', name: 'Terrier', file: 'models/dog/Dog.glb', price: 0, scale: 1.5, head: ['neck', 'head'] },
  { id: 'dalmatian', name: 'Dalmatian', file: 'models/dog/Dalmatian.glb', price: gold(50), scale: (0.71 * 1.5) / 0.757, head: ['Neck2', 'Head'] }, // "Dalmatian" by vinish.dev, CC BY 4.0
  { id: 'beagle', name: 'Beagle', file: 'models/dog/Beagle.glb', price: gold(40), scale: 0.9 / 0.508, head: ['Neck2', 'Head'] }, // smaller breed: 0.9 m. "Beagle" by vinish.dev, CC BY 4.0
  { id: 'husky', name: 'Husky', file: 'models/dog/Husky.glb', price: gold(70), scale: (0.71 * 1.5) / 0.759, head: ['Neck2', 'Head'] }, // "Siberian Husky" by vinish.dev, CC BY 4.0
];

export const dogSkin = (id: string): DogSkin => DOG_SKINS.find((d) => d.id === id) ?? DOG_SKINS[0];
