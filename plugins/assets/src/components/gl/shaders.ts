// Shaders for the 3D mockups. Each pass draws the whole picture once with one light direction and one part-pixel
// offset; the passes add up to soft shadows and smooth edges.
import { MATERIAL_COUNT } from '../../lib/render/materials';

const HEAD = `#version 300 es
precision highp float;
precision highp int;
`;

/** Devices: position in the world, plus what the surface needs. */
export const DEVICE_VS = `${HEAD}
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUv;
layout(location=3) in float aMat;
uniform mat4 uModel, uView, uProj, uLightMatrix;
uniform float uBias;
/* Mirror pass: above 0 flips the scene below the ground, and spread blurs it with distance from the ground. */
uniform float uMirror;
uniform vec2 uSpread;
out vec3 vPos;
out vec3 vNormal;
out vec2 vUv;
out vec3 vShadow;
flat out int vMat;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vec3 n = normalize(mat3(uModel) * aNormal);
  vPos = world.xyz;
  vNormal = n;
  vUv = aUv;
  vMat = int(aMat + 0.5);
  vec4 l = uLightMatrix * vec4(world.xyz + n * uBias, 1.0);
  vShadow = l.xyz * 0.5 + 0.5;
  vec3 drawn = world.xyz;
  if (uMirror > 0.0) { drawn.xz += uSpread * drawn.y; drawn.y = -drawn.y; }
  gl_Position = uProj * uView * vec4(drawn, 1.0);
}`;

export const DEVICE_FS = `${HEAD}
precision highp sampler2DShadow;
in vec3 vPos;
in vec3 vNormal;
in vec2 vUv;
in vec3 vShadow;
flat in int vMat;
uniform vec4 uColor[${MATERIAL_COUNT}];
uniform vec2 uProps[${MATERIAL_COUNT}];
uniform sampler2D uImage;
uniform vec4 uCrop;
uniform sampler2DShadow uShadowMap;
uniform vec3 uEye, uLight, uLamp, uFront, uCentre;
uniform vec2 uCompass;
uniform float uIsKey, uGlare, uPrintGain, uMirror, uMirrorHeight, uTexel, uTurned, uRadius;
out vec4 outColor;

/* World direction to the camera's compass: x right, y up, z towards the camera. */
vec3 compass(vec3 d) { return vec3(d.x * uCompass.x - d.z * uCompass.y, d.y, d.x * uCompass.y + d.z * uCompass.x); }

/* A flat lamp seen in direction d: its middle, its half sizes, and edges that blur with roughness. */
float lampBox(vec3 d, vec3 axis, vec2 size, float soft) {
  float k = dot(d, axis);
  if (k <= 0.02) return 0.0;
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.001), axis));
  vec3 over = cross(axis, side);
  vec2 p = abs(vec2(dot(d, side), dot(d, over)) / k);
  vec2 e = smoothstep(size + soft, max(vec2(0.0), size - soft), p);
  float area = (size.x * size.y) / ((size.x + soft * 0.6) * (size.y + soft * 0.6));
  return e.x * e.y * area;
}

/* The studio: a pale room with a large lamp, two strips at the sides and a dark patch where the camera stands. */
vec3 studio(vec3 d, float rough) {
  float soft = 0.05 + rough * 1.1;
  float up = d.y * 0.5 + 0.5;
  float room = mix(0.44, 0.66, smoothstep(0.35, 1.0, up));
  float ground = 0.62 * (1.0 - 0.45 * smoothstep(-0.1, -0.9, d.y));
  float c = mix(ground, room, smoothstep(-0.06 - rough * 0.5, 0.06 + rough * 0.5, d.y));
  /* Black cards beside the lamps give metal its dark lines. */
  c *= 1.0 - 0.72 * lampBox(d, normalize(vec3(-0.75, 0.05, 0.66)), vec2(0.2, 1.4), soft * 0.7);
  c *= 1.0 - 0.66 * lampBox(d, normalize(vec3(0.72, 0.05, 0.7)), vec2(0.24, 1.4), soft * 0.7);
  float camera = max(0.0, dot(d, uFront));
  c *= 1.0 - 0.82 * smoothstep(0.80 - rough * 0.5, 0.985, camera);
  c += 2.7 * lampBox(d, uLamp, vec2(0.5, 0.42), soft);
  c += 1.55 * lampBox(d, normalize(vec3(-1.0, 0.22, 0.05)), vec2(0.34, 0.95), soft);
  c += 1.9 * lampBox(d, normalize(vec3(1.0, 0.16, -0.12)), vec2(0.17, 1.0), soft);
  c += 0.55 * lampBox(d, normalize(vec3(0.0, 0.5, -1.0)), vec2(1.3, 0.34), soft * 1.6 + 0.1);
  return vec3(c) * vec3(1.0, 1.0, 1.005);
}

float shadow(vec3 at) {
  if (at.x < 0.0 || at.y < 0.0 || at.x > 1.0 || at.y > 1.0 || at.z > 1.0) return 1.0;
  float s = 0.0;
  s += texture(uShadowMap, vec3(at.xy + vec2(-0.75, -0.25) * uTexel, at.z));
  s += texture(uShadowMap, vec3(at.xy + vec2(0.25, -0.75) * uTexel, at.z));
  s += texture(uShadowMap, vec3(at.xy + vec2(0.75, 0.25) * uTexel, at.z));
  s += texture(uShadowMap, vec3(at.xy + vec2(-0.25, 0.75) * uTexel, at.z));
  return s * 0.25;
}

/* Bright reflections roll off instead of clipping to a hard white. */
vec3 shoulder(vec3 c) { return mix(c, 0.72 + (1.0 - exp(-(c - 0.72) * 2.6)) * 0.28 * 1.0, step(0.72, c)); }

void main() {
  vec4 color = uColor[vMat];
  float rough = uProps[vMat].x;
  int kind = int(uProps[vMat].y + 0.5);
  vec3 n = normalize(vNormal);
  vec3 v = normalize(uEye - vPos);
  if (dot(n, v) < 0.0 && kind != 0) n = -n;
  float nv = max(dot(n, v), 0.0);
  float nl = dot(n, uLight);
  float seen = nl > 0.0 ? shadow(vShadow) : 0.0;

  /* Light that lands on the surface. Odd and even passes carry one half each, so each counts twice. */
  float light = 0.0;
  if (uIsKey > 0.5) light = 2.0 * 0.80 * max(nl, 0.0) * seen;
  else light = 2.0 * 0.40 * min(2.0, max(nl, 0.0) / max(uLight.y, 0.2)) * seen;
  light += 0.16 * (0.5 - 0.5 * n.y) + 0.10 * (0.5 + 0.5 * compass(n).z);

  vec3 base = color.rgb;
  vec3 picture = vec3(0.0);
  if (kind == 1 || kind == 2) {
    /* Two reads a little apart keep small type sharp without shimmer. */
    vec2 at = uTurned > 0.5 ? vec2(vUv.y, 1.0 - vUv.x) : vUv;
    vec2 uv = uCrop.xy + at * uCrop.zw;
    picture = texture(uImage, uv, -0.85).rgb;
    if (kind == 2) base = picture;
  }
  if (kind == 3) {
    float line = vUv.y * 5.5;
    float w = fwidth(line);
    float stripe = 0.5 + 0.5 * cos(line * 6.2832);
    base *= 1.5 * mix(1.0 - 0.34 * stripe * stripe, 0.87, smoothstep(0.35, 0.9, w));
  }

  vec3 r = reflect(-v, n);
  vec3 f0 = mix(vec3(0.04), base, color.a);
  float fr = pow(1.0 - nv, 5.0);
  vec3 fresnel = f0 + (max(vec3(1.0 - rough), f0) - f0) * fr;
  /* What blocks the room's light also blocks its reflection, only less. */
  float open = uIsKey > 0.5 ? 1.0 : mix(0.42, 1.0, seen);
  if (nl <= 0.0 && uIsKey < 0.5) open = 0.82;
  /* The lamps stand close by, so their reflections travel across a flat side instead of filling it evenly. */
  vec3 seenAt = normalize(r + (vPos - uCentre) / (uRadius * 1.9));
  vec3 spec = studio(compass(seenAt), rough) * fresnel * open;

  vec3 c;
  if (kind == 1) {
    c = picture * (1.0 - fr * 0.6) + spec * uGlare;
  } else if (kind == 2) {
    c = base * light * uPrintGain + spec * 0.35;
  } else if (kind == 4) {
    /* Window chrome keeps the colours it was drawn with; light and shadow only touch it. */
    c = base * mix(1.0, light * uPrintGain, 0.3);
  } else {
    c = base * (1.0 - color.a) * light + spec;
    c = shoulder(c);
  }
  float alpha = 1.0;
  if (uMirror > 0.0) alpha = uMirror * exp(-vPos.y / uMirrorHeight);
  outColor = vec4(c * alpha, alpha);
}`;

/** Depth from the light, for the shadows devices throw on each other. */
export const DEPTH_VS = `${HEAD}
layout(location=0) in vec3 aPos;
uniform mat4 uModel, uLightMatrix;
void main() { gl_Position = uLightMatrix * uModel * vec4(aPos, 1.0); }`;
export const DEPTH_FS = `${HEAD}
void main() {}`;

/** Throws every triangle along the light onto the ground and draws it on the ground's own map. */
export const THROW_VS = `${HEAD}
layout(location=0) in vec3 aPos;
uniform mat4 uModel;
uniform vec3 uLight;
uniform vec4 uGround;
uniform float uLayer;
void main() {
  vec3 p = (uModel * vec4(aPos, 1.0)).xyz;
  p -= uLight * (p.y / uLight.y);
  gl_Position = vec4((p.xz - uGround.xy) / uGround.zw, uLayer, 1.0);
}`;
export const THROW_FS = `${HEAD}
uniform vec4 uWeight;
out vec4 outColor;
void main() { outColor = uWeight; }`;

/** The ground: clear except where light is missing. */
export const GROUND_VS = `${HEAD}
uniform mat4 uView, uProj;
uniform vec4 uGround;
out vec2 vAt;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vAt = c;
  gl_Position = uProj * uView * vec4(uGround.x + c.x * uGround.z, 0.0, uGround.y + c.y * uGround.w, 1.0);
}`;
export const GROUND_FS = `${HEAD}
in vec2 vAt;
uniform sampler2D uShade;
uniform float uStrength;
uniform vec2 uPicture;
uniform vec2 uTileAt;
out vec4 outColor;
void main() {
  /* Close to the device the shadow is read sharp, further out from a blurred copy. */
  vec2 st = vAt * 0.5 + 0.5;
  vec2 fine = textureLod(uShade, st, 0.6).rg;
  vec2 wide = (textureLod(uShade, st + vec2(0.004, 0.002), 3.2).rg + textureLod(uShade, st - vec2(0.004, 0.002), 3.2).rg) * 0.5;
  vec2 s = mix(wide, fine, smoothstep(0.25, 0.7, wide.g));
  /* The wide shadow of the lamp, and the tight dark line where things touch the ground. */
  float a = s.r * 0.46 + s.g * 0.40 + s.r * s.g * 0.14;
  /* Shadows end before the picture does, so a clear background never shows a cut edge. */
  vec2 at = (gl_FragCoord.xy + uTileAt) / uPicture;
  vec2 edge = smoothstep(vec2(0.0), vec2(0.16), at) * smoothstep(vec2(0.0), vec2(0.16), 1.0 - at);
  float rim = smoothstep(1.0, 0.6, max(abs(vAt.x), abs(vAt.y)));
  a = clamp(a * uStrength * edge.x * edge.y * rim, 0.0, 0.94);
  outColor = vec4(0.0, 0.0, 0.0, 1.0 - pow(1.0 - a, 0.62));
}`;

export const FULL_VS = `${HEAD}
out vec2 vAt;
void main() {
  vAt = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(vAt * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Adds one pass to the sum. */
export const ADD_FS = `${HEAD}
uniform sampler2D uPass;
out vec4 outColor;
void main() { outColor = texelFetch(uPass, ivec2(gl_FragCoord.xy), 0); }`;

/** The finished picture: the mean of all passes, in screen colours, with a grain too fine to see against banding. */
export const RESOLVE_FS = `${HEAD}
uniform sampler2D uSum;
uniform float uScale;
out vec4 outColor;
vec3 encode(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))) - 0.5; }
void main() {
  vec4 c = texelFetch(uSum, ivec2(gl_FragCoord.xy), 0) * uScale;
  float a = clamp(c.a, 0.0, 1.0);
  if (a < 0.0005) { outColor = vec4(0.0); return; }
  float g = grain(gl_FragCoord.xy) / 255.0;
  vec3 rgb = clamp(encode(c.rgb / a), 0.0, 1.0);
  a = a > 0.999 ? 1.0 : clamp(a + g, 0.0, 1.0);
  outColor = vec4(min(rgb * a, vec3(a)), a);
}`;
