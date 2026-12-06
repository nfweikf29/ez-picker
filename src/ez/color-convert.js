// EZ PICKER color engine. Pure functions, no DOM. RGB is [0,1] floats everywhere
// unless a name says otherwise. Builds on ../oklch.js and ../color-models.js.
import { rgb2oklch, gamutClamp, rgbToHex, hexToRgb } from "../oklch.js";
import { rgb2hsv, hsv2rgb, rgb2hsl, hsl2rgb } from "../color-models.js";

export const CHROMA_100 = 0.4; // OKLCH chroma that displays as 100%

export const clamp01 = (v) => Math.max(0, Math.min(1, v));
const wrap360 = (h) => ((h % 360) + 360) % 360;

export function parseHex(str) {
  if (typeof str !== "string") return null;
  let h = str.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split("").map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  return hexToRgb(h);
}
export const toHex = (rgb) => rgbToHex(...rgb.map(clamp01));

export function rgbToCmyk(r, g, b) {
  const k = 1 - Math.max(r, g, b);
  if (k >= 1) return [0, 0, 0, 1];
  return [(1 - r - k) / (1 - k), (1 - g - k) / (1 - k), (1 - b - k) / (1 - k), k];
}
export function cmykToRgb(c, m, y, k) {
  return [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];
}

// Everything the UI needs to display for one color.
// Units: lch l/c in %, hues in degrees, s/v/l/cmyk in %, rgb 0-255.
export function describe(rgb, hues = {}) {
  const [r, g, b] = rgb.map(clamp01);
  const [L, C, H] = rgb2oklch(r, g, b);
  const [hv, sv, vv] = rgb2hsv(r, g, b);
  const [hl, sl, ll] = rgb2hsl(r, g, b);
  const [c, m, y, k] = rgbToCmyk(r, g, b);
  return {
    hex: toHex([r, g, b]),
    rgb: [r, g, b].map((v) => Math.round(v * 255)),
    lch: { l: L * 100, c: (C / CHROMA_100) * 100, h: C < 1e-3 ? (hues.lch ?? 0) : H },
    hsv: { h: sv < 1e-3 || vv < 1e-3 ? (hues.hsv ?? 0) : hv * 360, s: sv * 100, v: vv * 100 },
    hls: { h: sl < 1e-3 || ll < 1e-3 || ll > 0.999 ? (hues.hls ?? 0) : hl * 360, l: ll * 100, s: sl * 100 },
    cmyk: { c: c * 100, m: m * 100, y: y * 100, k: k * 100 },
  };
}

// OKLCH set (values in UI units). Out-of-gamut chroma is reduced, lightness kept.
export function fromLch({ l, c, h }) {
  return gamutClamp(clamp01(l / 100), Math.max(0, (c / 100) * CHROMA_100), wrap360(h));
}

// Change one slider channel and return the new RGB.
// hues: optional remembered hues {lch,hsv,hls} used when the color is gray.
// model: "lch" | "hls" | "hsv" | "rgb" | "cmyk"; channel: key from describe().
export function setChannel(rgb, model, channel, value, hues = {}) {
  const d = describe(rgb, hues);
  if (model === "lch") return fromLch({ ...d.lch, [channel]: value });
  if (model === "hsv") {
    const n = { ...d.hsv, [channel]: value };
    return hsv2rgb(wrap360(n.h) / 360, clamp01(n.s / 100), clamp01(n.v / 100));
  }
  if (model === "hls") {
    const n = { ...d.hls, [channel]: value };
    return hsl2rgb(wrap360(n.h) / 360, clamp01(n.s / 100), clamp01(n.l / 100));
  }
  if (model === "rgb") {
    const arr = [...d.rgb];
    arr["rgb".indexOf(channel)] = value;
    return arr.map((v) => clamp01(v / 255));
  }
  if (model === "cmyk") {
    const n = { ...d.cmyk, [channel]: value };
    return cmykToRgb(...["c", "m", "y", "k"].map((key) => clamp01(n[key] / 100)));
  }
  throw new Error(`unknown model: ${model}`);
}

// Move hue/chroma to a new (h, c) while locking OKLCH lightness (Fixed Lightness toggle).
export function moveKeepingLightness(rgb, { h, c }) {
  const { l } = describe(rgb).lch;
  return fromLch({ l, c, h });
}
