// GPU renderer for the picker shapes (WebGL). Returns an offscreen canvas holding the
// colored base layer; picker-render.js copies it onto the visible canvas and adds markers.
// If WebGL is unavailable (or the context is lost) glBase() returns null and the CPU path is used.
import { geometry } from "./picker-math.js";
import { triGeo } from "./ring-triangle.js";

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `
precision highp float;
uniform float uS;
uniform int uModel;   // 0 = OKLCH, 1 = HSV, 2 = HLS
uniform int uShape;   // 0 = ring + square, 1 = disc, 2 = (old) triangle, 3 = ring + triangle
uniform float uH;     // hue used by the inner square
uniform float uB;     // lightness / value (0-100) used by disc and triangle
uniform float uMaxA;  // disc radius -> chroma/saturation scale
uniform vec2 uC;
uniform float uR, uRi, uHalf, uTriTop, uTriBase, uTriHalf;
uniform float uTriX0, uTriY0, uTriW, uTriH;
const float PI = 3.14159265358979;
const float CHROMA100 = 0.4;

vec3 lin2s(vec3 c) {
  vec3 lo = 12.92 * c;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(hi, lo, step(c, vec3(0.0031308)));
}
vec3 oklchToSrgb(float L, float C, float hdeg) {
  float r = hdeg * PI / 180.0;
  float a = C * cos(r), b = C * sin(r);
  float l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  float m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  float s_ = L - 0.0894841775 * a - 1.291485548 * b;
  float l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
  return lin2s(vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s));
}
bool inGamut(vec3 v) {
  return all(greaterThanEqual(v, vec3(-0.002))) && all(lessThanEqual(v, vec3(1.002)));
}
vec3 gamutClampGL(float L, float C, float h) {
  vec3 c = oklchToSrgb(L, C, h);
  if (inGamut(c)) return clamp(c, 0.0, 1.0);
  float lo = 0.0, hi = C;
  for (int i = 0; i < 20; i++) {
    float mid = (lo + hi) * 0.5;
    if (inGamut(oklchToSrgb(L, mid, h))) lo = mid; else hi = mid;
  }
  return clamp(oklchToSrgb(L, lo, h), 0.0, 1.0);
}
vec3 hsv2rgbGL(float h, float s, float v) {
  vec3 p = abs(fract(vec3(h) + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return v * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), s);
}
vec3 colorAt(float h, float a, float b) {
  if (uModel == 1) return hsv2rgbGL(h / 360.0, a / 100.0, b / 100.0);
  return gamutClampGL(b / 100.0, a / 100.0 * CHROMA100, h);
}
vec3 ringColor(float h) {
  if (uModel >= 1) return hsv2rgbGL(h / 360.0, 1.0, 1.0);
  return gamutClampGL(0.74, 0.17, h);
}
float hlsCh(float p, float q, float t) {
  if (t < 0.0) t += 1.0;
  if (t > 1.0) t -= 1.0;
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}
vec3 hls2rgbGL(float h, float l, float s) {
  if (s <= 0.0) return vec3(l);
  float q = l < 0.5 ? l * (1.0 + s) : l + s - l * s;
  float p = 2.0 * l - q;
  return vec3(hlsCh(p, q, h + 1.0 / 3.0), hlsCh(p, q, h), hlsCh(p, q, h - 1.0 / 3.0));
}
float maxChromaGL(float L, float h) {
  if (L <= 0.0 || L >= 1.0) return 0.0;
  float hi = CHROMA100;
  if (inGamut(oklchToSrgb(L, hi, h))) return hi;
  float lo = 0.0;
  for (int i = 0; i < 16; i++) {
    float mid = (lo + hi) * 0.5;
    if (inGamut(oklchToSrgb(L, mid, h))) lo = mid; else hi = mid;
  }
  return lo;
}
float triW(float t) { return 1.0 - abs(2.0 * t - 1.0); }
vec3 triColor(float tx, float ty) {
  float w = triW(ty);
  if (uModel == 1) {
    float V = clamp(1.0 - ty + tx * 0.5, 0.0, 1.0);
    return hsv2rgbGL(uH / 360.0, V > 0.000001 ? clamp(tx / V, 0.0, 1.0) : 0.0, V);
  }
  float L = 1.0 - ty;
  float sat = w > 0.000001 ? clamp(tx / w, 0.0, 1.0) : 0.0;
  if (uModel == 2) return hls2rgbGL(uH / 360.0, L, sat);
  return clamp(oklchToSrgb(L, sat * maxChromaGL(L, uH), uH), 0.0, 1.0);
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uS - gl_FragCoord.y);
  vec2 d = p - uC;
  float dist = length(d);
  float ang = degrees(atan(-d.y, d.x));
  if (ang < 0.0) ang += 360.0;
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  if (uShape == 1) {
    alpha = clamp(uR - dist + 0.5, 0.0, 1.0);
    if (alpha > 0.0) col = colorAt(ang, min(1.0, dist / uR) * uMaxA, uB);
  } else if (uShape == 0) {
    float ringA = clamp(min(uR - dist + 0.5, dist - uRi + 0.5), 0.0, 1.0);
    if (ringA > 0.0) {
      col = ringColor(ang); alpha = ringA;
    } else if (abs(d.x) <= uHalf && abs(d.y) <= uHalf) {
      float fx = (d.x + uHalf) / (2.0 * uHalf);
      float fy = (d.y + uHalf) / (2.0 * uHalf);
      col = colorAt(uH, fx * 100.0, (1.0 - fy) * 100.0); alpha = 1.0;
    }
  } else if (uShape == 3) {
    float ringA = clamp(min(uR - dist + 0.5, dist - uRi + 0.5), 0.0, 1.0);
    if (ringA > 0.0) {
      col = ringColor(ang); alpha = ringA;
    } else {
      float tx = (p.x - uTriX0) / uTriW;
      float ty = (p.y - uTriY0) / uTriH;
      if (ty >= 0.0 && ty <= 1.0 && tx >= 0.0 && tx <= triW(ty)) { col = triColor(tx, ty); alpha = 1.0; }
    }
  } else {
    float t = (p.y - uTriTop) / (uTriBase - uTriTop);
    float w = t * uTriHalf;
    if (t >= 0.0 && t <= 1.0 && abs(d.x) <= w) {
      float u = w < 0.000001 ? 0.0 : clamp(d.x / w, -1.0, 1.0);
      col = colorAt((u + 1.0) * 0.5 * 360.0, t * 100.0, uB); alpha = 1.0;
    }
  }
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

const SHAPE_ID = { circle: 0, disc: 1, triangle: 2, ringtri: 3 };
let state = null; // { S, canvas, gl, uniforms } | false when unsupported

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
  return sh;
}

function init(S) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: false });
  if (!gl) throw new Error("no webgl");
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "aPos");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const u = {};
  for (const n of ["uS", "uModel", "uShape", "uH", "uB", "uMaxA", "uC", "uR", "uRi", "uHalf", "uTriTop", "uTriBase", "uTriHalf", "uTriX0", "uTriY0", "uTriW", "uTriH"]) {
    u[n] = gl.getUniformLocation(prog, n);
  }
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); state = false; });
  return { S, canvas, gl, u };
}

// p = { model, shape: "circle"|"disc"|"triangle", h, b, maxA }
export function glBase(S, p) {
  if (state === false || globalThis.__EZ_NO_GL) return null;
  try {
    if (!state || state.S !== S) state = init(S);
    const { gl, u, canvas } = state;
    const g = geometry(S);
    gl.viewport(0, 0, S, S);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(u.uS, S);
    gl.uniform1i(u.uModel, p.model === "hsv" ? 1 : p.model === "hls" ? 2 : 0);
    gl.uniform1i(u.uShape, SHAPE_ID[p.shape] ?? 0);
    gl.uniform1f(u.uH, p.h);
    gl.uniform1f(u.uB, p.b);
    gl.uniform1f(u.uMaxA, p.maxA ?? 70);
    gl.uniform2f(u.uC, g.cx, g.cy);
    gl.uniform1f(u.uR, g.R);
    gl.uniform1f(u.uRi, g.r);
    gl.uniform1f(u.uHalf, g.half);
    gl.uniform1f(u.uTriTop, g.triTop);
    gl.uniform1f(u.uTriBase, g.triBase);
    gl.uniform1f(u.uTriHalf, g.triHalf);
    const tg = triGeo(S);
    gl.uniform1f(u.uTriX0, tg.x0);
    gl.uniform1f(u.uTriY0, tg.y0);
    gl.uniform1f(u.uTriW, tg.w);
    gl.uniform1f(u.uTriH, tg.h);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return canvas;
  } catch (e) {
    console.warn("WebGL picker unavailable, using CPU drawing:", e);
    state = false;
    return null;
  }
}
