# Rally visual comparison

Open [index.html](index.html) locally in a browser. Select a camera and drag the divider, or use the buttons to see either renderer at full width. The slider also takes arrow keys.

## Findings in priority order

1. **Restore the clearings and distant hills.** Both the opening bend and the 544 m chase shot lose the view into the distance. The browser uses `openAt` in [game.js](../../game.js) to move the forest edge from 7.2 m to as far as 57.2 m. [The port](../src/forest/module.ae) places tall trees in four rows starting at 5.6 m, with a random offset. Match the placement rule, horizon, wire fence and undergrowth first. Check collision positions as well as visible trunks. The chase frame shows hard horizontal cutoffs beneath some distant trees. Inspect terrain coverage and fog at that bend before attributing this to a particular shader.
2. **Match cockpit framing, then restore detail.** Behind the driver, the native wheel sits lower, the helmet fills more of the left edge and the lower dashboard lacks the original switches, vent and cables. The browser points the camera down by about 7.9° and left by 9.2°. The native eye-to-target vector gives about 3.4° down and 12.3° left before motion. Adjust framing before deciding how much geometry to add. The pale gloves have conspicuous black patches and the native suit and helmet lack the original fabric and lacquer detail.
3. **Blend the road into the verge.** The native surface has a strong straight edge, broad silver highlights and a narrow dark shoulder. The browser has irregular gravel, cracks, ochre run-off and distinct pools. Match the edge mask and distribution of wet patches before tuning reflection brightness.
4. **Refine the rear and the glass.** The car outline, centre stripe and number agree closely. The native lamp bars, black rear window, missing exhaust detail and concentrated white spray stand out. Compare curved wipe streaks after aligning the phase. The browser starts at 0.1 of a 2.3-second cycle and the native blade starts at zero. A still frame cannot establish the relative clearing time.
5. **Match studio lighting and orbit.** The initial elevation is 0.10 radians in the browser and 0.27 in the port. The port has a prominent dark dash block, flatter wheels and a hard end to the studio floor. The browser has a softer backdrop and contrasting front and rear springs.

## What matches

Both games start from reset, run autopilot at 240 Hz and draw one frame at High quality, 960 × 540, with the timing overlay hidden. Each camera gets a fresh run. The instruments remain visible. These are lossless screenshots from the game, without resizing, registration or colour correction.

| View | Time | Ticks | Three.js | Ae3D |
|---|---:|---:|---|---|
| Behind driver | 1.5 s | 360 | [Browser](browser-1-360.png) | [Native](native-1-360.png) |
| Driver's eyes | 10 s | 2400 | [Browser](browser-2-2400.png) | [Native](native-2-2400.png) |
| Chase | 24 s | 5760 | [Browser](browser-3-5760.png) | [Native](native-3-5760.png) |
| Studio | 0 s | 0 | [Browser](browser-4-0.png) | [Native](native-4-0.png) |
| Windscreen diagnostic | 1.5 s | 360 | [Browser](browser-5-360.png) | [Native](native-5-360.png) |

The logged X and Z positions, yaw and forward speed agreed to the native log’s printed precision in all five pairs. The frames match simulation time and camera selection. They preserve each renderer's camera placement, rain, lighting and wiper phase. Neither camera has accumulated a moving shot's suspension or motion-blur history. The browser uses Chromium WebGL with SwiftShader. The native captures used the Aether 0.1025.0 development build with Ae3D 42be86e1 and Mesa llvmpipe OpenGL under Xvfb. These frames cannot establish frame pacing or how smooth a wiper stroke looks in motion.

## Reproduce a pair

Build the port as described in the [project README](../../README.md). From the repository root, run the following for the first pair. Change the view and tick count using the table for the others.

```sh
RALLY_VIEW=1 RALLY_CAPTURE_TICKS=360 RALLY_HUD=0 RALLY_QUALITY=2 \
AE3D_SNAPSHOT=/tmp/native-1-360.png xvfb-run -a ./port-ae3d/build/rally
```

The capture mode accepts 0 to 72,000 ticks, advances the vehicle once from reset, steps the camera mount for 1/60 second and exits after a single rendered frame. Omit the variable to play normally.

Run `node serve.mjs`, visit [manual mode](http://127.0.0.1:8080/?manual&q=2&w=960&h=540), start the game and wait for loading to finish. Run this in the browser console. Reload before each pair. Browser view numbers are zero-based.

```js
const view = 1, ticks = 360
const r = window.__rally
r.setLevel(2)
r.setView(view - 1)
r.step(ticks / 240)
r.draw(1 / 60)
console.log(r.state, r.car.x, r.car.z, r.car.psi, r.car.vx)
const link = document.createElement('a')
link.href = document.querySelector('canvas').toDataURL('image/png')
link.download = `browser-${view}-${ticks}.png`
link.click()
```
