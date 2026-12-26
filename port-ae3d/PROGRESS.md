# Native port progress

## Baseline

The first playable version used a Node launcher and one synchronous request per rendered frame. The old 100 ms cap lost simulation time below 10 FPS. Historical captures are preserved separately from the smoke tests.

[First live virgl capture](shots/early-virgl.jpg) · [Chase](shots/early-chase.png) · [Cabin](shots/early-cabin.png)

## Native migration

[Native cabin](shots/native-cabin.png) · [Native chase](shots/native-chase.png)

- Track, surface sampling, vehicle, four suspension corners, gearbox, tyres, autopilot, steering and lap timing run in Aether.
- The build and runtime no longer depend on Node. The original browser game remains intact as a regression reference.
- The original compact driver, cabin and plant assets feed the offline converter. The OpenGL driver uses the original skin weights, a two-link arm pose and moving gloves. The native scene includes dashboard instruments, projected rain, a wiper and GPU foliage.
- The native trace matched 18,705 JavaScript samples within 0.00001 absolute error. This comparison covers 150 seconds of autopilot and four manual scenarios, including reverse and handbraking. A separate check of 1,661 exact segment boundaries found a maximum height difference of 3.90 mm.

## Still open

- Match [the reference cover](../media/cover.jpg) more closely. The cockpit instruments, foliage density, car shell, spray and lighting differ. The OpenGL wet film approximates reflected sky. The OpenGL rain pass refracts the frame. Other paths use projected vector shapes.
- Sustain 30 FPS on virgl, with 60 FPS as the longer-term target. A brief fast sample does not establish sustained performance. Check the cabin and chase camera separately.
- Align the Vulkan material and animation path with OpenGL. Add the original cutaway studio, gamepad support and more complete audio.

## Verification on Debian x86-64

The optimized OpenGL build ran two 110-frame trials on Mesa virgl (Intel ADL GT2) at the default 960×540 window size. The one-second reports showed 47 and 60 FPS in chase and 14–20 FPS in the cabin. Simulation throughput was 239–240 ticks/s, with under 0.07 ms per frame spent advancing physics. These are short runs. The cabin fell below target in those trials.

All five OpenGL views produced captures under Xvfb. The software Vulkan driver rendered the driver view, with visible noise in the dark cabin. A separate native manual-control run under Xvfb switched from autopilot to manual, changed camera and displayed help. A trace of execve and socketpair recorded only the game launch.

## Live cockpit instruments

[Over the shoulder on virgl](shots/live-cabin.png) · [Driver view on llvmpipe](shots/live-driver.png)

The steering column carries an emissive display with gear, speed, RPM rounded to hundreds and ten shift lights. View 2 shows the entire display. The driver's glove can obscure the right edge in view 1. The driver and windscreen cameras share the lower aim point. Native tests cover rain clearing through both blade reversals.

On the same virgl desktop at 960×540, the optimized cockpit replay measured 60.4 and 60.0 FPS in its two full passes. A separate 900-frame wall-clock run in view 1 reported 9 FPS in the first second and 48–61 FPS thereafter, with 239–241 physics ticks/s throughout. The five-camera Xvfb smoke test ran concurrently. Startup and longer drives still need profiling. These measurements do not isolate a single cause for the earlier slow frames.

## Steering wheel and cockpit comparison

| Browser cover | Native OpenGL on virgl |
| --- | --- |
| ![Cover](../media/cover.jpg) | ![Native cockpit](shots/wheel.png) |

The cameras show different points on the course. Reproduce the native frame from the repository root with `RALLY_HUD=0 RALLY_BENCH=1 AE3D_SNAPSHOT=/tmp/cabin.png ./port-ae3d/build/rally`. Press U during normal driving to toggle the panel.

View 1 now looks farther up the road. The wheel has tapered spokes, a recessed hub, six fasteners, a curved stripe and four controls. The glove mesh uses 13,912 triangles per hand. OpenGL adds dashboard grain and a seam. At this stage the driver had visible helmet and glove artefacts, the pillars obscured more of the road than in the cover, and the rain lacked refraction.

The refreshed optimized build measured 60.6 and 60.1 FPS in the full passes with the HUD hidden. The previous build with its original assets and HUD enabled measured 36.6 and 33.7 FPS earlier in the same session. The runs had different loads and conditions, so these numbers cannot establish a speedup.

## Forest, weather and exterior pass

| Browser cover | Native OpenGL replay |
| --- | --- |
| ![Cover](../media/cover.jpg) | ![Cockpit](shots/forest-cabin.png) |

[Chase at 769 m](shots/forest-chase.png) · [Exterior livery](shots/forest-orbit.png)

The forest now has a second layer of young firs and ferns. The wet film varies across the wheel paths and shoulders. An Aether screen shader samples the rendered scene through drops and clears them as the blade passes. The driver's helmet retains the original visor layers. The coupe has tinted glazing, side numbers, alloy wheels, brake lights and rear tyre spray. Reflections are approximate. The gloves and tree silhouettes still differ from the cover.

### Virgl pacing

The old benchmark reset the rendering variant after the last measured pass, hiding the glass in its screenshot. The new snapshot holds the full scene. Both timed full passes measured 60.0 FPS with the new frame cap. A separate real-time test used 1,800 frames per view. The combined command terminated during the second launch, so chase ran separately.

| Camera | First interval | Subsequent intervals | Mean FPS after startup | FPS range after startup | Physics ticks/s |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cabin | 48 | 29 | 59.8 | 56–60 | 239–240 |
| Chase | 46 | 32 | 53.8 | 49–59 | 239–241 |

Both drives stayed above 30 FPS in every reported interval. Chase still falls short of a steady 60. These tests cover about half a minute per view. The previous synced run dropped below 2 FPS on the same virgl desktop. The default OpenGL executable now requests swap interval zero and uses the engine's 60 FPS cap. This can introduce tearing. Use `RALLY_VSYNC=1` to restore display sync.

## Windscreen and verge clearance

The [wiper assembly](shots/wiper.png) rotates about a fixed spindle 30 mm below the windscreen. A rubber edge, backing strip and linked carrier sweep the pane between 90 and 660 mm from the spindle. Both rain paths use the same circular sweep.

| Compression disabled | Compression enabled |
| --- | --- |
| ![Shrubs through cabin](shots/verge-before.png) | ![Clear cabin](shots/verge-after.png) |

These captures use a temporary test build parked on shrub 26 of the first section at the same wiper phase. The normal game always compresses shrubs and young firs that overlap the rotated car footprint. Their roots stay fixed and their height recovers over 1.25 simulation seconds. Mature trunks keep their original collision behaviour.

## Driver wrists and water film

[Clockwise lock](shots/wrist-right.png) · [Anticlockwise lock](shots/wrist-left.png) · [Driving on virgl](shots/water-film.png)

The two lock captures use a test build with the steering angle fixed at ±1.75 radians. The OpenGL driver and glove cuffs share wrist and elbow targets. The driver's-eye view hides the helmet and keeps the sleeves. The glove conversion retains cuff weights and adds an inner lining at the sleeve opening.

The refraction pass tracks the last blade crossing on both strokes. A brief blur follows the rubber and curved streaks fade more slowly. These effects use the default OpenGL shaders. Vulkan and the standard-material fallback retain static posing and simple rain.

In a 360-frame cockpit drive on virgl the first interval reported 36 FPS. The next five reported 59–60 FPS and physics stayed at 239–241 ticks/s.

## Cutaway, controls and camera pass

[Studio](shots/studio.png) · [Drop view](shots/drops.png)

View 4 exposes steering links, moving dampers and springs. View 5 isolates windscreen drops. Chase follows the car over crests and the driver's view responds to steering. The sequential lever kicks with gear changes and the handbrake pivots with manual input.

The 360-frame cockpit run on virgl began at 29–42 FPS on High. Automatic quality selected Medium and the last four intervals reported 50–53 FPS at 239–241 physics ticks/s. Controller checks use injected input. Physical gamepad testing remains open.

The quoted windscreen shader adds a short radial blur at speed. Mirrors and road reflections remain approximations. The wiper sound could not be saved locally and is absent from this build.

## Aether mesh shaders

The road, foliage and cabin now use paired Aether quotes. The windscreen already used a quoted fragment pass. Run `./check-shaders.sh` to inspect the generated mesh programs.

Compared the last frames of two `RALLY_BENCH=1 RALLY_HUD=0` runs on virgl, before and after migration. At 960 × 541, 93.15% of RGB pixels matched exactly. Mean absolute channel difference was 0.188 out of 255. The two full cockpit passes took 24.36 and 23.99 ms/frame before, 24.05 and 27.11 ms/frame after. This comparison checks one camera and does not establish a speed improvement.

## Vulkan shader pass

The windscreen uses the same Aether quote on both backends. Vulkan now runs lit hooks for the driver, gloves, cabin, asphalt and vegetation. The ten generated SPIR-V stages passed validation. The optimized OpenGL build passed all five camera checks, including the lower cockpit check.

In a single llvmpipe session, switching through all five views showed the wet road, tail lamp glow, driver in the studio and wiper streaks. The dashboard and parts of the car were black. Software Vulkan ran at 1–4 FPS in this test. Keep OpenGL selected for driving. See [GAPS.md](../GAPS.md) for reproduction details.

## OpenGL forest, cockpit and rain

The [forest view](shots/forest-detail.png) shows instanced timber, stones and grass. All four plant species have close and middle distance meshes and eight distinct, populated distant views.

The [cockpit view](shots/canopy-light.png) uses four estimates of exterior light from tree coverage. Switching SSR on at High changed the road in matched benchmark captures. The reflection plane follows road height but cannot match every slope. See [GAPS.md](../GAPS.md) for both limitations.

The [glass diagnostic](shots/wind-trails.png) shows outward-moving rain trails. Travel continues across lap boundaries and freezes on pause. All 18,705 physics samples matched the JavaScript reference within tolerance.

On Chromebook virgl at 960 × 540 the optimized run recorded 239–241 physics ticks per second. Adaptive quality stepped down from High through Medium to Low, reaching 51 FPS in the final two intervals.

The optimized OpenGL executable passed all five smoke-test views under Xvfb, including the lower cockpit brightness check.

## Wind, tyres and reflective glass

The native mixer now plays wind with forward speed and blade friction with the cube of the absolute sweep speed. Mute and pause silence both loops. Tyre gain follows slip, wheelspin, handbrake and speed. Crossing the road edge lowers the bandpass centre from 1050 to 380 Hz and adds rolling noise. A one-second Ae3D recording contained 48,000 stereo frames with no clipped samples.

The OpenGL door mirrors and visor reflect a moving procedural forest. In a fixed-camera offscreen test of the emitted driver shader, advancing travel by six metres changed 21,279 pixels on a convex mirror test mesh and 15,740 on the imported visor at 360 × 180. Resetting travel reproduced both initial images exactly. Rebuild the posed mesh to pick up the visor flag when updating from an older build.

All five optimized OpenGL views passed the smoke test. The [driver view](shots/door-mirror.png) shows the left mirror at the edge of the windscreen.

## High quality on Chromebook OpenGL

Aether 0.1025.0, Ae3D `42be86e1`, aephysics `a60db27`, virgl on Mesa Intel ADL GT2, requested window 960 × 540. The optimized pre-change cockpit ran at 33.0 FPS over 11 one-second intervals following startup. The eight-pass development benchmark isolated individual drawing costs. The full-scene readings varied between runs, so small differences do not establish a GPU speedup. Hiding the dashboard consistently made the scene slower.

The [exterior preview](shots/exterior-preview.png) shows the shared texture used in the cabin and on the road. The fixed-frame test measured a mean absolute channel change of 9.02 on the dashboard and 7.95 on the asphalt on llvmpipe. Toggling the asphalt layer alone left the dashboard unchanged. The port keeps the full 240 Hz simulation, with 18,705 reference samples within tolerance.

After camera culling and the exterior lighting and road changes, the optimized 600-frame High drive averaged 33.6 FPS in the cockpit (30–35 after startup) and 27.6 in chase (26–30). Turning off either the secondary view or screen-space reflection alone still left chase below 30 FPS on average.

A paired High test compared the original material and [quoted tyre mist](shots/chase-mist.png) in the same optimized executable. In separate 420-frame chase runs the averages after startup were 31.5 and 37.0 FPS respectively. The lighter shader retains the same 240 spray particles and their ballistic motion. The benchmark uses elapsed time for driving, so faster runs cover less road in a fixed frame count.

Final check with `RALLY_QUALITY=2 AE3D_FRAMES=600 ./profile.sh` on virgl. The cockpit averaged 34.9 FPS (30–38) and chase 37.5 (37–39) after the first interval in each view. Startup measured 26 and 28 FPS respectively. Physics stayed at 239–241 ticks/s. These are one-second samples in short runs on this host, not minimum instantaneous frame rates or whole-lap guarantees.

## Five-view visual pass

The [matched comparison](visual/README.md) now covers the revised clearings and skyline, cockpit controls, gravel shoulders, rear spray, wiper timing and suspension studio. The original native captures remain in `31cf472`.

With Aether 0.1025.0 and Ae3D 42be86e1 on virgl, two High runs of 360 frames measured 2 FPS in the first cockpit interval and 13 FPS in the first chase interval. The next eight intervals averaged 42.0 FPS in the cockpit and 40.4 FPS in chase. Physics held at 239–241 ticks/s. These short runs show a startup hitch and cover only the opening section of the stage.
