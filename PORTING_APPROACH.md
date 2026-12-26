# Porting Rally Simulator from browser JavaScript to Aether

**Keep a game you can drive at every stopping point.** That was the organising principle of this port. Get a car moving on the new renderer early, move one responsibility at a time, and keep the old implementation available until its replacement passes the same test. If work stops for a month, the next person should be able to drive the last good version, see what changed and pick up one small piece.

The original [game.js](game.js) runs in the browser with Three.js. Node serves the files and can run the physics without a browser. The destination was one Debian x86-64 executable running the game in Aether with Ae3D. It loads converted assets and system libraries. Python handles offline asset conversion, and Node remains useful for an optional comparison test. Neither runs during play.

| First playable Ae3D cockpit | Later native cockpit |
|---|---|
| ![Early cabin with simplified geometry](port-ae3d/shots/early-cabin.png) | ![Native cabin with steering, instruments and rain film](port-ae3d/shots/water-film.png) |

[Migration steps](#how-we-kept-it-playable) · [Pause and resume](#pause-and-resume) · [Technical reference](#technical-reference) · [Code map](#code-map) · [Timing and tests](#timing-and-tests) · [Cockpit benchmark](#repeatable-cockpit-measurement)

## How we kept it playable

1. **Preserve the reference.** The `upstream` branch holds the original game. On `aether-port` the browser game still runs alongside [the native port](port-ae3d/). That gave us a handling reference, a visual target and a way to check a disputed detail without relying on memory.
2. **Get the whole loop working early.** The first playable port kept JavaScript physics in Node. Ae3D drew a deliberately simple scene. A private, bidirectional Unix socket carried one synchronous request and response per rendered frame. We could already steer, see the road and judge the camera. We accepted the temporary cost of the bridge because it let us test a real drive before translating the simulation.
3. **Move the world underneath the car.** Reproduce the [course and ground sampling](port-ae3d/src/stage/module.ae) first. A small change in road height changes suspension travel, which changes tyre loading and eventually where the car goes. Checking the ground independently gave us a way to tell a terrain error from a handling error.
4. **Move the driver and vehicle together.** Bring the [240 Hz simulation and autopilot](port-ae3d/src/drive/module.ae) across and replay the same inputs in both languages. Autopilot gave us a repeatable long drive. Manual cases exercised braking, reverse, steering and the handbrake.
5. **Switch over, then remove the bridge.** Connect native input, physics, cameras, HUD and sound in [the game loop](port-ae3d/src/main.ae). Drive the standalone build and check its process and socket activity. The Node launcher and socket could now go. Keeping the JavaScript comparison test meant we could still catch a handling regression later.

This was the closest practical equivalent to vertical slicing for a running simulation. Some changes needed several small commits before they could be driven together. The original game stayed playable throughout. The [early captures](port-ae3d/PROGRESS.md#baseline) preserve the hybrid prototype. Its launcher was temporary, so checking out the screenshot commit alone won't recreate it.

## What counted as a slice?

Take the wiper. A player should see the arm turn from the scuttle, clear the glass exactly where the rubber passes, and leave a fading film. That crosses geometry, animation, timing and GPU shading. We could drive in the rain after fixing the pivot, again after aligning the cleared arc, and again after adding the smear. [Blade motion](port-ae3d/src/wiper/module.ae) and [the quoted windscreen shader](port-ae3d/src/refraction/module.ae) make the two sides of that behaviour easy to find.

The same approach worked for GPU code. We moved foliage, wet asphalt and cockpit lighting into Ae3D's typed Aether quotes in separate commits. We kept OpenGL working while bringing up Vulkan. That proved useful when software Vulkan drew a convincing road above a black dashboard. We could keep driving on OpenGL, record the [gap](GAPS.md) and add a [cockpit-specific regression check](port-ae3d/tools/check_views.py).

## Checks that made the small steps safer

- **Measure simulation time and presentation separately.** At 8 FPS a frame takes 125 ms. The early 100 ms cap discarded 25 ms per frame. A 240 Hz integrator was advancing only 24 of the 30 ticks due. Native checks exercise both 8 and 144 FPS. The live profiler reports frames and physics ticks separately.
- **Compare numbers before judging feel.** [The comparison test](port-ae3d/test.cjs) checks 18,705 values against JavaScript, including a 150-second autopilot run. It requires absolute error below 0.00001. Another 1,661 height probes sit exactly on segment boundaries, where rounding can select the neighbouring segment. Those have their own 4 mm tolerance.
- **Look at the result.** A successful launch once left us wondering where the graphics were. Capture all five views, check for blank or duplicate frames and inspect them beside the [browser cover](media/cover.jpg). Then take over from autopilot. A screenshot can't tell you whether steering feels delayed.

## Pause and resume

The extra work was real. We built a bridge we later removed, maintained two ways to run the physics and saved comparison shots along the way. We didn't measure a time saving. The benefit was a smaller search area when something broke and a usable game while the next change was unfinished.

At a stopping point, commit the smallest coherent change. Record the last playable commit, the drive or test that passed, any remaining discrepancy and the next observable behaviour to tackle. Keep dated or commit-specific evidence in [the progress log](port-ae3d/PROGRESS.md) and reproducible dependency limitations in [GAPS.md](GAPS.md). If a slice spans commits, identify the last playable one explicitly.

To resume on `aether-port`, read the latest progress entry and [build prerequisites](README.md#ae3d-desktop-port). From the repository root, rebuild and drive the baseline before editing.

```sh
./port-ae3d/build.sh
RALLY_VIEW=1 RALLY_PROFILE=1 ./port-ae3d/build/rally
```

Use the arrows to take control, then P to return to autopilot. After closing the game, run the checks relevant to the next slice.

```sh
./port-ae3d/smoke.sh        # five views on a desktop
node port-ae3d/test.cjs     # optional comparison with the build's native trace
node serve.mjs              # original browser game for a side-by-side drive
```

For headless captures use `xvfb-run -a ./port-ae3d/smoke.sh`.

## Technical reference

For the rest of this guide, run `cd port-ae3d` from the repository root. All commands and file paths below are relative to that directory.

Build with `./build.sh`, then run `./build/rally`. For development, `./build.sh --quick` compiles the game without optimization. A sibling ae3d checkout with aephysics initialized is required at build time. See the [root README](README.md) for prerequisites and controls.

The build uses the aephysics revision pinned by the sibling Ae3D commit. When the submodule is at that revision, `build/physics` links to it directly. When the submodule is on a different commit, the build extracts the pinned sources from the local Git object store. This keeps local development checkouts intact and avoids rewriting physics source. A shallow submodule must contain the pinned commit.

The Linux x86-64 executable locates its resources relative to `/proc/self/exe`. Copy the following together when moving a build.

- `build/rally` contains application code, the vehicle model and ae3d.
- `build/art/` contains converted images and meshes.
- `build/effects/` contains the wind and wiper loops.
- `build/resources/` contains the HUD font and its licence.

The program links against system libraries including GLFW, libc and libm. Use `ldd build/rally` to inspect the exact dependencies. The game has no interpreter, helper process or physics socket. See [asset licences](ASSETS.md) before redistributing any data.

### Code map

| Area | Implementation |
|---|---|
| Scene, cameras, input, instrumentation, HUD and sound | [src/main.ae](port-ae3d/src/main.ae) |
| Cutaway and live suspension | [studio](port-ae3d/src/studio/module.ae) |
| Analog controls and camera response | [controller](port-ae3d/src/controller/module.ae), [mount](port-ae3d/src/mount/module.ae) |
| Presets and automatic reduction | [detail](port-ae3d/src/detail/module.ae) |
| Centre line, curvature, noise, road projection, height and trunk grid | [stage](port-ae3d/src/stage/module.ae) |
| Throttle, automatic gearbox, springs, tyres, collision response and autopilot | [drive](port-ae3d/src/drive/module.ae) |
| Procedural road and forest meshes, signs | [forest](port-ae3d/src/forest/module.ae) |
| Roadside scans and distance-based plant selection | [scenery](port-ae3d/src/scenery/module.ae) |
| Exterior capture and canopy shade | [exterior](port-ae3d/src/exterior/module.ae), [daylight](port-ae3d/src/daylight/module.ae) |
| Wet road, foliage and shader linking | [surfaces](port-ae3d/src/surfaces/module.ae) |
| Arm targets, driver pose and cockpit lighting | [cockpit](port-ae3d/src/cockpit/module.ae), [cabinshader](port-ae3d/src/cabinshader/module.ae) |
| Live dashboard texture | [instruments](port-ae3d/src/instruments/module.ae) |
| Projected rain, blade motion and GPU refraction | [glass](port-ae3d/src/glass/module.ae), [wiper](port-ae3d/src/wiper/module.ae), [refraction](port-ae3d/src/refraction/module.ae) |
| Vulkan scene hooks and mesh bindings | [rallyhooks](port-ae3d/src/rallyhooks/module.ae), [vkstage](port-ae3d/src/vkstage/module.ae) |
| Rear tyre spray | [spray](port-ae3d/src/spray/module.ae) |
| Offline geometry decoder, mesh simplification, tree and shrub projections | [tools/art.py](port-ae3d/tools/art.py) |
| Offline coupe bodywork, livery, rim and wheel meshes | [tools/coupe.py](port-ae3d/tools/coupe.py) |

The Aether scene, vector HUD and synthesizer use trailing blocks. Road sections use the mesh API directly, one batch per material per 96 m. Each section has its own bounds for frustum culling. Mature firs supply the collision trunks. Young firs, ferns and shrubs are decoration.

#### OpenGL shaders

The windscreen uses an Aether `fragment("rally_rain") quote` block. Its texture and numeric arguments become shader inputs. The glass module supplies the pane projection, sweep time, speed, cumulative travel and display mode. The driver simulation integrates travel at 240 Hz independently of lap distance. On unswept glass, beads follow rays from below the scuttle. On swept glass, the last blade crossing still controls clearing, smear and regrowth.

The mesh programs pair a typed `vertex(...) quote` with a `fragment(...) quote`. A struct carries the interpolated values between them. See `specimen()` for the smallest example and `@quotable` in the cabin shader for reusable bone rotations. At startup `surfaces.pair` checks the varyings with `gpu.link`, emits OpenGL 4.1 sources once per pair and frees the quote trees. Models share the generated sources. Ae3D supplies the matrices and textures, and the game updates pose and car uniforms by name.

Run `./check-shaders.sh` to check the nine mesh programs and the windscreen without a window. It verifies the named uniforms and writes the generated stages to `build/{verge,atlas,road,driver,wake,hills,workshop,meadow,shoulder}.{vert,frag}` and `build/windscreen.frag`. When installed, `glslangValidator` also compiles and links each pair. OpenGL generates its own sources in memory and needs none of these files.

The OpenGL chase camera uses a quoted billboard shader for the two tyre plumes. The vertex stage reads the centre from the first column of the Ae3D point-instance attribute and faces the quad towards the eye. The fragment stage applies the mist alpha mask and speed-dependent opacity. Set `RALLY_MIST=0` to compare the original lit material with the same particle simulation.

The offline converter reads the original scans, including boulders, stumps, fallen trunks and grass clumps. Plant distance selects a detailed mesh, a lighter mesh, or a camera-facing quad with eight baked angles. The quality preset sets the switch distances. Grass, ferns, shrubs and saplings compress under the car. New decorative props have their own random sequence and do not enter the collision grid.

On OpenGL High and above, views 1–3 share a 192 × 96 exterior camera. It looks along the car heading with a level horizon and a 90° vertical field of view. It refreshes every 0.16 seconds of simulation time or sooner after a sharp turn. The port hides the car, studio and rain streaks during capture, then restores visibility. The scenery batches include plants visible to either camera on capture frames. Bending and collision still update independently of visibility.

The camera image stays on the GPU. Ae3D supplies its texture through the unused emissive slot of the quoted materials. The port unbinds that slot during capture so the picture never samples itself. The cabin vertex shader combines four colour samples with the stage's tree coverage, adjusted for window area, orientation and sill height. The left and right samples come from the edges of the wide forward image. Lower qualities use the coverage estimates alone.

#### Vulkan shaders

The build runs `./generate-spirv.sh` with Ae3D's `quotegen` and glslang. On Debian install `glslang-tools`. The script checks the binaries with `spirv-val` when available. It generates the ignored `src/rallyspirv/module.ae` and the native build links it into the executable. Rerun the generator before compiling `src/main.ae` directly after changing a shared shader helper, the windscreen, the hooks or the engine's lit shaders.

One `LitHooks` object serves the whole stage. The vertex hook decodes the mesh type from a U offset applied before upload. The leaf cards keep their original UVs for depth cutouts. The driver and gloves keep the integer weights packed by the art converter. The surface hook reads the mesh type from the interpolated data and uses the engine's normal and albedo. Wet asphalt, helmet and sleeve calculations share Aether functions with OpenGL. Vulkan uses the material's green channel for wetness, while OpenGL takes a second sample at a different scale.

The Vulkan windscreen binds the scene's HDR colour before tone mapping. The two backends use opposite vertical texture coordinates, handled by `screen_y_sign()` in the same quote.

### Timing and tests

The [five-camera comparison](port-ae3d/visual/README.md) pairs browser and Ae3D frames by simulation tick. Open [the local viewer](port-ae3d/visual/index.html) in a browser to slide between the captures.

OpenGL requests a zero swap interval and uses Ae3D's frame clock to limit presentation to 60 FPS. This avoids long waits observed on virgl. For display-synchronised presentation use `RALLY_VSYNC=1`. To try another limit use `AE3D_FRAME_CAP=45`, or set it to zero to disable the cap. Vulkan keeps its own presentation defaults.

`RALLY_PROFILE=1 ./build/rally` reports FPS, physics ticks per second and time spent advancing the simulation per frame. Aether accumulates elapsed monotonic time in fractions of a 240 Hz tick. At 8 FPS a frame advances 30 ticks. This is a single-threaded fixed-step simulation. Input is sampled once per frame. A pause advances no ticks, and a gap longer than two seconds falls back to the engine delta to avoid simulating a long suspend.

The build runs [native checks](port-ae3d/src/check.ae). Run `./smoke.sh` on a desktop or `xvfb-run -a ./smoke.sh` on a virtual display for five camera captures. The smoke test uses Pillow to check contrast, distinguish views and detect a black lower cockpit. Each bounded run must create a fresh PNG. For software Vulkan on Debian with Mesa, select the installed lavapipe driver explicitly if Xvfb lacks DRI3.

Run `xvfb-run -a ./check-exterior.sh` to compare three fixed first frames. The check measures the dashboard with exterior light off and on, then checks that adding the asphalt reflection changes the road and leaves the dashboard alone.

The optional `node test.cjs` compares the binary trace written by `build/check` with the original game.js physics. It tests every centre-line sample, surface heights, two autopilot laps and manual runs. Height probes include points 25 cm along each tangent and points directly on segment boundaries. A last-bit change on the boundary can select the adjacent tangent, so the boundary checks report their own error in millimetres and enforce a 4 mm tolerance. The native collision test supplies its own trunk because the browser's headless physics fixture has no scenery.

Run `./profile.sh` on the desktop to measure 1,800 frames each in the cabin and chase views, with the first interval reported separately. The script saves the raw output in `build/profile-1.log` and `build/profile-3.log`. Set `AE3D_FRAMES` for shorter or longer trials.

The engine caches parsed meshes under `build/cache/meshes` beside the game. Set `AE3D_MESH_CACHE=off` to disable caching or supply a writable path. Meshes are reloaded when their file size or timestamp changes.

### Rendering options

Press U to hide or restore the timing panel. Start with `RALLY_HUD=0` for clean screenshots. H still shows help and the instruments stay active.

OpenGL uses GLSL generated from Aether quotes for the road, foliage and cockpit. `RALLY_SHADERS=0` selects the standard ae3d materials. Set `AE3D_API=vulkan` to try the experimental Vulkan hooks. Software Mesa can render the dashboard and parts of the car black. `RALLY_VIEW=1` selects the camera closest to the repository cover. Q cycles the quality presets. Ultra and Maximum enable shadows. The forest cards themselves do not cast shadows. The rain volume is concentrated near the camera to reduce particle work.

The OpenGL windscreen uses an Aether quoted screen pass with the projected pane basis. Set `RALLY_REFRACTION=0` for HUD drops on either backend. They are also used with `RALLY_SHADERS=0`. The refraction pass currently samples the composite before FXAA. The door mirrors and helmet visor share the quoted `woods` function in [cabinshader](port-ae3d/src/cabinshader/module.ae). It draws procedural fir silhouettes, ground and sky along the reflected view direction. Vehicle travel scrolls the trees. Neither surface shows a live rear camera feed. The fourth driver weight identifies the visor on helmet vertices. The converter preserves this flag in UV tile 513 and uses tile 512 for helmet paint.

Medium and higher presets enable Ae3D screen-space reflections in OpenGL driving views. The horizontal plane follows the road height ahead of the car or just behind it in chase view. Use `RALLY_SSR=0` to isolate the other reflections.

On High and above the asphalt shader also reflects the exterior camera image. It projects a reflected viewing ray using the local crown, longitudinal slope and asphalt normal map. The effect fades at the gravel boundary and the edge of the capture. It approximates distant objects and can misplace nearby ones. Use `RALLY_GLOSS=0` to omit this layer, `RALLY_EXTERIOR=0` to disable the entire secondary view, or `RALLY_EXTERIOR=2` to inspect the captured image in the top left.

See [GAPS.md](GAPS.md) for dependency issues and [PROGRESS.md](port-ae3d/PROGRESS.md) for remaining work.

### Repeatable cockpit measurement

Run `RALLY_BENCH=1 ./build/rally` with the window in the foreground. Each pass starts the car at the same point, advances four fixed ticks per rendered frame, discards the first 30 frames and times the next 60. The eight passes show the full cockpit, then omit one group at a time (glass, driver body, five interior meshes, instanced roadside scenery, rain streaks, screen-space reflections), then repeat the full scene. The rain pass hides drawing but keeps the weather simulation active. Compare both full passes to spot changes in host load. The game exits after the last sample. This is a rendering test. Use `RALLY_PROFILE=1` separately to measure wall-clock simulation rate.

Compare both full runs before attributing a difference to a particular effect. Vsync can hide improvements at the refresh limit. Glass CPU time includes projection and HUD submission, excluding the GPU work.
