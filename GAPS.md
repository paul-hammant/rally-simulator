# Rally port dependency gaps

Tested with Aether 0.1020.0, ae3d 92750efa and its aephysics checkout bc7ce26 on Linux. The port uses ae3d.hud directly. AetherUI is outside this build.

## ae3d dependency on aephysics

- **Duplicate articulation query blocks compilation.** Running `ae build src/main.ae -o build/rally` with the aephysics patch pointing directly at the checkout raises E0400. In `aephysics/articulation/module.ae`, lines 2086 and 4340 both define `articulation_dof_count`. Only the latter calls `link_dofs`, which counts a free joint as six degrees of freedom. The build script keeps that definition in a private build copy. Remove the copy and point the manifest back to the submodule once upstream ships a single definition. This is a source conflict correctly diagnosed by Aether.

## ae3d textures

- **WebP input.** The source textures are WebP. The decoders in `src/ae3d/picture/module.ae` cover PNG, JPEG, GIF, TGA and BMP. The offline art converter uses Pillow to decode WebP and save PNGs. Native WebP support would avoid that conversion for the original maps.

## ae3d rendering

- **Wet-road reflection plane.** Ae3D's SSR pass accepts one horizontal road height. This stage has changing gradients, camber and a crown. We update the plane height each frame and use the procedural canopy shading outside its tolerance. A surface mask and per-pixel normals would make the reflection follow the entire road.
- **Exterior light samples.** The browser samples a separate image of the exterior for cabin lighting. The port estimates four samples from tree coverage. A resolved exterior texture accessible to the cabin material would also let nearby signs and the road tint the light. This is a limitation of the current single-view integration.

- **OpenGL camera masks.** Assigning the painted shell to render layer 2 and calling `core.camera_set_hidden_layers(cam,4)` left the paint across the dashboard in OpenGL. In this checkout Vulkan calls `core.model_hidden_by` and the GL draw path has no corresponding check. The port toggles the relevant models' `visible` fields directly on both backends.
- **Rain cost and intensity are coupled.** At intensity 0.78, `weather.set` selects 82,400 streaks. A public count and extent setting independent of sky and road wetness would help on virtual GPUs. The port currently narrows the weather volume, sets the count to 6,200 and updates the particle model's draw count.
- **Vulkan hook pipeline cost.** Ae3D’s `vkhooks.pipes_for` keys pipelines by hook object. An early cabin test using four hook objects exceeded 4 GiB RSS on llvmpipe. Sharing one hook across the driver, cabin, road and vegetation reduced peak RSS to 2,743,388 KiB in a five-view run. The port encodes the mesh type in UV tiles because it needs per-model data on non-instanced draws.

- **Scene colour in an OpenGL screen pass.** The quoted shader API has `gpu.bind_scene_color`. In this GL checkout, `draw_screen_pass` assigns sampler units without explicitly binding the requested scene image. The rally lens uses sampler zero with FXAA enabled, where the current renderer leaves its display-ready composite. This depends on pass ordering and replaces the FXAA output in the cockpit. A stable binding for the resolved frame would remove that dependency. Set `RALLY_REFRACTION=0` to use projected HUD drops instead.

- **Black cockpit on software Vulkan.** On Mesa llvmpipe, the centre of the lower quarter of views 1, 2 and 5 rendered black. Parts of the exterior and studio wheels were black too. Dark, speckled interiors also occurred before the hook migration. Disabling refraction and mesh caching and choosing Low did not resolve the cockpit failure. Reproduce with `VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json AE3D_API=vulkan xvfb-run -a ./port-ae3d/smoke.sh`. The cockpit check now detects this even when the road has good contrast. Cause unresolved. Hardware Vulkan remains untested.

- **Variable swap delays on virgl.** With vertical sync, 14 measured chase frames averaged 506 ms inside Ae3D drawing and 1.07 ms in simulation during a slow desktop interval. The earlier executable also slowed down. Forcing Mesa swap interval zero for a separate 28-frame test reduced drawing to 3.92 ms. These measurements include driver waits. They do not establish an engine defect.

## Aether 0.1020.0

No confirmed compiler or runtime defect so far. The standalone executable uses the native Aether simulation. The JavaScript comparison is an optional development test.

- **Negative constants in quotes.** A quoted comparison with a module constant declared as `const RIGHT = -520.0` produced E0800. The positive literal `520.0` with negation inside the quote compiled. This appears to be a limitation of the literal-constant rule.

## Ae3D OpenGL quality

- **Supersampling.** `renderer_set_render_scale` in `ae3d/gl/module.ae` clamps the scale to 0.25–1.0. The port uses 65% and 85% on Low and Medium. High through Maximum use native resolution and scale other effects, including vegetation range and rain density.
