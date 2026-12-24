# Rally port dependency gaps

Tested with Aether 0.1020.0, ae3d 92750efa and its aephysics checkout bc7ce26 on Linux. The port uses ae3d.hud directly. AetherUI is outside this build.

## ae3d dependency on aephysics

- **Duplicate articulation query blocks compilation.** Running `ae build src/main.ae -o build/rally` with the aephysics patch pointing directly at the checkout raises E0400. In `aephysics/articulation/module.ae`, lines 2086 and 4340 both define `articulation_dof_count`. Only the latter calls `link_dofs`, which counts a free joint as six degrees of freedom. The build script keeps that definition in a private build copy. Remove the copy and point the manifest back to the submodule once upstream ships a single definition. This is a source conflict correctly diagnosed by Aether.

## ae3d textures

- **WebP input.** The source textures are WebP. The decoders in `src/ae3d/picture/module.ae` cover PNG, JPEG, GIF, TGA and BMP. The offline art converter uses Pillow to decode WebP and save PNGs. Native WebP support would avoid that conversion for the original maps.

## ae3d rendering

- **OpenGL camera masks.** Assigning the painted shell to render layer 2 and calling `core.camera_set_hidden_layers(cam,4)` left the paint across the dashboard in OpenGL. In this checkout Vulkan calls `core.model_hidden_by` and the GL draw path has no corresponding check. The port toggles the relevant models' `visible` fields directly on both backends.
- **Rain cost and intensity are coupled.** At intensity 0.78, `weather.set` selects 82,400 streaks. A public count and extent setting independent of sky and road wetness would help on virtual GPUs. The port currently narrows the weather volume, sets the count to 6,200 and updates the particle model's draw count.
- **Shader portability.** The port now authors all custom stages in the Aether GPU DSL. The model path passes generated OpenGL 4.1 sources to `core.shader_new`. Vulkan still uses standard materials and a static driver. Equivalent Vulkan pipelines and bindings remain unimplemented in the port.

- **Scene colour in an OpenGL screen pass.** The quoted shader API has `gpu.bind_scene_color`. In this GL checkout, `draw_screen_pass` assigns sampler units without explicitly binding the requested scene image. The rally lens uses sampler zero with FXAA enabled, where the current renderer leaves its display-ready composite. This depends on pass ordering and replaces the FXAA output in the cockpit. A stable binding for the resolved frame would remove that dependency. Set `RALLY_REFRACTION=0` to use projected HUD drops instead.

- **Vulkan fallback on software Mesa.** On llvmpipe, three frames in view 2 showed heavy speckling over the dashboard and gloves. The same camera in OpenGL was clear. Reproduce with `AE3D_API=vulkan RALLY_VIEW=2 AE3D_FRAMES=3 AE3D_SNAPSHOT=/tmp/rally-vk.png ./port-ae3d/build/rally`. This is a backend difference under investigation. Hardware Vulkan has not been tested.

- **Variable swap delays on virgl.** With vertical sync, 14 measured chase frames averaged 506 ms inside Ae3D drawing and 1.07 ms in simulation during a slow desktop interval. The earlier executable also slowed down. Forcing Mesa swap interval zero for a separate 28-frame test reduced drawing to 3.92 ms. These measurements include driver waits. They do not establish an engine defect.

## Aether 0.1020.0

No confirmed compiler or runtime defect so far. The standalone executable uses the native Aether simulation. The JavaScript comparison is an optional development test.

## Ae3D OpenGL quality

- **Supersampling.** `renderer_set_render_scale` in `ae3d/gl/module.ae` clamps the scale to 0.25–1.0. The port uses 65% and 85% on Low and Medium. High through Maximum use native resolution and scale other effects, including vegetation range and rain density.
