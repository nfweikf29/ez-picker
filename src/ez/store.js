// Small localStorage-backed lists (recent colors, quick swatches).
export function loadList(key, fallback = []) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return Array.isArray(v) ? v : fallback;
  } catch {
    return fallback;
  }
}
export function saveList(key, list) {
  try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* storage unavailable */ }
}
export function pushRecent(list, hex, max = 24) {
  const h = hex.toLowerCase();
  return [h, ...list.filter((x) => x !== h)].slice(0, max);
}

export function loadObject(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
export function saveObject(key, obj) {
  try { localStorage.setItem(key, JSON.stringify(obj)); } catch { /* storage unavailable */ }
}
