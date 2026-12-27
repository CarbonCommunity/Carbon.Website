/**
 * Instances fade in and out by distance, as a pattern of dots that gets denser: one detail level into the next, and
 * things into nothing where the game stops drawing them. An instance carries its own distances in the last row of its
 * matrix, which is otherwise always 0 0 0 1. All zeros mean that it doesn't fade.
 */

/** A fade is this part of the distance it begins at long, and at least so many metres. */
const PART = 0.1
const LEAST = 2

/** How long the fade is that begins at this distance (m). */
export const fadeLength = (distance: number) => Math.max(LEAST, distance * PART)

/** Fits right after three.js's own declarations: from there on the matrix is one without the distances. */
export const FADE_VERTEX_DECLS = /* glsl */ `
varying float vRustFade;
#ifdef USE_INSTANCING
mat4 rustInstanceMatrix() {
  mat4 m = instanceMatrix;
  m[ 0 ][ 3 ] = 0.0;
  m[ 1 ][ 3 ] = 0.0;
  m[ 2 ][ 3 ] = 0.0;
  return m;
}
// Where it starts to come in, starts to go, and is gone.
vec3 rustFadeDistances() { return vec3( instanceMatrix[ 0 ][ 3 ], instanceMatrix[ 1 ][ 3 ], instanceMatrix[ 2 ][ 3 ] ); }
#define instanceMatrix rustInstanceMatrix()
#endif
`

/**
 * Goes last, as it takes what doesn't show out of the picture. What comes in counts up from 0, and what goes from -0 to -1,
 * so that the two levels that take turns never leave a gap between their dots.
 */
export const FADE_VERTEX = /* glsl */ `
vRustFade = 2.0;
#ifdef USE_INSTANCING
{
  vec3 fadeAt = rustFadeDistances();
  if ( fadeAt.z > 0.0 ) {
    float fadeAway = distance( cameraPosition, ( modelMatrix * vec4( instanceMatrix[ 3 ].xyz, 1.0 ) ).xyz );
    if ( fadeAway > fadeAt.y ) vRustFade = -max( 1e-4, ( fadeAway - fadeAt.y ) / max( fadeAt.z - fadeAt.y, 1e-3 ) );
    else if ( fadeAt.x > 0.0 ) vRustFade = min( 2.0, ( fadeAway - fadeAt.x ) / max( ${LEAST.toFixed(1)}, fadeAt.x * ${PART.toFixed(2)} ) );
    bool fadeIsGone = fadeAway > fadeAt.y ? fadeAway >= fadeAt.z : fadeAway <= fadeAt.x && fadeAt.x > 0.0;
    if ( fadeIsGone ) gl_Position = vec4( 2.0, 2.0, 0.0, 1.0 );
  }
}
#endif
`

export const FADE_FRAGMENT_DECLS = /* glsl */ `
varying float vRustFade;
`

export const FADE_FRAGMENT = /* glsl */ `
if ( vRustFade < 1.0 ) {
  float fadeDot = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
  if ( vRustFade < 0.0 ? fadeDot < -vRustFade : fadeDot >= vRustFade ) discard;
}
`
