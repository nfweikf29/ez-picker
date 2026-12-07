// Compact mode, section toggles, Settings view, and edge-resize grips for the EZ PICKER window.
import { loadObject, saveObject } from "./store.js";

const $ = (id) => document.getElementById(id);

export function initCompact({ win, invoke, T }) {
  // Compact layout kicks in when the window is narrow or short.
  const mq = window.matchMedia("(max-width: 799px), (max-height: 639px)");
  const applyMode = () => { document.body.classList.toggle("compact", mq.matches); window.dispatchEvent(new Event("ez-layout")); };
  mq.addEventListener("change", applyMode);
  applyMode();

  // Which sections stay visible in compact mode (the picker itself always stays).
  const saved = loadObject("ez.sections");
  for (const box of document.querySelectorAll("[data-section]")) {
    const key = box.dataset.section;
    box.checked = saved[key] !== false;
    document.body.classList.toggle(`hide-${key}`, !box.checked);
    box.addEventListener("change", () => {
      saved[key] = box.checked;
      saveObject("ez.sections", saved);
      document.body.classList.toggle(`hide-${key}`, !box.checked);
      window.dispatchEvent(new Event("ez-layout"));
    });
  }

  // Settings view
  const view = $("settings-view");
  const show = (on) => { view.hidden = !on; };
  $("btn-settings").addEventListener("click", () => show(view.hidden));
  $("nav-settings").addEventListener("click", () => show(true));
  $("sv-back").addEventListener("click", () => show(false));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") show(false); });
  $("sv-open-conn").addEventListener("click", () => invoke("open_status_settings"));
  $("btn-mini").addEventListener("click", () => invoke("show_palette_at_cursor").catch(() => {}));

  // Borderless window: grips on every edge and corner start a native resize.
  for (const grip of document.querySelectorAll(".grip")) {
    grip.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !win) return;
      e.preventDefault();
      win.startResizeDragging(grip.dataset.dir);
    });
  }

  // One-click switch between the wide and compact window sizes.
  $("btn-compact").addEventListener("click", () => {
    const LogicalSize = T?.window?.LogicalSize;
    if (!win || !LogicalSize) return;
    win.setSize(mq.matches ? new LogicalSize(1100, 740) : new LogicalSize(380, 720));
  });
}
