# Porting Rally Simulator from browser JavaScript to Aether

**Keep a game you can drive at every stopping point.** That was the organising principle of this port. Get a car moving on the new renderer early, move one responsibility at a time, and keep the old implementation available until its replacement passes the same test. If work stops for a month, the next person should be able to drive the last good version, see what changed and pick up one small piece.

The original [game.js](game.js) runs in the browser with Three.js. Node serves the files and can run the physics without a browser. The destination was one Debian x86-64 executable running the game in Aether with Ae3D. It loads converted assets and system libraries. Python handles offline asset conversion, and Node remains useful for an optional comparison test. Neither runs during play.

| First playable Ae3D cockpit | Later native cockpit |
|---|---|
| ![Early cabin with simplified geometry](port-ae3d/shots/early-cabin.png) | ![Native cabin with steering, instruments and rain film](port-ae3d/shots/water-film.png) |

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

For headless captures use `xvfb-run -a ./port-ae3d/smoke.sh`. The [technical porting notes](port-ae3d/PORTING.md) cover the code layout, repeatable benchmark and shader build.
