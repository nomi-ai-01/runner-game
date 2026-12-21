# Characters

All characters use the standard Mixamo skeleton (`mixamorig:`), so every animation clip fits every character.
Files: `public/models/<id>/Character.fbx` (Sumilee: `Character.glb`, same Mixamo skeleton, rest pose = T-pose) (+ `Idle.fbx` where the character has its own idle). Shared clips: `public/models/shared/`.

| id | name | notes |
| --- | --- | --- |
| sumilee | Sumilee | first hero in the list, free. `Character.glb`, 65-bone Mixamo skeleton, hips 0.867 m high (ks 1.180 / zs 1.079 / gs 0.965). Face and hands are rigid (Head / Hand bone only). Replaced Obsidian in v147 |
| liveon | Liveon | `Character.glb`, hips 0.52 m (ks 0.708 / zs 0.647 / gs 0.579). meshopt + webp, 0.8 MB |
| junior | Junior | `Character.glb`, hips 0.55 m (ks 0.749 / zs 0.684 / gs 0.612). meshopt + webp, 0.8 MB |
| ember | Ember | free hero |
| marble | Marble | |
| cobalt | Cobalt | |
| cotton | Cotton | her supplied clip is a one-time "idle to walk": she uses the shared idle |

Removed: Obsidian (v147, replaced by Sumilee; old saves are moved to Sumilee), Saffron and Coral (v47), Lagoon (v62; her `public/models/lagoon/` files are still in the project but not used).
The police officer (`public/models/police/`) is not selectable: it chases the runner and, in the New City, stands on the pavement.
The character table is `SETS` in `src/player.ts`.
