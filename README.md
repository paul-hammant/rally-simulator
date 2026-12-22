# Rally simulator

A rainy forest rally stage you can drive in the browser, written with three.js.

![View from behind the driver](media/cover.jpg)

This is a learning project: a drivable recreation inspired by the rally demo clip on [OpenAI's Voyager page](https://openai.com/index/voyager/). It is not affiliated with OpenAI and contains none of their footage or files. The code was written with Claude Opus 5.6.

I drove the course by hand and checked the steering, brakes and handbrake.

## Run it

You need [Node.js](https://nodejs.org) and a current Chrome or Edge on a computer. There is nothing to install.

```
node serve.mjs
```

Open http://localhost:8080. Opening `index.html` by double-clicking does not work, because the page loads files from `assets/`.

## Controls

| Key | Action |
|---|---|
| ↑ / ↓ | throttle / brake, reverse |
| ← → | steer |
| Space | handbrake |
| C or 1-5 | camera |
| P | autopilot |
| R | back to the road |
| Q | quality |
| M / H | sound / help |

There is gamepad support in the code, but it has not been tested with this version.

## What is in it

- A 1.66 km closed course with forest, rain, puddles, fences and bend signs
- Car physics at 240 steps per second: suspension, tire slip, gears, handbrake
- A windshield where drops smear in the wind and come back after each wiper pass
- Engine, rain, tire and wiper sound made in code

The course, car, cockpit, rain, light and sound are code. The plants and ground are CC0 scans from Poly Haven, and the driver is a generated 3D model. See [ASSETS.md](ASSETS.md).

## Problems worth reading about

**A cockpit that flashed black.** One pixel of the outside view came out as NaN, and the blur pass spread it across the whole cockpit. A check before the blur now replaces broken values. What broke the pixel in the first place is still unknown.

**A car that glided.** Tracking a dashboard box over 240 frames gave a vertical shake of 5.83 px in the reference clip and 2.56 px here. It is now 6.05 px, but the shaking is still about half as fast (2.9 Hz against 5.6 Hz).

**File size.** The assets went from 112 MB to 26 MB by storing positions in 16 bits as differences between neighboring points, and halving the ground textures. Four test frames differ from the full-size version by a PSNR of 40 to 46 dB.

## Speed

| Graphics | Setting | Time per frame |
|---|---|---|
| RTX 5090, 1920x1080, full-size version | highest | about 14 ms (median) |
| Radeon 740M integrated, 1600x900 window | medium | 26 ms |
| Radeon 740M integrated, 1600x900 window | low | 19 ms |

On automatic, the quality drops by itself when frames are slow.

## Still missing

- The roadside bushes repeat.
- No mud is washed across the bends.
- The reflection in the helmet visor is too sharp.
- It cannot be driven on a phone.

## Test

```
node test/physics.cjs
```

## License

The code is MIT. The driver model is not; see [ASSETS.md](ASSETS.md).
