# Rally port dependency gaps

Tested on Linux with Aether 0.1025.0 and two Ae3D revisions, each with its pinned aephysics. The optimized build used `92750efa` with `0e868de`. The development build used `1044cb50` with `a60db27`. Both passed all five OpenGL camera checks. The port uses `ae3d.hud` directly and has no AetherUI dependency. The Vulkan and virgl measurements below are historical.

## Aether

- **Negative constants in quotes.** Aether 0.1025.0 still reports E0800 for `const RIGHT = -520.0` used directly in the quoted comparison and subtraction in [rallyhooks](port-ae3d/src/rallyhooks/module.ae). Keep the positive literal and negate it inside the quote. This is a restriction on literal constants. The compiler accepts the existing workaround.

## Ae3D textures

- **WebP input.** The source textures are WebP. The decoders in `src/ae3d/picture/module.ae` cover PNG, JPEG, GIF, TGA and BMP. The offline art converter uses Pillow to decode WebP and save PNGs. Native WebP support would avoid that conversion for the original maps.

## Ae3D rendering

- **Wet-road reflection plane.** Ae3D's SSR pass accepts one horizontal road height. This stage has changing gradients, camber and a crown. We update the plane height each frame and use the procedural canopy shading outside its tolerance. A surface mask and per-pixel normals would make the reflection follow the entire road.
- **Cloud history in an OpenGL view.** At Ae3D `42be86e1`, rendering a second camera with rain and positive cloud cover crashes in `gl_render_clouds` at `gl/module.ae:7585`. The secondary view swaps in null cloud texture and framebuffer arrays. [The exterior capture](port-ae3d/src/exterior/module.ae) temporarily sets cloud cover to zero around `engine.view_render`, restoring it for the main view. The OpenGL view texture is accessible through the material emissive slot.

- **OpenGL camera masks.** Assigning the painted shell to render layer 2 and calling `core.camera_set_hidden_layers(cam,4)` left the paint across the dashboard in OpenGL. In this checkout Vulkan calls `core.model_hidden_by` and the GL draw path has no corresponding check. The port toggles the relevant models' `visible` fields directly on both backends.
- **Rain cost and intensity are coupled.** At intensity 0.78, `weather.set` selects 82,400 streaks. A public count and extent setting independent of sky and road wetness would help on virtual GPUs. The port currently narrows the weather volume, sets the count to 2,600–14,500 according to the quality preset and updates the particle model's draw count.
- **Vulkan hook pipeline cost.** Ae3D’s `vkhooks.pipes_for` keys pipelines by hook object. An early cabin test using four hook objects exceeded 4 GiB RSS on llvmpipe. Sharing one hook across the driver, cabin, road and vegetation reduced peak RSS to 2,743,388 KiB in a five-view run. The port encodes the mesh type in UV tiles because it needs per-model data on non-instanced draws.

- **Scene colour in an OpenGL screen pass.** The quoted shader API has `gpu.bind_scene_color`. In this GL checkout, `draw_screen_pass` assigns sampler units without explicitly binding the requested scene image. The rally lens uses sampler zero with FXAA enabled, where the current renderer leaves its display-ready composite. This depends on pass ordering and replaces the FXAA output in the cockpit. A stable binding for the resolved frame would remove that dependency. Set `RALLY_REFRACTION=0` to use projected HUD drops instead.

- **Black cockpit on software Vulkan.** On Mesa llvmpipe, the centre of the lower quarter of views 1, 2 and 5 rendered black. Parts of the exterior and studio wheels were black too. Dark, speckled interiors also occurred before the hook migration. Disabling refraction and mesh caching and choosing Low did not resolve the cockpit failure. Reproduce with `VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json AE3D_API=vulkan xvfb-run -a ./port-ae3d/smoke.sh`. The cockpit check now detects this even when the road has good contrast. Cause unresolved. Hardware Vulkan remains untested.

- **Variable swap delays on virgl.** With vertical sync, 14 measured chase frames averaged 506 ms inside Ae3D drawing and 1.07 ms in simulation during a slow desktop interval. The earlier executable also slowed down. Forcing Mesa swap interval zero for a separate 28-frame test reduced drawing to 3.92 ms. These measurements include driver waits. They do not establish an engine defect.

## Ae3D OpenGL quality

- **Supersampling.** `renderer_set_render_scale` in `ae3d/gl/module.ae` clamps the scale to 0.25–1.0. The port uses 65% and 85% on Low and Medium. High through Maximum use native resolution and scale other effects, including vegetation range and rain density.
