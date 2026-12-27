import * as THREE from 'three'
import { MovingShadows } from './moving-shadows'

/**
 * Shadows in two sizes side by side in one texture: on the left the surroundings of the viewer, on the right
 * SHADOW_RATIO times as much around the same middle. As both look the same way, a place in one is a matter of
 * scale away from the place in the other, so materials need neither a second texture nor another matrix.
 */
export const SHADOW_RATIO = 4

/**
 * Pictures and videos have more of them, from what is right in front of the camera to the whole map, in rows of
 * FILM_COLUMNS from the finest to the widest. Each reaches FILM_RATIO times as far as the one before.
 */
const FILM_TILES = 6
export const FILM_COLUMNS = 3
export const FILM_ROWS = FILM_TILES / FILM_COLUMNS
const FILM_RATIO = 3.2
/** How many times as far as the finest the widest reaches. */
export const FILM_SPAN = FILM_RATIO ** (FILM_TILES - 1)

/** Takes a place in the wide one to where it is in the texture, and its bias. Below BLEND it's all fine shadows. */
const TILES = /* glsl */ `
const float SHADOW_RATIO = ${SHADOW_RATIO.toFixed(1)};
/** How far from the middle a place is, 1 at the edge of the fine shadows. */
float shadowFar(vec2 at) {
  vec2 d = abs(at - 0.5) * 2.0 * SHADOW_RATIO;
  return max(d.x, d.y);
}
vec2 fineShadow(vec2 at) {
  return vec2(((at.x - 0.5) * SHADOW_RATIO + 0.5) * 0.5, (at.y - 0.5) * SHADOW_RATIO + 0.5);
}
vec2 wideShadow(vec2 at) {
  return vec2(at.x * 0.5 + 0.5, at.y);
}
const float FILM_LAST = ${(FILM_TILES - 1).toFixed(1)};
const float FILM_RATIO = ${FILM_RATIO.toFixed(1)};
/** The texture's shape tells what is in it. */
bool isFilmShadow(ivec2 size) {
  return size.x * ${FILM_ROWS} == size.y * ${FILM_COLUMNS} && size.x > ${FILM_COLUMNS};
}
/** The finest of them that has a place: 0 is the widest. */
float filmStep(vec2 at) {
  vec2 d = abs(at - 0.5) * 2.0;
  return clamp(floor(log(0.97 / max(max(d.x, d.y), 1e-6)) / log(FILM_RATIO)), 0.0, FILM_LAST);
}
vec2 filmShadow(vec2 at, float step) {
  float tile = FILM_LAST - step;
  vec2 cell = vec2(mod(tile, ${FILM_COLUMNS.toFixed(1)}), floor(tile / ${FILM_COLUMNS.toFixed(1)} + 0.01));
  return (clamp((at - 0.5) * pow(FILM_RATIO, step) + 0.5, 0.001, 0.999) + cell) / vec2(${FILM_COLUMNS.toFixed(1)}, ${FILM_ROWS.toFixed(1)});
}
`

/** For shaders that read the shadows by themselves: `sunlight(map, place)`. */
export const SHADOW_TILES_GLSL = /* glsl */ `${TILES}
float sunlight(sampler2DShadow map, vec3 at) {
  if (at.z < 0.0 || at.z > 1.0) return 1.0;
  if (isFilmShadow(textureSize(map, 0))) return texture(map, vec3(filmShadow(at.xy, filmStep(at.xy)), at.z));
  return texture(map, vec3(shadowFar(at.xy) < 0.98 ? fineShadow(at.xy) : wideShadow(at.xy), at.z));
}
`

const SIGNATURE = 'float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {'

/** Other pictures on the site have shadows of one size, and three.js has one source for all shaders: the texture's shape tells them apart. */
function patchShaders() {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment
  if (chunk.includes('SHADOW_RATIO')) return
  const at = chunk.indexOf(SIGNATURE)
  if (at < 0) throw new Error('three.js reads shadows in another way now')
  const tiled = /* glsl */ `${TILES}
    float shadowTile( sampler2DShadow shadowMap, vec2 center, vec2 texel, float edge, float z, float phi ) {
      float sum = 0.0;
      for ( int i = 0; i < 5; i ++ ) {
        vec2 at = center + vogelDiskSample( i, 5, phi ) * texel;
        // Not into the one next to it.
        at.x = edge > 0.0 ? max( at.x, 0.5 + texel.x ) : min( at.x, 0.5 - texel.x );
        sum += texture( shadowMap, vec3( at, z ) );
      }
      return sum * 0.2;
    }
    float tiledShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
      vec3 at = shadowCoord.xyz / shadowCoord.w;
      if ( at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0 || at.z < 0.0 || at.z > 1.0 ) return 1.0;
      vec2 texel = shadowRadius / vec2( shadowMapSize.x * 2.0, shadowMapSize.y );
      float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
      float wide = smoothstep( 0.86, 0.97, shadowFar( at.xy ) );
      float shadow = 0.0;
      if ( wide < 1.0 ) shadow += ( 1.0 - wide ) * shadowTile( shadowMap, fineShadow( at.xy ), texel, 0.0, at.z + shadowBias, phi );
      // A pixel of the wide one is larger, and so is how much of a slope is in it.
      if ( wide > 0.0 ) shadow += wide * shadowTile( shadowMap, wideShadow( at.xy ), texel, 1.0, at.z + shadowBias * SHADOW_RATIO, phi );
      return mix( 1.0, shadow, shadowIntensity );
    }
    `
  const film = /* glsl */ `
    float filmTile( sampler2DShadow shadowMap, vec3 at, float step, vec2 texel, float shadowBias, float phi ) {
      vec2 center = filmShadow( at.xy, step );
      float z = at.z + shadowBias * pow( FILM_RATIO, FILM_LAST - step );
      float sum = 0.0;
      for ( int i = 0; i < 8; i ++ ) sum += texture( shadowMap, vec3( center + vogelDiskSample( i, 8, phi ) * texel, z ) );
      return sum * 0.125;
    }
    float filmedShadow( sampler2DShadow shadowMap, vec2 texel, float shadowIntensity, float shadowBias, vec4 shadowCoord ) {
      vec3 at = shadowCoord.xyz / shadowCoord.w;
      if ( at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0 || at.z < 0.0 || at.z > 1.0 ) return 1.0;
      float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
      float step = filmStep( at.xy );
      float shadow = filmTile( shadowMap, at, step, texel, shadowBias, phi );
      vec2 d = abs( at.xy - 0.5 ) * 2.0 * pow( FILM_RATIO, step );
      float next = step > 0.0 ? smoothstep( 0.8, 0.97, max( d.x, d.y ) ) : 0.0;
      if ( next > 0.0 ) shadow = mix( shadow, filmTile( shadowMap, at, step - 1.0, texel, shadowBias, phi ), next );
      return mix( 1.0, shadow, shadowIntensity );
    }
    `
  THREE.ShaderChunk.shadowmap_pars_fragment = `${chunk.slice(0, at)}${tiled}${film}${SIGNATURE}
      if ( shadowIntensity <= 0.0 ) return 1.0;
      ivec2 size = textureSize( shadowMap, 0 );
      if ( size.x == size.y * 2 ) return tiledShadow( shadowMap, shadowMapSize, shadowIntensity, shadowBias, shadowRadius, shadowCoord );
      if ( isFilmShadow( size ) ) return filmedShadow( shadowMap, 1.0 / vec2( size ), shadowIntensity, shadowBias, shadowCoord );
${chunk.slice(at + SIGNATURE.length)}`
}

export interface ShadowTiles {
  /** What puts the shadows of moving things on top. */
  moving: MovingShadows
  /** From here on all the sizes for pictures and videos are drawn, each this many pixels wide, or the usual two (null). */
  setFilm: (size: number | null) => void
  /** Before one of those for pictures and videos is drawn, with how far it reaches and how far the next finer one does (m). */
  onTile: ((radius: number, inner: number) => void) | null
  /** Once, after the shadows of the next picture: `draw` draws those of another light, without what moves. */
  next: ((draw: (light: THREE.DirectionalLight) => void) => void) | null
}

/** Has the renderer draw all sizes whenever the light's shadows are drawn. The camera is set up for the widest one. */
export function useShadowTiles(renderer: THREE.WebGLRenderer, light: THREE.DirectionalLight): ShadowTiles {
  patchShaders()
  const { shadow } = light
  const inner = shadow as unknown as { _frameExtents: THREE.Vector2; _viewports: THREE.Vector4[] }
  const [viewport] = inner._viewports
  const map = renderer.shadowMap as THREE.WebGLShadowMap & { render: (lights: THREE.Light[], scene: THREE.Scene, camera: THREE.Camera) => void }
  const render = map.render.bind(map)
  const { camera } = shadow
  const usualSize = shadow.mapSize.x
  const { reversedDepthBuffer } = renderer.capabilities
  // The renderer only says so while it draws them the first time, which is after the camera is set up here.
  const reversed = (x: THREE.OrthographicCamera) => Object.assign(x, { _reversedDepth: reversedDepthBuffer })
  reversed(camera)
  let isFilm = false
  /** From the finest to the widest. */
  let cameras: THREE.OrthographicCamera[] = []
  const moving = new MovingShadows(renderer)

  const arrange = (size: number | null) => {
    isFilm = size !== null
    inner._frameExtents.set(isFilm ? FILM_COLUMNS : 2, isFilm ? FILM_ROWS : 1)
    shadow.mapSize.setScalar(size ?? usualSize)
    // Each its own: three.js only tells a shader about a camera's size when it's another camera than before.
    cameras = [...Array.from({ length: isFilm ? FILM_TILES - 1 : 1 }, () => reversed(camera.clone())), camera]
  }
  arrange(null)

  const place = (tile: number) => {
    const columns = isFilm ? FILM_COLUMNS : 2
    viewport.set(tile % columns, Math.floor(tile / columns), 1, 1)
    shadow.camera = cameras[tile]
    shadow.needsUpdate = true
  }

  const drawMoving = (lights: THREE.Light[], view: THREE.Camera) => {
    const { clear } = renderer
    const { updateMatrices } = shadow
    renderer.clear = () => {}
    // The cameras are still where the world's shadows were drawn from.
    shadow.updateMatrices = () => {}
    try {
      moving.draw(shadow, cameras, inner._frameExtents, (object, tile) => {
        place(tile)
        render(lights, object as THREE.Scene, view)
      })
    } finally {
      renderer.clear = clear
      shadow.updateMatrices = updateMatrices
      shadow.camera = camera
      shadow.needsUpdate = false
    }
  }

  /** The renderer's own has colors nobody reads, which are half of the memory. */
  const makeMap = () => {
    const [width, height] = [shadow.mapSize.x * FILM_COLUMNS, shadow.mapSize.y * FILM_ROWS]
    const depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedIntType)
    depthTexture.compareFunction = reversedDepthBuffer ? THREE.GreaterEqualCompare : THREE.LessEqualCompare
    depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter
    return new THREE.WebGLRenderTarget(width, height, { format: THREE.RedFormat, depthTexture })
  }

  const tiles: ShadowTiles = {
    moving,
    onTile: null,
    next: null,
    setFilm(size) {
      if (size === (isFilm ? shadow.mapSize.x : null)) return
      moving.reset()
      shadow.map?.depthTexture?.dispose()
      shadow.map?.dispose()
      shadow.map = null
      arrange(size)
    },
  }

  const drawShadows: typeof map.render = (lights, scene, view) => {
    if (!map.enabled || !lights.includes(light)) return render(lights, scene, view)
    if (!shadow.needsUpdate) {
      render(lights, scene, view)
      return drawMoving(lights, view)
    }
    moving.hide()
    if (isFilm) shadow.map ??= makeMap()
    const { clear } = renderer
    try {
      // The widest one last, as its matrix is the one materials get.
      cameras.forEach((own, tile) => {
        if (own !== camera) {
          own.near = camera.near
          own.far = camera.far
          own.right = own.top = camera.right / (isFilm ? FILM_RATIO : SHADOW_RATIO) ** (cameras.length - 1 - tile)
          own.left = own.bottom = -own.right
          own.updateProjectionMatrix()
        }
        place(tile)
        if (isFilm) {
          tiles.onTile?.(own.right, tile ? cameras[tile - 1].right : 0)
          // three.js sends what changed to the graphics card once a frame, and each of them has other things in it.
          renderer.info.render.frame++
        }
        render(lights, scene, view)
        // It would wipe what was just drawn.
        renderer.clear = () => {}
      })
    } finally {
      renderer.clear = clear
      shadow.camera = camera
      moving.show()
    }
    drawMoving(lights, view)
  }

  map.render = (lights, scene, view) => {
    drawShadows(lights, scene, view)
    const { next } = tiles
    if (!next) return
    tiles.next = null
    // Things may have been sent to the graphics card for the shadows already, and three.js does that once a frame.
    renderer.info.render.frame++
    moving.hide()
    try {
      next((other) => render([other], scene, view))
    } finally {
      moving.reveal()
    }
  }
  return tiles
}
