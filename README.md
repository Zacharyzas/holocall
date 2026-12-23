# HoloCall

**Video calls where the other person looks 3D, like they are sitting behind a window.**
You lean, and your view of them shifts. No headset and no special camera: an ordinary laptop
webcam and an ordinary phone.

Built for Cosmo Hacks 2026. Theme: *Tech for Student & Community Life*.

## The problem

Students move away for school. Families live far apart. A normal video call shows a flat
picture on glass, and it never quite feels like being in a room together. Your brain expects
a person to have depth: when you move your head, their nose should shift against their ears,
and they should shift against the wall. HoloCall brings that back.

## What works today

- [x] **1. Mirror**: see yourself in 3D, live, from one webcam
- [ ] 2. Call: laptop to phone, both people in 3D
- [ ] 3. Presence: the window effect on the phone, life size, sound that follows the person
- [ ] 4. Ghost mode: a soft glowing outline instead of video, wave to call
- [ ] 5. 3D moments album
- [ ] 6. Dinner mode

## Run it

You need [Node.js](https://nodejs.org) 22 (LTS) and Chrome or Safari 26 or newer.

```bash
git clone https://github.com/Zacharyzas/holocall.git
```
```bash
cd holocall
```
```bash
npm install
```
```bash
npm start
```

The first start downloads about 80 MB of AI models. After that it works offline.

- **On the computer:** open <http://localhost:3000> and click *Turn on camera*.
- **On a phone on the same Wi-Fi:** open the `https://…/phone-test` address shown in the
  terminal. The browser warns you once, because our local certificate is home-made. On iPhone:
  *Show Details*, then *visit this website*.

Press **H** to hide all buttons for a clean recording.

## How it works

```mermaid
flowchart TD
  cam["Webcam: a flat picture"] --> depth["Depth AI: how close is each pixel?"]
  cam --> person["Person AI: which pixels are the person?"]
  cam --> face["Face AI: where is the viewer's head?"]
  depth --> clean["Smooth it, so it doesn't flicker"]
  clean --> mesh["Push a grid of points forward and back to match the depth"]
  person --> mesh
  person --> room["Remember the wall behind the person"]
  room --> draw
  mesh --> draw["Draw the scene exactly as seen from the viewer's head"]
  face --> draw
  draw --> screen["The screen looks like a window"]
```

Every file and idea is explained in plain English in [docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md).

## Privacy

All AI runs inside your browser, on your own device. The pages carry a security rule
(`connect-src 'self'` in [vite.config.ts](vite.config.ts)) that makes the browser refuse
connections to any other server. That also blocks the usage statistics that MediaPipe would
otherwise send to Google.

## How we used AI

**To build it:** we wrote HoloCall during the event together with
[Claude Code](https://claude.com/claude-code), Anthropic's AI coding assistant. We decided what
to build, tested it on our own devices and tuned how it looks.

**Inside the app** (all of it runs locally):

| Model | What it does for us |
| --- | --- |
| Depth Anything V2 Small | Guesses how close every pixel is |
| MediaPipe Selfie Segmenter | Separates the person from the room |
| MediaPipe Face Landmarker | Finds the viewer's eyes, so we know where they look from |

## Credits and licenses

| Project | License |
| --- | --- |
| [Depth Anything V2 Small](https://github.com/DepthAnything/Depth-Anything-V2) ([ONNX version](https://huggingface.co/onnx-community/depth-anything-v2-small)) | Apache-2.0 (the Small version only; larger ones are non-commercial) |
| [MediaPipe Tasks and models](https://github.com/google-ai-edge/mediapipe), Google | Apache-2.0 |
| [Transformers.js](https://github.com/huggingface/transformers.js), Hugging Face | Apache-2.0 |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime), Microsoft | MIT |
| [three.js](https://github.com/mrdoob/three.js) | MIT |
| [Vite](https://github.com/vitejs/vite) | MIT |
| [TypeScript](https://github.com/microsoft/TypeScript), Microsoft | Apache-2.0 |

The head-tracking filter follows the published "1€ Filter" method by Casiez, Roussel and Vogel
(CHI 2012). The code is our own.
