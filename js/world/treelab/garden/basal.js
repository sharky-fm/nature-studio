// Minimal basal crease GLSL stub required by surface/bark.js (from Tree Lab, MIT License).
export const basalGLSL = /* glsl */ `
  uniform sampler2D basalMap;
  uniform vec2 basalParams;
  float basalBark(vec3 point) {
    vec2 ground = texture2D(basalMap, .5 + point.xz * basalParams.x).rg;
    float height = point.y - (ground.g * 255. - 128.) / 48.;
    return basalParams.y * (1. - smoothstep(.035, .365, height)) * (.31 + .69 * sqrt(ground.r));
  }
`;
