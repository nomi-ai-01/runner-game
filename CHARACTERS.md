# Characters

All characters use the standard Mixamo skeleton (`mixamorig:`), so every animation clip fits every character.
Files: `public/models/<id>/Character.fbx` (+ `Idle.fbx` where the character has its own idle). Shared clips: `public/models/shared/`.

| id | name | notes |
| --- | --- | --- |
| ember | Ember | default hero |
| marble | Marble | |
| cobalt | Cobalt | |
| obsidian | Obsidian | its idle is the one the Fall / Land / Ride clips were made on |
| cotton | Cotton | her supplied clip is a one-time "idle to walk": she uses the shared idle |

Removed: Saffron and Coral (v47), Lagoon (v62; her `public/models/lagoon/` files are still in the project but not used).
The police officer (`public/models/police/`) is not selectable: it chases the runner and, in the New City, stands on the pavement.
The character table is `SETS` in `src/player.ts`.
