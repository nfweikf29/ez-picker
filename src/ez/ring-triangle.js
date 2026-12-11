// Triangle inside the hue ring (like Clip Studio Paint): white at the top-left, black at the
// bottom-left, the pure hue at the right tip. Up/down is lightness (value for HSV),
// left/right is saturation.  No DOM.
import { geometry } from "./picker-math.js";
import { oklch2rgb } from "../oklch.js";
import { hsv2rgb, hsl2rgb } from "../color-models.js";
import { CHROMA_100 } from "./color-convert.js";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wOf = (ty) => 1 - Math.abs(2 * ty - 1); // triangle width (0-1) at normalized height ty

export function triGeo(S) {
  const g = geometry(S);
  const rt = g.r * 0.9;
  return { x0: g.cx - rt / 2, y0: g.cy - (rt * Math.sqrt(3)) / 2, w: 1.5 * rt, h: Math.sqrt(3) * rt };
}

// Largest in-gamut OKLCH chroma at lightness L (0-1) and hue h.
export function maxChroma(L, h) {
  if (L <= 0 || L >= 1) return 0;
  const ok = (c) => {
    const [r, g, b] = oklch2rgb(L, c, h);
    return r >= -0.002 && r <= 1.002 && g >= -0.002 && g <= 1.002 && b >= -0.002 && b <= 1.002;
  };
  let hi = CHROMA_100;
  if (ok(hi)) return hi;
  let lo = 0;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid; else hi = mid;
  }
  return lo;
}

function toTxTy(S, x, y) {
  const t = triGeo(S);
  return { tx: (x - t.x0) / t.w, ty: (y - t.y0) / t.h };
}

// Which part of the ring+triangle picker is under the point.
export function hitRingTri(S, x, y) {
  const g = geometry(S);
  const d = Math.hypot(x - g.cx, y - g.cy);
  if (d >= g.r - 4 && d <= g.R + 6) return "ring";
  const { tx, ty } = toTxTy(S, x, y);
  if (ty >= -0.04 && ty <= 1.04 && tx >= -0.04 && tx <= wOf(clamp(ty, 0, 1)) + 0.05) return "tri";
  return null;
}

// Pointer position -> new { a, b } for the model. With `fixed`, lightness/value stays as pk.b.
export function triPointToAB(model, S, x, y, pk, fixed) {
  let { tx, ty } = toTxTy(S, x, y);
  ty = clamp(ty, 0, 1);
  tx = clamp(tx, 0, wOf(ty));
  if (model === "hsv") {
    let V = 1 - ty + tx / 2;
    if (fixed) V = clamp(pk.b / 100, 0, 1);
    const sat = V > 1e-6 ? clamp(tx / V, 0, 1) : 0;
    return { a: sat * 100, b: V * 100 };
  }
  let L = 1 - ty;
  if (fixed) L = clamp(pk.b / 100, 0, 1);
  const w = wOf(L);
  const sat = w > 1e-6 ? clamp(tx / w, 0, 1) : 0;
  if (model === "hls") return { a: sat * 100, b: L * 100 };
  return { a: ((sat * maxChroma(L, pk.h)) / CHROMA_100) * 100, b: L * 100 };
}

// Picker coordinates -> point on the canvas.
export function triABToPoint(model, S, pk) {
  const t = triGeo(S);
  let tx, ty;
  if (model === "hsv") {
    const V = pk.b / 100, sat = pk.a / 100;
    tx = sat * V;
    ty = 1 - V + (sat * V) / 2;
  } else {
    const L = pk.b / 100;
    ty = 1 - L;
    let sat;
    if (model === "hls") sat = pk.a / 100;
    else {
      const mc = maxChroma(L, pk.h);
      sat = mc > 1e-6 ? Math.min(1, ((pk.a / 100) * CHROMA_100) / mc) : 0;
    }
    tx = sat * wOf(ty);
  }
  return { x: t.x0 + tx * t.w, y: t.y0 + ty * t.h };
}

// Color at normalized triangle coords (used by the CPU fallback renderer).
export function triColorAt(model, h, tx, ty) {
  const w = wOf(ty);
  if (model === "hsv") {
    const V = clamp(1 - ty + tx / 2, 0, 1);
    return hsv2rgb(h / 360, V > 1e-6 ? clamp(tx / V, 0, 1) : 0, V);
  }
  const L = 1 - ty;
  const sat = w > 1e-6 ? clamp(tx / w, 0, 1) : 0;
  if (model === "hls") return hsl2rgb(h / 360, sat, L);
  const [r, g, b] = oklch2rgb(L, sat * maxChroma(L, h), h);
  return [clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1)];
}
export const triWidthAt = wOf;
