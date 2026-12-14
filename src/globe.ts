// The planet: one fragment shader, rendered at low resolution and scaled up with crisp pixels.
// Every visual layer is driven by a game meter, so progress always shows on the globe.

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uRot;
uniform float uDust;   // 1 = thick haze, 0 = clear
uniform float uAtmos;  // 0 = no air, 1 = full blue sky
uniform float uFlash;  // lightning
uniform float uPulse;  // tap feedback
uniform vec2 uTap;     // tap position in sphere space

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
                 mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
                 mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return v;
}
// 4x4 ordered dither for a soft retro shading look.
float bayer(vec2 p) {
  vec2 q = mod(floor(p), 4.0);
  float i = q.x + q.y * 4.0;
  float m = 0.0;
  if (i < 0.5) m = 0.0; else if (i < 1.5) m = 8.0; else if (i < 2.5) m = 2.0; else if (i < 3.5) m = 10.0;
  else if (i < 4.5) m = 12.0; else if (i < 5.5) m = 4.0; else if (i < 6.5) m = 14.0; else if (i < 7.5) m = 6.0;
  else if (i < 8.5) m = 3.0; else if (i < 9.5) m = 11.0; else if (i < 10.5) m = 1.0; else if (i < 11.5) m = 9.0;
  else if (i < 12.5) m = 15.0; else if (i < 13.5) m = 7.0; else if (i < 14.5) m = 13.0; else m = 5.0;
  return m / 16.0;
}
vec3 band(float l, vec2 px) {
  // Quantise light into 4 steps with dithering between them.
  float s = floor(l * 4.0 + bayer(px) * 0.9) / 4.0;
  return vec3(clamp(s, 0.0, 1.0));
}

void main() {
  vec2 px = gl_FragCoord.xy;
  float R = min(uRes.x, uRes.y) * 0.40;
  vec2 c = uRes * 0.5;
  vec2 p = (px - c) / R;
  float r2 = dot(p, p);

  vec3 skyCol = mix(vec3(0.85, 0.48, 0.24), vec3(0.36, 0.70, 1.0), smoothstep(0.15, 0.85, uAtmos));
  float rimAmt = 0.35 * uDust + 0.85 * uAtmos;

  // Space: stars and a soft glow around the planet.
  vec3 bg = vec3(0.035, 0.035, 0.09);
  vec2 cell = floor(px / 2.0);
  float st = hash(vec3(cell, 3.0));
  if (st > 0.985) {
    float tw = 0.5 + 0.5 * sin(uTime * (1.0 + st * 3.0) + st * 40.0);
    bg += vec3(0.55, 0.6, 0.8) * tw * (st - 0.985) * 60.0;
  }
  if (r2 > 1.0) {
    float d = sqrt(r2) - 1.0;
    float glow = exp(-d * 9.0) * rimAmt;
    vec3 col = bg + skyCol * glow * 0.9;
    col = floor(col * 12.0 + bayer(px) * 0.8) / 12.0;
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  float z = sqrt(1.0 - r2);
  vec3 n = vec3(p, z);
  // Rotate around a slightly tilted axis.
  float tilt = 0.35;
  vec3 q = vec3(n.x, n.y * cos(tilt) - n.z * sin(tilt), n.y * sin(tilt) + n.z * cos(tilt));
  float cr = cos(uRot), sr = sin(uRot);
  q = vec3(q.x * cr + q.z * sr, q.y, -q.x * sr + q.z * cr);

  // Terrain
  float h = fbm(q * 2.2);
  float craters = smoothstep(0.62, 0.7, fbm(q * 5.0 + 3.0));
  vec3 g0 = vec3(0.30, 0.14, 0.11);
  vec3 g1 = vec3(0.52, 0.24, 0.15);
  vec3 g2 = vec3(0.72, 0.38, 0.20);
  vec3 g3 = vec3(0.88, 0.60, 0.34);
  vec3 ground = h < 0.42 ? g0 : h < 0.52 ? g1 : h < 0.62 ? g2 : g3;
  ground = mix(ground, g0 * 0.8, craters * 0.6);
  // Polar ice peeks out once there is some air.
  float pole = smoothstep(0.82, 0.9, abs(q.y) + (h - 0.5) * 0.2);
  ground = mix(ground, vec3(0.86, 0.92, 0.96), pole * smoothstep(0.2, 0.6, uAtmos));

  // Dust haze drifting over the surface.
  float dn = fbm(q * 3.0 + vec3(uTime * 0.03, 0.0, uTime * 0.02));
  float haze = clamp(uDust * (0.55 + 0.6 * dn), 0.0, 1.0);
  vec3 hazeCol = vec3(0.70, 0.50, 0.33);
  vec3 surf = mix(ground, hazeCol, haze);

  // Wispy clouds once the air thickens.
  float cl = fbm(q * 3.5 + vec3(0.0, uTime * 0.015, uTime * 0.03));
  float cloud = smoothstep(0.62 - 0.12 * uAtmos, 0.75, cl) * smoothstep(0.35, 0.8, uAtmos);
  surf = mix(surf, vec3(0.95, 0.97, 1.0), cloud * 0.85);

  // Lighting with dithered bands.
  vec3 L = normalize(vec3(-0.55, 0.45, 0.70));
  float lam = max(dot(n, L), 0.0);
  float light = 0.16 + 0.95 * band(lam, px).x;
  vec3 col = surf * light;
  // Night side picks up a cool tint.
  col += vec3(0.02, 0.03, 0.08) * (1.0 - lam);

  // Atmosphere rim.
  float fres = pow(1.0 - z, 2.2);
  col = mix(col, skyCol, clamp(fres * rimAmt * 1.4, 0.0, 0.9));

  // Tap ripple.
  float td = length(p - uTap);
  col += vec3(1.0, 0.85, 0.6) * uPulse * smoothstep(0.22, 0.0, td) * 0.5;

  // Lightning flash.
  col += vec3(0.8, 0.85, 1.0) * uFlash * (0.25 + 0.75 * step(0.7, fbm(q * 6.0 + uTime)));

  col = floor(col * 14.0 + bayer(px) * 0.7) / 14.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

export interface GlobeParams {
  dust: number;
  atmos: number;
  flash: number;
}

export class Globe {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null;
  private prog: WebGLProgram | null = null;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private rot = 0;
  private spin = 0;
  private pulse = 0;
  private tap = { x: 0, y: 0 };
  /** Internal resolution in pixels; low on purpose for the chunky pixel look. */
  resolution = 220;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.width = canvas.height = this.resolution;
    this.gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
    if (this.gl) this.init(this.gl);
  }

  get ok() { return !!this.prog; }

  private init(gl: WebGLRenderingContext) {
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); return; }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    for (const u of ['uRes', 'uTime', 'uRot', 'uDust', 'uAtmos', 'uFlash', 'uPulse', 'uTap']) this.loc[u] = gl.getUniformLocation(prog, u);
    this.prog = prog;
  }

  /** Converts a client point to sphere space; returns null when the point misses the planet. */
  hit(clientX: number, clientY: number): { x: number; y: number } | null {
    const r = this.canvas.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width - 0.5) / 0.40;
    const y = -((clientY - r.top) / r.height - 0.5) / 0.40;
    return x * x + y * y <= 1.05 ? { x, y } : null;
  }

  poke(x: number, y: number) {
    this.tap = { x, y };
    this.pulse = 1;
    this.spin = Math.min(this.spin + 0.06, 0.6);
  }

  render(time: number, dt: number, p: GlobeParams) {
    const gl = this.gl;
    if (!gl || !this.prog) return;
    this.rot += dt * (0.08 + this.spin);
    this.spin *= Math.pow(0.25, dt);
    this.pulse = Math.max(0, this.pulse - dt * 3);
    gl.viewport(0, 0, this.resolution, this.resolution);
    gl.uniform2f(this.loc.uRes, this.resolution, this.resolution);
    gl.uniform1f(this.loc.uTime, time);
    gl.uniform1f(this.loc.uRot, this.rot);
    gl.uniform1f(this.loc.uDust, p.dust);
    gl.uniform1f(this.loc.uAtmos, p.atmos);
    gl.uniform1f(this.loc.uFlash, p.flash);
    gl.uniform1f(this.loc.uPulse, this.pulse);
    gl.uniform2f(this.loc.uTap, this.tap.x, this.tap.y);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
