# Assets and licenses

| Files | Source | License |
|---|---|---|
| `game.js`, `index.html`, `serve.mjs`, `test/` | this project | MIT, see `LICENSE` |
| `three.core.js`, `three.module.js` | [three.js](https://threejs.org) r180 | MIT, three.js authors |
| `assets/cabin.*` | this project, sculpted by code | MIT, see `LICENSE` |
| `assets/plants.*` and every texture except `driver_*` and `glove_*` | [Poly Haven](https://polyhaven.com), resized and repacked | CC0 |
| `assets/driver.*`, `assets/driver_*`, `assets/glove_*` | pictures made with GPT Image, turned into 3D with Tripo3D | **not MIT**: included to run this project, please do not reuse them elsewhere |

Poly Haven assets used: fir_tree_01, fir_sapling, fir_sapling_medium, pine_sapling_small, fern_02, shrub_02, shrub_03, shrub_04, shrub_sorrel_01, grass_medium_01, grass_medium_02, grass_bermuda_01, tree_stump_01, dead_tree_trunk_02, boulder_01, aerial_asphalt_01, road_damaged_2, brown_mud_rocks_01, forest_floor, gravel_floor_03.

The native port uses two Sound-generated effects in `port-ae3d/effects/`. The mixer loops mono 48 kHz recordings of cabin wind and wet blade friction, with crossfaded seams.
