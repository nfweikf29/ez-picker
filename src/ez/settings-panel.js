// Settings controls inside the EZ PICKER window (moved here from the old connection window).
const $ = (id) => document.getElementById(id);

function accelFromEvent(e) {
  const parts = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.shiftKey) parts.push("Shift");
  if (e.altKey) parts.push("Alt");
  if (e.metaKey) parts.push("Super");
  let key = e.key;
  if (["Control", "Shift", "Alt", "Meta"].includes(key)) return null;
  if (key === " ") key = "Space";
  else if (/^F\d+$/.test(key)) { /* keep F1..F24 */ }
  else if (key.length === 1) key = key.toUpperCase();
  else key = key.charAt(0).toUpperCase() + key.slice(1);
  parts.push(key);
  return parts.join("+");
}

export function initSettingsPanel({ invoke, listen }) {
  let hotkey = "";
  let capturing = false;
  const msg = (t) => { $("sp-hk-msg").textContent = t; };

  function render(s) {
    if (!s) return;
    $("sp-alt").checked = !!s.show_after_alt_pick;
    $("sp-restrict").checked = !!s.restrict_to_csp;
    $("sp-model").value = s.wheel_type === "hsv" || s.wheel_type === "hsl" ? "hsv" : "oklch";
    $("sp-offset").value = s.palette_offset || "bottom-right";
    hotkey = s.global_hotkey || "";
    $("sp-hk-on").checked = hotkey.length > 0 || capturing;
    $("sp-hk-val").textContent = capturing ? "Press keys…" : hotkey || "Off";
    $("sp-hk-clear").disabled = !hotkey;
  }
  async function refresh() {
    try {
      const snap = await invoke("get_app_snapshot");
      render(snap.settings);
      $("sp-p1").textContent = snap.portable?.settings_path || "unavailable";
      $("sp-p2").textContent = snap.portable?.session_path || "unavailable";
    } catch (e) { console.warn("get_app_snapshot:", e); }
  }

  const bind = (id, fn) => $(id).addEventListener("change", async () => { await fn(); await refresh(); });
  bind("sp-alt", () => invoke("set_show_after_alt_pick", { enabled: $("sp-alt").checked }));
  bind("sp-restrict", () => invoke("set_restrict_to_csp", { enabled: $("sp-restrict").checked }));
  bind("sp-model", () => invoke("set_wheel_type", { wheelType: $("sp-model").value }));
  bind("sp-offset", () => invoke("set_palette_offset", { offset: $("sp-offset").value }));

  // Shortcut capture
  async function onKey(e) {
    if (!capturing) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === "Escape") { stop(); msg("Cancelled."); return; }
    const accel = accelFromEvent(e);
    if (!accel) return;
    msg("Registering…");
    try {
      await invoke("set_global_hotkey", { hotkey: accel });
      stop();
      msg(`Shortcut set to ${accel}.`);
      await refresh();
    } catch (err) { msg(String(err)); }
  }
  function start() { capturing = true; msg(""); $("sp-hk-val").textContent = "Press keys…"; document.addEventListener("keydown", onKey, true); }
  function stop() { capturing = false; document.removeEventListener("keydown", onKey, true); refresh(); }
  $("sp-hk-rec").addEventListener("click", start);
  $("sp-hk-on").addEventListener("change", async () => {
    if ($("sp-hk-on").checked) { if (!hotkey) start(); return; }
    await invoke("set_global_hotkey", { hotkey: "" });
    msg("Shortcut disabled.");
    await refresh();
  });
  $("sp-hk-clear").addEventListener("click", async () => {
    await invoke("set_global_hotkey", { hotkey: "" });
    msg("Shortcut cleared.");
    await refresh();
  });

  listen("settings-changed", (evt) => render(evt.payload));
  listen("global-hotkey-changed", () => refresh());
  refresh();
}
