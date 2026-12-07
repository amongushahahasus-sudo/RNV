const startsAt = Date.parse("2026-12-07T00:00:00+09:00");
const endsAt = Date.parse("2026-12-27T00:00:00+09:00");
const flakeCount = 36;
const toggle = document.getElementById("christmas-toggle");
const toggleState = document.getElementById("christmas-toggle-state");
const themeColor = document.querySelector('meta[name="theme-color"]');
const defaultThemeColor = themeColor?.content;
const appPath = new URL("./", location.href).pathname;
const storagePrefix = appPath === "/" || location.protocol === "file:" ? "rail-navi" : `rail-navi:${appPath}`;
const preferenceKey = `${storagePrefix}:christmas-decorations`;
let decorationsEnabled = readPreference();
let snowLayer;

function readPreference() {
  try {
    return localStorage.getItem(preferenceKey) !== "off";
  } catch {
    return true;
  }
}

function createSnowLayer() {
  const layer = document.createElement("div");
  layer.id = "christmas-snow";
  layer.className = "christmas-snow";
  layer.setAttribute("aria-hidden", "true");

  for (let index = 0; index < flakeCount; index += 1) {
    const flake = document.createElement("i");
    flake.className = "christmas-flake";
    const lane = (index * 43) % flakeCount;
    const left = ((lane + 0.35) / flakeCount) * 100;
    const size = 2 + ((index * 19) % 47) / 10;
    const drift = (index * 29) % 59 - 29;
    const duration = 9 + (index * 17) % 16;
    const elapsed = (11 + index * 7.3) % duration;
    flake.style.setProperty("--snow-left", `${left.toFixed(2)}%`);
    flake.style.setProperty("--snow-size", `${size}px`);
    flake.style.setProperty("--snow-drift", `${drift}px`);
    flake.style.setProperty("--snow-duration", `${duration}s`);
    flake.style.setProperty("--snow-delay", `-${(elapsed + 0.1).toFixed(2)}s`);
    layer.append(flake);
  }
  return layer;
}

export function updateChristmasTheme(timestamp) {
  const root = document.documentElement;
  const inSeason = timestamp >= startsAt && timestamp < endsAt;
  const showDecorations = inSeason && decorationsEnabled;
  if (themeColor) {
    const color = showDecorations ? "#102e25" : defaultThemeColor;
    if (themeColor.content !== color) themeColor.content = color;
  }
  if (toggle) {
    toggle.hidden = !inSeason;
    const pressed = String(decorationsEnabled);
    const label = decorationsEnabled ? "オン" : "オフ";
    if (toggle.getAttribute("aria-pressed") !== pressed) toggle.setAttribute("aria-pressed", pressed);
    if (toggleState && toggleState.textContent !== label) toggleState.textContent = label;
  }

  if (showDecorations) {
    if (root.dataset.season !== "christmas") root.dataset.season = "christmas";
    if (!snowLayer?.isConnected) {
      snowLayer = createSnowLayer();
      document.body.append(snowLayer);
    }
    return;
  }

  if (root.dataset.season === "christmas") delete root.dataset.season;
  if (snowLayer) {
    snowLayer.remove();
    snowLayer = undefined;
  }
}

toggle?.addEventListener("click", () => {
  if (toggle.hidden) return;
  decorationsEnabled = !decorationsEnabled;
  try {
    localStorage.setItem(preferenceKey, decorationsEnabled ? "on" : "off");
  } catch {
    // Keep the current choice usable even when browser storage is unavailable.
  }
  updateChristmasTheme(Date.now());
});
