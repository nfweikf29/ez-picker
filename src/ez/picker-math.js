// Picker geometry: maps canvas points <-> picker coordinates. No DOM.
// Canvas is S x S. Picker coords: h (0-360, counterclockwise from the right),
// a (0-100: chroma for OKLCH, saturation for HSV), b (0-100: lightness / value).

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function geometry(S) {
  const cx = S / 2, cy = S / 2;
  const R = S / 2 - 2;
  const r = R * 0.78;
  const half = r * 0.68; // half-side of the inner square
  const triTop = S * 0.04, triBase = S * 0.96;
  return { S, cx, cy, R, r, half, triTop, triBase, triHalf: (triBase - triTop) * 0.58 };
}

// ---- circle shape: hue ring + inner square ----
export function hitCircle(S, x, y) {
  const g = geometry(S);
  const dx = x - g.cx, dy = y - g.cy;
  const d = Math.hypot(dx, dy);
  if (d >= g.r - 4 && d <= g.R + 6) return "ring";
  if (Math.abs(dx) <= g.half + 4 && Math.abs(dy) <= g.half + 4) return "square";
  return null;
}

export function ringHue(S, x, y) {
  const g = geometry(S);
  let h = (Math.atan2(-(y - g.cy), x - g.cx) * 180) / Math.PI;
  if (h < 0) h += 360;
  return h;
}
export function hueToRing(S, h) {
  const g = geometry(S);
  const rad = (h * Math.PI) / 180;
  const mid = (g.R + g.r) / 2;
  return { x: g.cx + Math.cos(rad) * mid, y: g.cy - Math.sin(rad) * mid };
}

export function squareToAB(S, x, y) {
  const g = geometry(S);
  return {
    a: clamp(((x - (g.cx - g.half)) / (2 * g.half)) * 100, 0, 100),
    b: clamp((1 - (y - (g.cy - g.half)) / (2 * g.half)) * 100, 0, 100),
  };
}
export function abToSquare(S, a, b) {
  const g = geometry(S);
  return { x: g.cx - g.half + (a / 100) * 2 * g.half, y: g.cy - g.half + (1 - b / 100) * 2 * g.half };
}

// ---- triangle shape: x = hue across the base, y = chroma/saturation (apex = gray) ----
export function triToHA(S, x, y) {
  const g = geometry(S);
  const t = clamp((y - g.triTop) / (g.triBase - g.triTop), 0, 1);
  const w = t * g.triHalf;
  const u = w < 1e-6 ? 0 : clamp((x - g.cx) / w, -1, 1);
  return { h: ((u + 1) / 2) * 360, a: t * 100 };
}
export function haToTri(S, h, a) {
  const g = geometry(S);
  const t = a / 100;
  const u = (h / 360) * 2 - 1;
  return { x: g.cx + u * t * g.triHalf, y: g.triTop + t * (g.triBase - g.triTop) };
}
export function insideTriangle(S, x, y) {
  const g = geometry(S);
  if (y < g.triTop - 4 || y > g.triBase + 4) return false;
  const t = clamp((y - g.triTop) / (g.triBase - g.triTop), 0, 1);
  return Math.abs(x - g.cx) <= t * g.triHalf + 6;
}

// ---- disc shape: angle = hue, distance from center = chroma/saturation ----
export const discMax = (model) => (model === "hsv" ? 100 : 70);

export function hitDisc(S, x, y) {
  const g = geometry(S);
  return Math.hypot(x - g.cx, y - g.cy) <= g.R + 10;
}
export function discToHA(S, x, y, maxA) {
  const g = geometry(S);
  const dx = x - g.cx, dy = y - g.cy;
  let h = (Math.atan2(-dy, dx) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { h, a: Math.min(1, Math.hypot(dx, dy) / g.R) * maxA };
}
export function haToDisc(S, h, a, maxA) {
  const g = geometry(S);
  const rad = (h * Math.PI) / 180;
  const r = (Math.min(a, maxA) / maxA) * g.R;
  return { x: g.cx + Math.cos(rad) * r, y: g.cy - Math.sin(rad) * r };
}
