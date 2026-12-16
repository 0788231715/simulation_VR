# Third-party and generated assets

Every asset in TacSim is listed here with its source and licence. Add a row before adding a file.

## Textures (`frontend/public/assets/textures/`)

Downloaded from Poly Haven at 1K resolution (colour `diff.jpg` and OpenGL normal `nor.jpg`), recompressed as JPEG (quality 80–85).
The forest textures added on 2026-12-16 are colour only, resized to 512 px (bark) or 1K (ground) to keep the trainer download small.
CC0 means public domain: no attribution is required, but authors are credited here anyway.

| Texture | Used for | Author(s) | Source | Licence |
|---|---|---|---|---|
| `leafy_grass` | Terrain dry-grass patches (Medium/High) | Charlotte Baglioni | [https://polyhaven.com/a/leafy_grass](https://polyhaven.com/a/leafy_grass) | CC0 1.0 |
| `red_laterite_soil_stones` | Red laterite roads, yards, bare earth | Amal Kumar | [https://polyhaven.com/a/red_laterite_soil_stones](https://polyhaven.com/a/red_laterite_soil_stones) | CC0 1.0 |
| `farm_soil` | Terraced and cultivated fields (Medium/High) | Amal Kumar | [https://polyhaven.com/a/farm_soil](https://polyhaven.com/a/farm_soil) | CC0 1.0 |
| `rocky_terrain_02` | Terrain grass (main), house plinths | Amal Kumar | [https://polyhaven.com/a/rocky_terrain_02](https://polyhaven.com/a/rocky_terrain_02) | CC0 1.0 |
| `red_brick_03` | Fired-brick walls | Rob Tuytel | [https://polyhaven.com/a/red_brick_03](https://polyhaven.com/a/red_brick_03) | CC0 1.0 |
| `corrugated_iron` | Galvanised corrugated iron roofs | Jenelle van Heerden, Dimitrios Savva | [https://polyhaven.com/a/corrugated_iron](https://polyhaven.com/a/corrugated_iron) | CC0 1.0 |
| `rusty_corrugated_iron` | Rusty corrugated iron roofs | Charlotte Baglioni | [https://polyhaven.com/a/rusty_corrugated_iron](https://polyhaven.com/a/rusty_corrugated_iron) | CC0 1.0 |
| `weathered_brown_planks` | Doors, shutters, veranda posts | Dimitrios Savva, Rico Cilliers | [https://polyhaven.com/a/weathered_brown_planks](https://polyhaven.com/a/weathered_brown_planks) | CC0 1.0 |
| `white_rough_plaster` | Plaster surface relief (normal map only) | Rob Tuytel | [https://polyhaven.com/a/white_rough_plaster](https://polyhaven.com/a/white_rough_plaster) | CC0 1.0 |
| `bark_brown_02` | Dark tropical bark: rainforest canopy trees, strangler figs, stilt-root trees (colour only, 512 px) | Rob Tuytel | [https://polyhaven.com/a/bark_brown_02](https://polyhaven.com/a/bark_brown_02) | CC0 1.0 |
| `bark_platanus` | Pale mottled bark: emergent rainforest giants (colour only, 512 px) | Dimitrios Savva | [https://polyhaven.com/a/bark_platanus](https://polyhaven.com/a/bark_platanus) | CC0 1.0 |
| `moss_wood` | Moss-covered trunks in the cloud forest, fallen logs (colour only, 512 px) | Rob Tuytel | [https://polyhaven.com/a/moss_wood](https://polyhaven.com/a/moss_wood) | CC0 1.0 |
| `forest_leaves_03` | Rainforest floor leaf litter (terrain, colour only, 1K) | Rob Tuytel, Dimitrios Savva | [https://polyhaven.com/a/forest_leaves_03](https://polyhaven.com/a/forest_leaves_03) | CC0 1.0 |
| `brown_mud_leaves_01` | Swamp and stream-bank mud with leaves (terrain, colour only, 1K) | Rob Tuytel | [https://polyhaven.com/a/brown_mud_leaves_01](https://polyhaven.com/a/brown_mud_leaves_01) | CC0 1.0 |

## Characters and animation (`frontend/public/assets/characters/`)

Free "Standard" versions downloaded from quaternius.itch.io (December 2026). Both packs state CC0 1.0 in their
included licence files. Built into web files by `frontend/tools/build-characters.mjs`: bodies simplified to about
5k triangles, textures resized to 1024/512 JPEG, 15 of the 43 animation clips kept, meshopt compression.

| File | Source pack | Author | Source | Licence |
|---|---|---|---|---|
| `male.glb`, `female.glb` | Universal Base Characters (Superhero_Male_FullBody, Superhero_Female_FullBody) | Quaternius | [quaternius.com/packs/universalbasecharacters.html](https://quaternius.com/packs/universalbasecharacters.html) | CC0 1.0 |
| `animations.glb` | Universal Animation Library (UAL1_Standard.glb, no root motion) | Quaternius | [quaternius.com/packs/universalanimationlibrary.html](https://quaternius.com/packs/universalanimationlibrary.html) | CC0 1.0 |

Clothing colours, skin tones and short hair are painted in a shader (`frontend/src/characters/characters.js`);
no clothing models are used. The rifle carried by characters is the project's own inert procedural model.

## Generated in code (project-owned)

| Asset | Where |
|---|---|
| Terrain shape, roads, village layout (fictional, seeded) | `frontend/src/world/environments/village.js` |
| Houses, shops, kitchen annexes, water tanks | `frontend/src/world/buildings.js` |
| Banana, eucalyptus, broadleaf and grass leaf textures and plants | `frontend/src/world/vegetation.js` |
| Ground texture of the plain training ground | `frontend/src/render/environment.js` |
| Tree and plant species (rainforest, cloud forest, bamboo, swamp, savannah: acacia, euphorbia, papyrus, tall grass) | `frontend/src/world/trees.js` |
| Savannah training area and forward base (fictional, seeded); its selection-screen preview `public/previews/savannah.jpg` is a screenshot of the trainer | `frontend/src/world/environments/savannah.js` |
| Military vehicles and aircraft (generic shapes; green medical cross, not the Red Cross emblem) | `frontend/src/vehicles/models.js` |
| Engine and rotor sound (synthesised) | `frontend/src/vehicles/fleet.js` |
| Ambient sound (wind, birds, crickets, rain) | `frontend/src/core/ambience.js` |
| Inert training models of the equipment (named part groups, INERT TRAINING MODEL plate) | `frontend/src/equipment/models.js` |
| Equipment viewer studio lighting (three.js RoomEnvironment, MIT) | `frontend/src/equipment/viewer.js` |

## Libraries

| Library | Licence |
|---|---|
| three.js r187, including Sky shader, loaders, Draco and Basis decoders | MIT / Apache-2.0 |
| Vite (build only) | MIT |
| Playwright Core (tests only) | Apache-2.0 |
| glTF-Transform core/functions/extensions (asset build only) | MIT |
| meshoptimizer (asset build only; the runtime decoder ships with three.js) | MIT |
| sharp (asset build only) | Apache-2.0 |
