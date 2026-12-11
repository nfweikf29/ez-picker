// Which color model drives the picker, and conversion between RGB and picker coordinates.
// pk = { h: hue 0-360, a: chroma/saturation %, b: lightness/value % }
//   oklch: a = chroma % of 0.4, b = L %     hsv: a = S %, b = V %     hls: a = S %, b = L %
import { describe, fromLch } from "./color-convert.js";
import { hsv2rgb, hsl2rgb } from "../color-models.js";

// mode "oklch" = OKLCH everywhere. mode "native" = HSV for square and circle, HLS for triangle (as in CSP).
export function effectiveModel(mode, shape) {
  if (mode === "oklch") return "oklch";
  return shape === "triangle" ? "hls" : "hsv";
}
export const hueKey = (model) => (model === "oklch" ? "lch" : model);

export function pkFromRgb(model, rgb, hues) {
  const d = describe(rgb, hues);
  if (d.lch.c >= 0.5) hues.lch = d.lch.h;
  if (d.hsv.s >= 0.5 && d.hsv.v >= 0.5) hues.hsv = d.hsv.h;
  if (d.hls.s >= 0.5 && d.hls.l > 0.5 && d.hls.l < 99.5) hues.hls = d.hls.h;
  if (model === "oklch") return { h: d.lch.h, a: d.lch.c, b: d.lch.l };
  if (model === "hls") return { h: d.hls.h, a: d.hls.s, b: d.hls.l };
  return { h: d.hsv.h, a: d.hsv.s, b: d.hsv.v };
}

export function pkToRgb(model, pk) {
  if (model === "oklch") return fromLch({ l: pk.b, c: pk.a, h: pk.h });
  if (model === "hls") return hsl2rgb(pk.h / 360, pk.a / 100, pk.b / 100);
  return hsv2rgb(pk.h / 360, pk.a / 100, pk.b / 100);
}
