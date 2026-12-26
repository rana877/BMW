# BMW X6 M RC car, scroll-driven landing page

Vite, GSAP ScrollTrigger and Lenis. Each video in `assets/videos/` is turned into WebP frames, which scrolling plays forwards and backwards on a `<canvas>`.

## Run

```bash
npm install
npm run dev       # local preview
npm run build     # finished site in dist/
```

## Before going live

- **Order button:** put your shop or WhatsApp link in `src/config.js`. While it is empty the page says "Ordering opens soon."
- **Specifications:** the size, 2.4 GHz and age figures in `index.html` come from retailer listings for the Rastar 1:14 X6 M. Check them against your own box.
- **Trademarks:** BMW and Rastar names and logos appear on the page. Make sure you are allowed to use them for selling.

## Change a video

1. Save it as `assets/videos/<scene>.mp4` (`hero`, `orbit`, `detail`, `exploded`, `drive`).
2. Run `npm run media -- <scene>` (needs ffmpeg).

Trim points and the portrait crop are at the top of `scripts/build-media.mjs`. A scene with no video is left off the page.

## How the videos were made

Gemini "Create video", landscape, 10 seconds. Reference image: `assets/images/product.jpg` for the hero, `studio_ref.png` (the hero's last frame) for the other car shots, so the car and light match.

| Scene | Shot |
|---|---|
| hero | Low three-quarter front. Darkness with a rim light, headlights come on, then a softbox reveals the body. Very slow dolly in. |
| orbit | Starts on the reference frame. Smooth low orbit from front to rear. Gemini swung back after the rear, so frames after 140 are cut. |
| detail | Macro glide in one direction: grille, headlight, front wheel. |
| exploded | Locked camera. Body shell lifts off a toy chassis with motor, circuit board and steering linkage. Illustration only. |
| drive | Low leading shot at night on wet asphalt, camera moving backwards in front of the car. |

Gemini failed three times on a video of the remote, so that section uses the real product photo.

Every prompt also asked for: the exact car from the reference, one continuous shot, constant speed, no cuts, no people or hands, no on-screen text.

`assets/rejected/` holds the first driving take, in which the car flips direction.
