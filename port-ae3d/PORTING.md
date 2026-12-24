# Rally on ae3d

## Running the game

Build with `./build.sh` from this directory, then run `./build/rally`. For development, `./build.sh --quick` compiles the game without optimization. A sibling ae3d checkout with aephysics initialized is required at build time. See the [root README](../README.md) for prerequisites and controls.

The Linux x86-64 executable locates its resources relative to `/proc/self/exe`. Copy the following together when moving a build.

- `build/rally` contains application code, the vehicle model and ae3d.
- `build/art/` contains converted images and meshes.
- `build/resources/` contains the HUD font and its licence.

The program links against system libraries including GLFW, libc and libm. Use `ldd build/rally` to inspect the exact dependencies. The game has no interpreter, helper process or physics socket. See [asset licences](../ASSETS.md) before redistributing any data.

## Code map

| Area | Implementation |
|---|---|
| Scene, cameras, input, instrumentation, HUD and sound | [src/main.ae](src/main.ae) |
| Cutaway and live suspension | [studio](src/studio/module.ae) |
| Analog controls and camera response | [controller](src/controller/module.ae), [mount](src/mount/module.ae) |
| Presets and automatic reduction | [detail](src/detail/module.ae) |
| Centre line, curvature, noise, road projection, height and trunk grid | [stage](src/stage/module.ae) |
| Throttle, automatic gearbox, springs, tyres, collision response and autopilot | [drive](src/drive/module.ae) |
| Procedural road and forest meshes, signs | [forest](src/forest/module.ae) |
| Wet road, foliage and shader linking | [surfaces](src/surfaces/module.ae) |
| Arm targets, driver pose and cockpit lighting | [cockpit](src/cockpit/module.ae), [cabinshader](src/cabinshader/module.ae) |
| Live dashboard texture | [instruments](src/instruments/module.ae) |
| Projected rain, blade motion and GPU refraction | [glass](src/glass/module.ae), [wiper](src/wiper/module.ae), [refraction](src/refraction/module.ae) |
| Vulkan scene hooks and mesh bindings | [rallyhooks](src/rallyhooks/module.ae), [vkstage](src/vkstage/module.ae) |
| Rear tyre spray | [spray](src/spray/module.ae) |
| Offline geometry decoder, mesh simplification, tree and shrub projections | [tools/art.py](tools/art.py) |
| Offline coupe bodywork, livery, rim and wheel meshes | [tools/coupe.py](tools/coupe.py) |

The windscreen uses an Aether `fragment("rally_rain") quote` block. Its texture and numeric arguments become shader inputs. The glass module supplies the pane projection, sweep time, speed and display mode.

The mesh programs pair a typed `vertex(...) quote` with a `fragment(...) quote`. A struct carries the interpolated values between them. See `foliage()` for the smallest example and `@quotable` in the cabin shader for reusable bone rotations. At startup `surfaces.pair` checks the varyings with `gpu.link`, emits OpenGL 4.1 sources once per pair and frees the quote trees. Models share the generated sources. Ae3D supplies the matrices and textures, and the game updates pose and car uniforms by name.

Run `./check-shaders.sh` to check the three mesh programs without a window. It verifies the named uniforms and writes the generated stages to `build/{foliage,road,driver}.{vert,frag}`. When installed, `glslangValidator` also compiles and links each pair. OpenGL generates its own sources in memory and needs none of these files.

### Vulkan shaders

The build runs `./generate-spirv.sh` with Ae3D's `quotegen` and glslang. On Debian install `glslang-tools`. The script checks the binaries with `spirv-val` when available. It generates the ignored `src/rallyspirv/module.ae` and the native build links it into the executable. Rerun the generator before compiling `src/main.ae` directly after changing a shared shader helper, the windscreen, the hooks or the engine's lit shaders.

One `LitHooks` object serves the whole stage. The vertex hook decodes the mesh type from a U offset applied before upload. The leaf cards keep their original UVs for depth cutouts. The driver and gloves keep the integer weights packed by the art converter. The surface hook reads the mesh type from the interpolated data and uses the engine's normal and albedo. Wet asphalt, helmet and sleeve calculations share Aether functions with OpenGL. Vulkan uses the material's green channel for wetness, while OpenGL takes a second sample at a different scale.

The Vulkan windscreen binds the scene's HDR colour before tone mapping. The two backends use opposite vertical texture coordinates, handled by `screen_y_sign()` in the same quote.

The Aether scene, vector HUD and synthesizer use trailing blocks. Road sections use the mesh API directly, one batch per material per 96 m. Each section has its own bounds for frustum culling. Mature firs supply the collision trunks. Young firs, ferns and shrubs are decoration.

## Timing and tests

OpenGL requests a zero swap interval and uses Ae3D's frame clock to limit presentation to 60 FPS. This avoids long waits observed on virgl. For display-synchronised presentation use `RALLY_VSYNC=1`. To try another limit use `AE3D_FRAME_CAP=45`, or set it to zero to disable the cap. Vulkan keeps its own presentation defaults.

`RALLY_PROFILE=1 ./build/rally` reports FPS, physics ticks per second and time spent advancing the simulation per frame. Aether accumulates elapsed monotonic time in fractions of a 240 Hz tick. At 8 FPS a frame advances 30 ticks. This is a single-threaded fixed-step simulation. Input is sampled once per frame. A pause advances no ticks, and a gap longer than two seconds falls back to the engine delta to avoid simulating a long suspend.

The build runs [native checks](src/check.ae). Run `./smoke.sh` on a desktop or `xvfb-run -a ./smoke.sh` on a virtual display for five camera captures. The smoke test uses Pillow to check contrast and distinguish views. Each bounded run must create a fresh PNG. For software Vulkan on Debian with Mesa, select the installed lavapipe driver explicitly if Xvfb lacks DRI3.

The optional `node test.cjs` compares the binary trace written by `build/check` with the original game.js physics. It tests every centre-line sample, surface heights, two autopilot laps and manual runs. Height probes include points 25 cm along each tangent and points directly on segment boundaries. A last-bit change on the boundary can select the adjacent tangent, so the boundary checks report their own error in millimetres and enforce a 4 mm tolerance. The native collision test supplies its own trunk because the browser's headless physics fixture has no scenery.

Run `./profile.sh` on the desktop to measure 1,800 frames each in the cabin and chase views, with the first interval reported separately. The script saves the raw output in `build/profile-1.log` and `build/profile-3.log`. Set `AE3D_FRAMES` for shorter or longer trials.

The engine caches parsed meshes under `build/cache/meshes` beside the game. Set `AE3D_MESH_CACHE=off` to disable caching or supply a writable path. Meshes are reloaded when their file size or timestamp changes.

## Rendering options

Press U to hide or restore the timing panel. Start with `RALLY_HUD=0` for clean screenshots. H still shows help and the instruments stay active.

OpenGL uses dedicated GLSL programs for the road, foliage and cockpit. `RALLY_SHADERS=0` selects the standard ae3d materials. Set `AE3D_API=vulkan` to use the Vulkan hooks. `RALLY_VIEW=1` selects the camera closest to the repository cover. Q cycles the quality presets. Ultra and Maximum enable shadows. The forest cards themselves do not cast shadows. The rain volume is concentrated near the camera to reduce particle work.

The OpenGL windscreen uses an Aether quoted screen pass with the projected pane basis. Set `RALLY_REFRACTION=0` for HUD drops on either backend. They are also used with `RALLY_SHADERS=0`. The refraction pass currently samples the composite before FXAA. The mirrors use tinted glossy surfaces and the road uses an approximation of sky and canopy reflections.

See [GAPS.md](../GAPS.md) for dependency issues and [PROGRESS.md](PROGRESS.md) for remaining work.

## Repeatable cockpit measurement

Run `RALLY_BENCH=1 ./build/rally` from this directory with the window in the foreground. Each pass starts the car at the same point, advances four fixed ticks per rendered frame, discards the first 30 frames and times the next 60. The five passes show the full cockpit, remove only the glass overlay, remove only the driver body, remove only the five interior meshes, then repeat the full scene. The game exits after the last sample. This is a rendering test. Use `RALLY_PROFILE=1` separately to measure wall-clock simulation rate.

Compare both full runs before attributing a difference to a particular effect. Vsync can hide improvements at the refresh limit. Glass CPU time includes projection and HUD submission, excluding the GPU work.
