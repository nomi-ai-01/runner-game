# Changes

## v169

- Header moved below the frame art. Picture cards on Maps. Missions row alignment. Dog House background.

## v168

- City renamed Neon Harbor. Framed score boxes back on game over. Tap a dog card to see it in 3D in the Dog House. 3D tilt on shop cards. Bench under sitting police. City cars bigger. More two-trains-one-gap rows.

## v167

- Chakra tap area fixed (zoom). Game over boxes redrawn. Jetpack coins in long S lines. Standing car after the city ramp removed. New City renamed Neon Nagri.

## v166

- PLAY written in a ring on the chakra, turns with it. Shop previews cropped to fit, Dog House shows the dog, Buy buttons on one line.

## v165

- Shop tabs and names on one line, one toggle knob, old title art removed from Settings, mission set box resized.

## v164

- Game over no longer scrolls sideways. PLAY lies flat on the chakra; a slide does not start the game. Police uses Run.fbx. Ramp keeps support while jumping (not play-tested). Toast wraps, back arrow added.

## v159

- Big 3D PLAY button on the chakra. Dog on game over moved to the left, pink score cards. Jetpack coins: pink, one straight line at a time, changing lanes.

## v158

- Google login and cloud save (src/cloud.ts, firebase SDK loaded only on the leaderboard page). Needs the saves rule. Not tested against the real Firebase.

## v157

- Online top 20 (Firebase REST, src/online.ts). Not tested against the real Firebase.

## v156

- Dog House page, dog on game over, new loading bar, menu logo icon removed, pink chips and rewards.

## v155 (checked in desktop headless browser only)

- Pink/black/gold glossy buttons, logo icon on menu, local leaderboard and achievements (src/premium.ts).

## v154 (not tested on phone)

- Hero thumbnail prices not clipped; dog shop pictures larger and uncut.
- PLAY turns with the chakra. Exchange shows coins, gold, diamonds.
- Sound stops when the page loses focus (tab switcher).
- Run start: police and dog together, whistle and bark. Dog head stays straight.
- Faster oncoming trains, more standing trains, fewer ramps, horn only in your lane, flying coins weave.

## v153

- The shield-shaped stopper is now a striped barrier (jump over it). `pu-barrier.glb` removed.
- Coins that pass the runner are removed; coin pick-up is swept (no misses on slow phones).
- Gap between roof trains can be up to 45 m (jump needed at high speed too).
- Police runs behind the hero for the first 5 s and after a stumble.
- New app icon.

## v152

- New hero logo on the loading screen, full screen on black (`public/logo-big.webp`, `index.html`).

## v151

- Dog skins: Beagle (40 gold) and Husky (70 gold).
- The dog moves its neck / head with the Bark clip while barking in a chase; legs keep the Run clip.
- Short vibration on coin and power-up pickup (off when Sound is off).

## v150

- **Dog skins:** Shop has a new DOGS tab. Terrier (free, the old dog) and Dalmatian (50 gold). The chosen dog chases the runner after a stumble. Saved as `ownedDogs` / `dog` in the save (old saves keep working: they start with the Terrier). Code: `src/dogSkins.ts`, `src/dog.ts` (every skin that was loaded stays in memory, switching is instant; if a skin file fails to load the dog that is already there stays).
- Dalmatian: "Dalmatian" by vinish.dev, CC BY 4.0 (named in Credits). The original file (3.5 MB, 43k vertices) was simplified to about 7k vertices (700 KB), normal maps and clearcoat removed, textures webp; it already had a 31-bone rig and Idle / Walk / Trot / Run / Sit / Bark clips, kept Idle, Run, Bark. Not in the offline install list (saved the first time it is used).
- The shop card shows a picture of the dog rendered from its own file.

## v149

- PLAY is now a real 3D decal lying flat on the chakra top (src/playDecal.ts): heavy rough gold letters, bevel, bronze extrusion, glow; in front of the hero's feet (the feet hide it where they overlap). #playBtn is only the invisible tap area. It also draws LOADING... and UNLOCK / price.
- Hero portraits are embedded in the code (src/faceData.ts): the Heroes cards no longer depend on public/faces being uploaded (the old src/uiart/ folder was missing from the zip, so nothing was bundled).
- Heroes page: the price is written next to the hero name (gold chip, or OWNED), on the UNLOCK button, and under every hero in the thumbnail row.
- Credits: a tiny button in the corner of Settings; the credits open as a small card in the bottom-right corner instead of a full-screen page.
- Dog (unchanged model): soft contact shadow under it, follows the runner's hops.

## v148

- Two new heroes, **Liveon** (`public/models/liveon/Character.glb`) and **Junior** (`public/models/junior/Character.glb`); prices: Liveon 110 gold, Junior 100 gold (CHAR_PRICE in game.ts). Both use the shared Mixamo skeleton, so all clips play on them.
- Junior.glb had no skeleton: it was rigged (envelope skin weights, face and hands rigid). Liveon's own skin weights were wrong at the legs (thighs and boots were bound to the arm bone), so its weights were redone; the mesh itself was untouched.
- Light on purpose: one 1024 px webp base-colour texture each (the 4K normal / metal / roughness maps are not used by the game), quantized + meshopt geometry: about 0.8 MB per hero (originals: 34 MB and 4 MB). They live in the lazy-loaded precache group, so the start-up download does not grow.
- Face icons for the Heroes page.

## v147

- New hero **Sumilee** (`public/models/sumilee/Character.glb`): Mixamo skeleton, so every shared clip (idle, run, jump, slide, fly, fall, die ...) plays on her. Skin weights are smoothed; the face (everything above the chin) is bound only to the Head bone and the hands only to the Hand bone, so face, cap, hair and texture are never stretched. She is first in the Heroes list and free (Ember stays free too).
- Obsidian removed completely (model, face, over image, price / stats / description, precache entry, docs). Old saves that owned or used Obsidian get Sumilee.
- Save migration: the Obsidian -> Sumilee rename now runs for every save (it used to be skipped when `charV` was already 5). `charV` 6 equips Sumilee once.
- Home: PLAY is bigger, golden 3D lettering, centred on the chakra in front of (below) the hero's feet. The button is moved into the full-screen menu overlay while it is on the chakra, which fixed the sideways drift.
- Fly: the arms are put straight down at the hero's sides. The turning direction is picked per rig (the arm that ends lower), so it is correct for T-pose and A-pose heroes.

## v141

- Package cleanup, no code change: removed files nothing loads (Lagoon hero folder, 2 unused owner stage models, 4 unused shared clips, duplicate slide-new.mp3, unused LHB coach / rail tile, pu-bike, industrial building-t). Every other file is loaded by name or by a name list in the code.

## v140

- Game Over: the view in front of the hero (trains, cars, ramps, coins) is now cleared every frame after the crash, not once. A moving train or a coin that arrived later could still drive into the camera / cover the hero.
- Comment for the revive price corrected (500 / 1000 / 2000 coins).
- Old motorbike save fields are left in place on purpose (they are inert; removing them touches many files for no gain).

## v139

- Hands: on the home / Heroes pages both wrists and all fingers now return to the model's own bind pose (v138 reset only the fingers, so the wrists stayed twisted by the idle clip). Run, jump, slide and crash animations are untouched.

## v138

- Chakra (home platform) and Lucky Spin stay two separate things. The hero stands on the chakra and turns exactly with it (same angle, no lag) on the home / shop / missions pages.
- Lucky Spin: its own 3D wheel screen as before; the prize numbers moved outward and smaller so none is cut off.
- Hands: on the home / Heroes pages the fingers return to the model's bind pose (the idle clip bent them into crumpled hands).
- Game Over title is real themed text (gold 3D lettering), not a boxed picture.
- Old motorbike files (public/models/bikes) deleted.

## v137 (previous fixes)

- Corrected supplied sound-file lookup so the original dog bark, police whistle, police siren, ambulance siren and ship horn load with their exact filenames.
- New City emergency traffic carries its own police / ambulance siren type; sirens play only for those vehicles as they approach.
- Heroes crowd + clapping start on the hero-selection tap instead of waiting for the model switch to finish.
- Game Over now plays the shared post-fall defeated / slumped reaction after the crash fall, with the held fall as a fallback if that clip is unavailable.
- Lucky Spin keeps its reward pending until the wheel finishes, then claims once; the wheel UI has a richer Trackoo blue-and-gold treatment and a steady winner highlight so the number does not blink.
- The collectible road shield pickup and its one-hit protection are restored; the oversized shield bubble around the runner is not rendered.
- The supplied slide whoosh remains the immediate slide sound; the ship horn remains the moving-train horn.

## v136 (part 3)

- Moving trains / cars: slow at the start (6-9 m/s), faster and faster the further you run (up to about 29 m/s).
- Two cars one behind the other (New City ramp pairs): they stood nose to tail, so you could walk from one roof to the next. Now they are separate cars with a gap (0.45 x speed, 8-26 m) that has to be jumped; without a jump the runner drops and hits the front of the next car. Roof runs: same rule, first car is one car.
- New patterns: a wall of low barriers over all three lanes (jump), a wall of high barriers (slide), one low + one high barrier side by side.
- Hoverboard: the camera is higher and a little further back.

## v136 (part 2)

- Slide sound: the take that was used built up and was loudest at its end (after the slide); now the take that starts loud.
- Heroes stage: cheering / clapping start at once (files are loaded early and played from 1.3 s, they used to fade in over 1.7 s).
- Chakra platform turns all the time (full circle) on the home / shop / missions pages.
- Hoverboard: goes straight, no banking or sway.
- Jetpack flight: arms lie straight along the body (hands in line).

## v136

- Game Over: the real fall clip now plays and stays on the ground (the slow 'defeated' clip, almost without movement, cut it short). The panel opens after the fall (1.7 s). Everything between the camera and the hero (trains, cars, ramps, coins) is removed, so the hero is always in view (before: the camera was often inside a train or behind a coin).
- Shield pick-up no longer lies on the road (it is still a Shop start boost).
- Motorbikes removed completely (code paths, saves, files). Only skateboards / hoverboards are left.
- New City ramps are narrower than the car behind them, so the cars can be seen.
- Low graphics: pixel ratio 1.5 instead of 1.0 (was blurry).

## v135 (checked and fixed from the v134 zip)

New City
- Hit-boxes: a car is shorter (4.2 - 4.8 m) than its 7.2 m slot, but the hit-box was the whole slot: invisible walls in front of and behind 6 of 10 cars, and a hit-box over the empty gap between the two cars of a ramp pair. The hit-box is now exactly the drawn car(s); cars of a pair stand nose to tail.
- Roof coins: a line of 8+ coins was put over every standing car and hung up to 7 m in the air behind it. Now only as many coins as the roof is long.
- Facing: the models are not built the same way round (measured from the headlight / taillight textures): compact, coupe, offroad, sedan and wagon had their front at -z, all the others at +z. Every New City vehicle now has its front towards the player, so cars that drive at the player no longer drive in reverse. (The v133 half-turn on the outer lanes is removed, it only fixed the other half of the cars.)
- Outer-lane traffic: a lane used to have one car at a time and stayed empty most of the time. Now a steady stream, every car of a lane at the same speed (no car can run into another); cycles and rickshaws no longer race along the lane.
- Police officers: the 3.6 MB `Police.fbx` was parsed twice; it is parsed once and cloned (SkeletonUtils), and loaded after the people, in its own time slice.
- Pedestrians: not animated or drawn when more than 75 m away or behind the camera, and limited by graphics quality (Low 4, Medium 7, High 10).
- Maps page: the buttons are locked while the city downloads (tapping Railway during the download used to be overridden when the download finished); a failed download no longer says "ready": a file that failed is retried on the next tap (only that file, no doubled models) and after a second failure the city opens with what arrived.
- Start-up with the New City saved: its files now download in parallel with the other scenery, and the city map is switched on only when its files are here (no box-shaped vehicles and mixed buildings for the first seconds). A map that arrives during a run is applied at the next run, not in the middle of it.
- The street-block pattern is reset on every map switch.
- Offline copy: the New City files are saved in the second step (after the game has started) instead of at install time.

Project
- `CREDITS.md`, `CHANGES.md`, `CHARACTERS.md` added (the README mentions them). The in-game Credits now also name "Low Poly City" (kabukidanshii) and "Just People" (Miguelangelo Rosario), both CC BY 4.0.
- Version label v135.
