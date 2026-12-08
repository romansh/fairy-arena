/**
 * ditherFade — GLSL for drawing a surface with only part of its pixels (an ordered 4x4 dither),
 * so an opaque mesh can thin out without the sorting troubles of real transparency. Used for what
 * comes right up to the camera: the fairies (ProceduralModels setFairyMeshFade) and the tree
 * crown balloons (Greenhouse), see NearCameraFade.js.
 *
 * In a fragment shader: `if ( ditherFadeDrops( fade ) ) discard;` with fade 1 drawn whole, 0 not
 * at all. The pattern is fixed to the screen, so a fading surface does not crawl.
 */
export const DITHER_FADE_GLSL = /* glsl */`
float ditherFadeBayer4( vec2 cell ) {
  vec2 a = mod( cell, 2.0 );
  vec2 b = mod( floor( cell * 0.5 ), 2.0 );
  return 4.0 * mod( 2.0 * a.x + 3.0 * a.y, 4.0 ) + mod( 2.0 * b.x + 3.0 * b.y, 4.0 );
}
bool ditherFadeDrops( float fade ) {
  return fade < 0.999 && ( ditherFadeBayer4( mod( floor( gl_FragCoord.xy ), 4.0 ) ) + 0.5 ) / 16.0 >= fade;
}
`;
