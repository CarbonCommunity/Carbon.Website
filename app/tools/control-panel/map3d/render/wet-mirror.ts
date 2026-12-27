import * as THREE from 'three'
import { VOLUME_PARS, VOLUME_UNIFORMS } from './environment-volumes'
import { COVER_GLSL, type RainCover } from './rain-cover'
import { WET_PARS, WET_UNIFORMS } from './weather'

/** Water mirrors what stands around it up to here (m): beyond, only the sky. */
const FADES = [28, 42]
const STEPS = 28

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

const FRAGMENT = /* glsl */ `
uniform highp sampler2D tDepth;
uniform sampler2D tFinished;
uniform mat3 toView;
uniform vec4 unproject; // x, y: view size at distance 1, z, w: depth to distance
varying vec2 vUv;
${COVER_GLSL}
${VOLUME_PARS}
${WET_PARS}
float distanceAt(vec2 uv) {
  return min(abs(unproject.w) / max(abs(textureLod(tDepth, uv, 0.0).r + unproject.z), 1e-7), 30000.0);
}
vec3 viewAt(vec2 uv) {
  float d = distanceAt(uv);
  return vec3((uv * 2.0 - 1.0) * unproject.xy * d, -d);
}
vec2 screenOf(vec3 p) {
  return p.xy / (-p.z * unproject.xy) * 0.5 + 0.5;
}
float noise(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
// What is mirrored, already as strong as it is seen, and what is left of what's behind.
void main() {
  gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  vec3 here = viewAt(vUv);
  float far = length(here);
  if (far > ${FADES[1].toFixed(1)}) return;
  mat3 toWorld = transpose(toView);
  vec3 at = cameraPosition + toWorld * here;
  // Of the pixels on both sides the closer one, as the other may be on something else.
  vec2 texel = 1.0 / vec2(textureSize(tDepth, 0));
  vec3 a = viewAt(vUv + vec2(texel.x, 0.0)) - here;
  vec3 b = here - viewAt(vUv - vec2(texel.x, 0.0));
  vec3 across = dot(a, a) < dot(b, b) ? a : b;
  a = viewAt(vUv + vec2(0.0, texel.y)) - here;
  b = here - viewAt(vUv - vec2(0.0, texel.y));
  vec3 along = dot(a, a) < dot(b, b) ? a : b;
  float level = smoothstep(0.955, 0.99, normalize(toWorld * cross(across, along)).y);
  if (level <= 0.0) return;
  // Rivers and the sea mirror by themselves.
  if (at.y < waterHeight(at.xz) + 0.1) return;
  float puddle = wetPuddles(at.xz);
  float wet = weatherWet.x * level * mix(0.45, 1.0, puddle) * (1.0 - smoothstep(${FADES[0].toFixed(1)}, ${FADES[1].toFixed(1)}, far));
  if (wet > 0.01) wet *= envVolumeLight(vec3(at.xy, -at.z)).x;
  if (wet <= 0.01) return;

  vec3 up = vec3(0.0, 1.0, 0.0);
  if (weatherWet.y > 0.0) up.xz += (wetRings(at.xz * 3.1) + wetRings(at.zx * 4.3 + 7.7)) * 0.12 * (1.0 - smoothstep(12.0, 30.0, far));
  up = toView * normalize(up);
  vec3 look = here / far;
  vec3 way = reflect(look, up);
  float mirror = wet * mix(0.16, 0.95, pow(1.0 - clamp(-dot(look, up), 0.0, 1.0), 3.0));

  float last = 0.0;
  float next = 0.16 * pow(1.23, noise(gl_FragCoord.xy));
  bool isHit = false;
  for (int i = 0; i < ${STEPS}; i++) {
    vec3 p = here + way * next;
    if (p.z > -0.1) break;
    vec2 uv = screenOf(p);
    if (uv != clamp(uv, 0.0, 1.0)) break;
    float behind = -p.z - distanceAt(uv);
    if (behind > 0.0 && behind < (next - last) * 1.5 + 0.4) {
      isHit = true;
      break;
    }
    last = next;
    next *= 1.23;
  }
  if (!isHit) return;
  for (int i = 0; i < 5; i++) {
    float middle = (last + next) * 0.5;
    vec3 p = here + way * middle;
    if (-p.z > distanceAt(screenOf(p))) next = middle;
    else last = middle;
  }
  vec2 uv = screenOf(here + way * next);
  // Between leaves there is only the sky, which wet things mirror already.
  float found = distanceAt(uv);
  if (found > far + next * 1.5 + 2.0) return;
  // Nothing past the picture's sides can be mirrored.
  vec2 side = smoothstep(vec2(0.0), vec2(0.08), min(uv, 1.0 - uv));
  mirror *= side.x * side.y;
  gl_FragColor = vec4(min(textureLod(tFinished, uv, 0.0).rgb, vec3(1.6)) * mirror, 1.0 - mirror);
}`

/** What stands around puddles and wet floors, mirrored in them. A pass over the finished picture (see PostProcessing), so it can only mirror what is in that. */
export function createWetMirror(cover: RainCover, picture: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { toView: { value: new THREE.Matrix3() }, ...picture, ...cover.uniforms, ...VOLUME_UNIFORMS, ...WET_UNIFORMS },
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  })
}
