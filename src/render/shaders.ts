// Small programs that run on the graphics chip (written in GLSL, not TypeScript).
//
// A VERTEX shader runs once per mesh point and decides where that point goes.
// A FRAGMENT shader runs once per pixel and decides its color.
//
// uVision holds the AI's answers: .r = depth (0 far, 1 near), .g = person (0 room, 1 person).

/** Shared by both layers: places a point of the video at the right spot in 3D. */
const placeInSpace = /* glsl */ `
  uniform vec2 uSize;        // size of the video picture, in cm
  uniform float uFocus;      // depth value that sits exactly on the glass (the person)
  uniform float uStrength;   // cm between depth 0 and depth 1
  uniform float uEyeDistance;
  uniform float uPush;       // cm to move everything back, behind the glass
  uniform float uMirror;     // -1 = mirrored like a bathroom mirror, 1 = normal

  vec3 placeInSpace(vec2 uv, float depth) {
    vec2 flat2d = vec2((uv.x - 0.5) * uMirror, 0.5 - uv.y) * uSize;
    float z = (depth - uFocus) * uStrength + uPush;
    z = min(z, uEyeDistance * 0.5); // never let anything reach the viewer's eye

    // Slide the point along the line from the viewer's eye, instead of straight back.
    // Seen from the center, the picture then looks EXACTLY like the original video, however
    // strong the depth is. The 3D only shows up when you move, just like in real life.
    return vec3(flat2d * (1.0 - z / uEyeDistance), z);
  }
`;

/** Shared: paints color, or grayscale depth to the left of a line that sweeps across. */
const paint = /* glsl */ `
  uniform float uDepthView;  // 0 = color, 1 = depth, in between = sweeping
  uniform float uScreenWidth;

  vec3 paint(vec3 color, float depth) {
    float x = gl_FragCoord.x / uScreenWidth;
    float line = uDepthView * 1.1 - 0.05;
    float showDepth = 1.0 - smoothstep(line - 0.04, line + 0.04, x);
    // A thin warm glow on the sweeping line. It fades out when the sweep is finished.
    float moving = smoothstep(0.0, 0.1, uDepthView) * (1.0 - smoothstep(0.9, 1.0, uDepthView));
    float glow = exp(-abs(x - line) * 60.0) * moving;
    return mix(color, vec3(depth), showDepth) + vec3(1.0, 0.72, 0.4) * glow;
  }
`;

// ---------------------------------------------------------------- person layer

export const personVertex = /* glsl */ `
  uniform sampler2D uVision;
  centroid varying vec2 vUv; // see personFragment
  varying float vDepth;
  varying float vJump;
  varying vec3 vPlace;
  ${placeInSpace}

  void main() {
    vUv = uv;
    vec2 pixel = 1.0 / vec2(textureSize(uVision, 0));
    vec2 here = textureLod(uVision, uv, 0.0).rg;

    // Look at the 8 neighbors, near and a bit further out.
    float nearest = here.g > 0.5 ? here.r : 0.0;
    float farthest = here.g > 0.5 ? here.r : 1.0;
    float inside = here.g;
    vec2 body = vec2(0.0); // running total of (depth x weight, weight)
    for (int ring = 1; ring <= 2; ring++) {
      for (int i = 0; i < 8; i++) {
        float angle = float(i) * 0.7853982; // 45 degrees
        vec2 spot = uv + vec2(cos(angle), sin(angle)) * pixel * float(ring) * 2.5;
        vec2 v = textureLod(uVision, spot, 0.0).rg;
        inside = min(inside, v.g);
        if (v.g > 0.5) {
          nearest = max(nearest, v.r);
          // Nearer neighbors get far more weight, so the sloping ones barely count.
          float weight = exp(v.r * 18.0);
          body += vec2(v.r * weight, weight);
          if (ring == 1) farthest = min(farthest, v.r);
        }
      }
    }
    float bodyDepth = body.y > 0.0 ? body.x / body.y : here.r;

    // The AI's depth is blurry at outlines: it slopes from the person down to the wall.
    // Drawn as-is, that slope is the ugly "rubber" stretch around the head. So near the
    // outline we ignore the slope and use the depth of the solid person right next to it.
    float wellInside = smoothstep(0.5, 0.95, inside);
    float depth = mix(bodyDepth, here.r, wellInside);

    vDepth = depth;
    // How sharply depth jumps here, e.g. where a hand passes in front of the chest.
    // Only counted well inside the person: the outline is already handled above, and
    // cutting it a second time would leave it ragged.
    vJump = max(nearest - farthest, 0.0) * wellInside;
    vPlace = placeInSpace(uv, depth);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(vPlace, 1.0);
  }
`;

export const personFragment = /* glsl */ `
  uniform sampler2D uColor;
  uniform sampler2D uVision;
  uniform float uMaxJump;
  uniform vec2 uBoxHalf;     // half the size of the box opening, in cm
  varying vec3 vPlace;
  // Seen edge-on, some triangles are thinner than a pixel. "centroid" makes the chip read
  // the picture strictly inside the triangle, otherwise stray dots appear on the wall.
  centroid varying vec2 vUv;
  varying float vDepth;
  varying float vJump;
  ${paint}

  void main() {
    // The person stands inside the box, so nothing may stick out through its walls.
    if (abs(vPlace.x) > uBoxHalf.x || abs(vPlace.y) > uBoxHalf.y) discard;
    // Cut the mesh where depth jumps too sharply, instead of stretching it over the gap.
    if (vJump > uMaxJump) discard;
    // Soft scissors: fade out over the outline so hair doesn't look cut with a knife.
    float mask = texture2D(uVision, vUv).g;
    float person = smoothstep(0.5, 0.75, mask);
    if (person < 0.02) discard;

    // Pixels on the outline are a blend of person and old wall, which shows up as a pale
    // halo on a dark background. So there we borrow the color from slightly further inside.
    // "Inside" is the direction in which the mask gets stronger.
    vec2 pixel = 1.0 / vec2(textureSize(uVision, 0));
    vec2 inward = vec2(
      texture2D(uVision, vUv + vec2(pixel.x * 2.0, 0.0)).g - texture2D(uVision, vUv - vec2(pixel.x * 2.0, 0.0)).g,
      texture2D(uVision, vUv + vec2(0.0, pixel.y * 2.0)).g - texture2D(uVision, vUv - vec2(0.0, pixel.y * 2.0)).g
    );
    inward /= max(length(inward), 0.001);
    // It is only a real outline if there is background on the other side. Otherwise the AI
    // is just a bit unsure somewhere inside the face, and we must leave the color alone.
    float beyond = texture2D(uVision, vUv - inward * pixel * 5.0).g;
    float onOutline = (1.0 - smoothstep(0.75, 0.98, mask)) * (1.0 - smoothstep(0.2, 0.45, beyond));
    vec3 color = texture2D(uColor, vUv + inward * pixel * 3.0 * onOutline).rgb;
    gl_FragColor = vec4(paint(color, vDepth), person);
  }
`;

// ------------------------------------------------------------------- box layer
//
// An open box behind the screen. Our brain is very good at reading straight lines that run
// into the distance, so the box shows at a glance what is near and what is far. Your real
// room can't do that job when there is a sofa or a wall right behind you.

export const boxVertex = /* glsl */ `
  varying vec3 vSpot;   // position inside the box: x and y from -0.5 to 0.5, z the same
  varying vec3 vWall;   // which wall this is
  void main() {
    vSpot = position;
    vWall = abs(normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const boxFragment = /* glsl */ `
  uniform vec3 uBoxSize; // cm
  varying vec3 vSpot;
  varying vec3 vWall;
  ${paint}

  void main() {
    vec3 cm = vSpot * uBoxSize;
    // Each wall is flat, so two of the three directions are enough to draw lines on it.
    vec2 onWall = vWall.x > 0.5 ? cm.zy : vWall.y > 0.5 ? cm.xz : cm.xy;
    vec2 wallSize = vWall.x > 0.5 ? uBoxSize.zy : vWall.y > 0.5 ? uBoxSize.xz : uBoxSize.xy;

    // A line every few cm, spaced so that lines meet exactly in the corners.
    vec2 cells = max(round(wallSize / 4.0), 1.0);
    vec2 grid = (onWall / wallSize + 0.5) * cells;
    vec2 toLine = abs(fract(grid - 0.5) - 0.5);
    vec2 width = fwidth(grid);
    vec2 lines = 1.0 - smoothstep(width * 0.6, width * 1.6, toLine);
    float line = max(lines.x, lines.y);

    float nearness = vSpot.z + 0.5; // 0 = back wall, 1 = at the glass
    vec3 lamp = vec3(1.0, 0.72, 0.4);
    // A soft lamp on the back wall, so the person stands out against it.
    float glow = exp(-dot(vSpot.xy, vSpot.xy) * 5.0) * (1.0 - nearness);
    vec3 color = mix(vec3(0.05, 0.065, 0.1), vec3(0.03, 0.038, 0.06), nearness);
    color += lamp * (glow * 0.2 + line * mix(0.2, 0.42, nearness));
    // A bright rim around the opening marks where the glass is.
    color += lamp * smoothstep(0.985, 0.995, nearness);

    gl_FragColor = vec4(paint(color, 0.08 + 0.4 * nearness + line * 0.06), 1.0);
  }
`;

// ------------------------------------------------------------------ room layer

/**
 * Shared by the room shaders: reads the remembered room and fills in never-seen spots.
 *
 * .a says how well we know a spot (0 = never seen). Mipmaps are smaller and smaller copies
 * of a picture, where each pixel is an average of its surroundings. Where we know nothing,
 * we look in smaller and smaller copies until some surrounding color turns up. The first
 * copy that knows anything counts most, because it holds the closest surroundings.
 */
const recallRoom = /* glsl */ `
  vec3 recallRoom(sampler2D memory, vec2 uv) {
    vec4 sum = vec4(0.0);
    for (int level = 0; level < 9; level++) {
      vec4 found = textureLod(memory, uv, float(level));
      float trust = min(found.a * 4.0, 1.0);
      sum += (1.0 - sum.a) * trust * vec4(found.rgb / max(found.a, 0.001), 1.0);
      if (sum.a > 0.98) break;
    }
    return sum.rgb / max(sum.a, 0.001);
  }
`;

/** Draws into the room memory. Runs once for each new video frame. */
export const rememberVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0); // a rectangle that covers everything
  }
`;

export const rememberFragment = /* glsl */ `
  precision highp float;
  uniform sampler2D uColor;
  uniform sampler2D uVision;
  uniform float uRate;
  varying vec2 vUv;
  layout(location = 0) out vec4 roomColor;
  layout(location = 1) out vec4 roomDepth;

  void main() {
    // Stay well away from the person, so their edges never get painted onto the wall.
    vec2 pixel = 1.0 / vec2(textureSize(uVision, 0));
    float person = texture(uVision, vUv).g;
    for (int i = 0; i < 8; i++) {
      float angle = float(i) * 0.7853982;
      person = max(person, texture(uVision, vUv + vec2(cos(angle), sin(angle)) * pixel * 5.0).g);
    }
    float amount = (1.0 - smoothstep(0.03, 0.15, person)) * uRate;
    // Blending is set up so this mixes with what we already remember.
    roomColor = vec4(texture(uColor, vUv).rgb * amount, amount);
    roomDepth = vec4(vec3(texture(uVision, vUv).r) * amount, amount);
  }
`;

export const roomVertex = /* glsl */ `
  uniform sampler2D uRoomDepth;
  varying vec2 vUv;
  varying float vDepth;
  ${placeInSpace}
  ${recallRoom}

  void main() {
    vUv = uv;
    vDepth = recallRoom(uRoomDepth, uv).r;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(placeInSpace(uv, vDepth), 1.0);
  }
`;

export const roomFragment = /* glsl */ `
  uniform sampler2D uRoomColor;
  uniform sampler2D uColor;
  uniform sampler2D uVision;
  varying vec2 vUv;
  varying float vDepth;
  ${paint}
  ${recallRoom}

  void main() {
    // Visible wall: use the live video, it is sharpest. Behind the person: use our memory.
    vec2 pixel = 1.0 / vec2(textureSize(uVision, 0));
    float person = texture2D(uVision, vUv).g;
    for (int i = 0; i < 8; i++) {
      float angle = float(i) * 0.7853982;
      person = max(person, texture2D(uVision, vUv + vec2(cos(angle), sin(angle)) * pixel * 4.0).g);
    }
    vec3 live = texture2D(uColor, vUv).rgb;
    vec3 color = mix(live, recallRoom(uRoomColor, vUv), smoothstep(0.02, 0.2, person));

    // The room mesh is bigger than the video, so leaning never shows an empty border.
    // Out there we show a very blurry copy (a small mipmap) that fades into the dark.
    float outside = length(max(max(-vUv, vUv - 1.0), 0.0));
    vec4 blurry = textureLod(uRoomColor, vUv, 5.5);
    color = mix(color, blurry.rgb / max(blurry.a, 0.001), smoothstep(0.0, 0.04, outside));
    float fade = 1.0 - smoothstep(0.0, 0.3, outside);
    vec3 night = vec3(0.035, 0.045, 0.07);
    gl_FragColor = vec4(mix(night, paint(color, vDepth), fade), 1.0);
  }
`;
