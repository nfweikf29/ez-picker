// Places the mini popup next to the cursor, flipping/clamping so it stays on the monitor.
const { LogicalSize, PhysicalPosition, availableMonitors } = window.__TAURI__.window;

export const MINI_SIZE = { width: 340, height: 430 };
const EDGE_GAP = 30;

function monitorBounds(monitor) {
  const area = monitor?.workArea || monitor;
  const flat = Number.isFinite(area?.x) && Number.isFinite(area?.y) && Number.isFinite(area?.width) && Number.isFinite(area?.height);
  const pos = flat ? { x: area.x, y: area.y } : (area?.position || { x: 0, y: 0 });
  const size = flat ? { width: area.width, height: area.height } : (area?.size || { width: 1920, height: 1080 });
  return { left: pos.x, top: pos.y, right: pos.x + size.width, bottom: pos.y + size.height };
}
function dist2(monitor, x, y) {
  const b = monitorBounds(monitor);
  const cx = Math.max(b.left, Math.min(x, b.right)), cy = Math.max(b.top, Math.min(y, b.bottom));
  return (x - cx) ** 2 + (y - cy) ** 2;
}
async function monitorForPoint(x, y) {
  try {
    const list = await availableMonitors();
    const inside = list.find((m) => { const b = monitorBounds(m); return x >= b.left && x < b.right && y >= b.top && y < b.bottom; });
    return inside || list.map((m) => ({ m, d: dist2(m, x, y) })).sort((a, b) => a.d - b.d)[0]?.m || null;
  } catch { return null; }
}
const clampAxis = (pos, size, min, max) => (size >= max - min ? min : Math.max(min, Math.min(pos, max - size)));

export async function setMiniSize(win) {
  await win.setSize(new LogicalSize(MINI_SIZE.width, MINI_SIZE.height));
}

export async function placeNearCursor(win, x, y, offset) {
  const monitor = await monitorForPoint(x, y);
  await setMiniSize(win);
  const scale = monitor?.scaleFactor || window.devicePixelRatio || 1;
  const pw = Math.round(MINI_SIZE.width * scale), ph = Math.round(MINI_SIZE.height * scale);
  const b = monitorBounds(monitor);
  let wx, wy;
  switch (offset) {
    case "bottom-left": wx = x - pw - EDGE_GAP; wy = y + EDGE_GAP; break;
    case "top-right": wx = x + EDGE_GAP; wy = y - ph - EDGE_GAP; break;
    case "top-left": wx = x - pw - EDGE_GAP; wy = y - ph - EDGE_GAP; break;
    case "center": wx = x - Math.round(pw / 2); wy = y - Math.round(ph / 2); break;
    default: wx = x + EDGE_GAP; wy = y + EDGE_GAP;
  }
  if (wx + pw > b.right) wx = x - pw - EDGE_GAP;
  if (wx < b.left) wx = x + EDGE_GAP;
  if (wy + ph > b.bottom) wy = y - ph - EDGE_GAP;
  if (wy < b.top) wy = y + EDGE_GAP;
  wx = clampAxis(wx, pw, b.left, b.right);
  wy = clampAxis(wy, ph, b.top, b.bottom);
  await win.setPosition(new PhysicalPosition(wx, wy));
  await win.show();
  await win.setFocus();
}
