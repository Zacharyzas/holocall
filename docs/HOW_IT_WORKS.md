# How HoloCall works

Written so that anyone who has done a little programming can follow it, and explain it.

**The 30-second version:** an AI looks at each webcam picture and guesses how close every pixel
is. We put the picture on a grid of points and push near points forward and far points back, so
it becomes a 3D shape. A second AI finds where your head is. We draw the shape as seen from
there, so the screen behaves like a window.

## The big ideas

### 1. Depth maps

A depth map is a grayscale picture where brightness means closeness. White is near, black is
far. Click **AI depth view** to see ours.

How can an AI see depth in a flat photo? The same way you can with one eye closed. It has
learned from huge numbers of pictures that faces are round, that near things hide far things,
and that things look smaller further away. Our model is Depth Anything V2 Small.

It gives *relative* depth ("this is closer than that"), not centimeters. That causes two
problems, both solved in `depthMath.ts`:

- **Pulsing.** The scale of the numbers changes a little every frame. If we stretched each
  frame to 0–1 on its own, the whole room would breathe in and out. We remember the nearest and
  farthest values and let them change only slowly.
- **Flicker.** Each pixel wobbles. We average over time. But averaging makes moving things leave
  a trail, so when a pixel changes a lot, we skip the averaging and follow it at once.

### 2. From flat picture to 3D shape

Imagine printing the picture on a rubber sheet with 360 × 240 pins under it, then raising each
pin by its depth. That is a *displaced mesh*. The graphics chip moves all 86,000 points, every
frame, in a small program called a *vertex shader*.

One detail makes it look right. We don't push points straight back. We slide each one along the
line from your eye through that point. From the middle, you then see exactly the original video,
with no distortion. The 3D only appears when you move, like in real life.

### 3. No rubber edges

The rubber sheet has a flaw: between your ear and the wall behind you, it stretches. That looks
terrible. We fix it with **two layers**:

- **The person**, cut out using the person AI. At the outline the depth AI is blurry (it slopes
  from you down to the wall), so there we use the depth of the solid person right next to it.
  Inside the person, the mesh is cut wherever depth jumps too sharply, for example around a hand
  held in front of your chest. The *Edge cut* slider decides what "too sharply" means.
- **The room**, with the person removed. The camera can't see the wall behind you. But you move,
  so over time it sees most of it, and we remember what we saw. Spots we have never seen are
  filled with nearby colors.

### 4. The 3D box

If you look at the picture straight on and nothing moves, it looks like ordinary video. That is
correct: one eye standing still can't see depth in real life either. Two things make the 3D
obvious:

- **Movement.** The view sways gently until you drag it or switch to window mode.
- **Straight lines.** We put the person inside a box with a grid on its walls. Your brain is
  excellent at reading lines that run into the distance. In window mode the opening of the box is
  exactly the size of the screen, so the edges of the screen become a window frame.

**My room** shows the real background instead (the two-layer method above). It works best with
the wall far behind you. With a sofa right at your back there is little depth to show.

### 5. The window: off-axis projection

Hold up an empty picture frame and look through it. Move your head left, and you see more of
what is on the right. The frame stays still, but the *slanted pyramid* from your eye to its four
corners changes shape.

A normal 3D camera always uses a straight, symmetric pyramid. We compute the slanted one from
your real head position, sixty times per second. This is called *off-axis projection*. It is
about ten lines in `windowCamera.ts`, and it is the heart of the illusion.

### 6. Finding your head with one camera

The face AI finds 478 points on your face. The outer corners of adult eyes are about 9 cm apart.
Things look smaller when they are further away, so measuring how far apart those corners *look*
tells us how far away you *are*. With the distance known, left/right and up/down follow from
where your face is in the picture.

The result jitters a little. The One Euro filter calms it: strong smoothing when you hold still,
almost none when you move fast, so it feels steady and quick at the same time.

### 7. Staying fast

- **A second thread.** The heavy AI runs in a *Web Worker*, so the picture keeps moving smoothly
  while the AI thinks.
- **The graphics chip.** WebGPU lets the AI run there. Without WebGPU we fall back to WASM (the
  normal processor), which works but is several times slower.
- **Skip, don't queue.** If the AI is busy, we drop video frames. A queue would make the picture
  lag further and further behind.
- **Frame and depth travel together.** We show each video frame only with its own depth map.
  Otherwise, when you move, the picture would slide off its own shape.

### 8. WebRTC signaling (comes in Phase 2)

Two devices can send video straight to each other (that is WebRTC), but first they must find
each other. A small server passes a few notes between them ("here is my address"), like a friend
who swaps two phone numbers. After that, the call no longer needs the friend.

## Every file

| File | Job |
| --- | --- |
| `index.html` | The Mirror page |
| `phone-test.html` | The phone test page |
| `vite.config.ts` | The local web server: HTTPS for the phone, plain HTTP for the Mac, privacy rule |
| `scripts/setup-assets.mjs` | Downloads the AI models and checks that they arrived undamaged |
| `src/camera.ts` | Turns on the camera, with readable error messages |
| `src/styles.css` | How everything looks |
| **`src/ai/`** | **The AI on the second thread** |
| `vision.worker.ts` | Runs the depth AI and the person AI on each frame |
| `visionClient.ts` | The page's side: sends frames, receives results |
| `depthMath.ts` | Removes pulsing and flicker |
| `messages.ts` | The exact shape of the messages between both threads |
| **`src/render/`** | **The 3D drawing** |
| `hologram.ts` | Builds the person, the box and the room, and draws them |
| `shaders.ts` | The programs that run on the graphics chip |
| `roomMemory.ts` | Remembers the wall behind the person |
| `windowCamera.ts` | Off-axis projection |
| **`src/tracking/`** | **Where is the viewer?** |
| `headTracker.ts` | Head position in centimeters, from the face AI |
| `oneEuroFilter.ts` | Removes jitter without lag |
| `tilt.ts` | Phone tilt sensor, including the iPhone permission |
| **`src/mirror/`** | **The Mirror page** |
| `main.ts` | Connects all the parts |
| `viewControls.ts` | Turns dragging or head movement into a viewpoint |
| `settings.ts` | The tuning sliders |
| **Other** | |
| `src/phone-test/main.ts` | Checks that a phone can do what we need |
| `src/ui/debugPanel.ts` | The live numbers |

## Questions judges might ask

**Is this real 3D?** It is a real 3D shape, but only of the side the camera sees. There is no
back of your head, which is why turning is limited.

**Why does the AI run on the laptop and not on a server?** Privacy, cost and speed. Your video
stays on your device, it costs nothing, and there is no internet delay.

**What limits it?** Thin things like hair strands and glasses are hard for the person AI. Very
dark rooms are hard for everything.

**Why the Small model?** It is fast enough for live video, and its license allows any use. The
bigger versions are non-commercial.
