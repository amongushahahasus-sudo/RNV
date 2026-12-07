import { stations, lines, localStatusLines, sources } from "./data.js";
import { photos } from "./photos.js";
import { updateChristmasTheme } from "./christmas.js";
import { findGtfsTimetable, gtfsDirections, hasGtfsService } from "./gtfs-timetables.js";

const byId = (id) => document.getElementById(id);
const stationForm = byId("station-form");
const stationQuery = byId("station-query");
const stationResults = byId("station-results");
const stationSelect = byId("station-select");
const lineSelect = byId("line-select");
const directions = byId("board-directions");
const favoriteButton = byId("favorite-button");
const fullTimetable = byId("full-timetable");
const departureTableHead = document.querySelector(".departure-table-head");
const timetableDialog = byId("timetable-dialog");
const infoDialog = byId("info-dialog");
const statusDialog = byId("status-dialog");
const statusList = byId("status-list");
const statusArea = byId("status-area");
const statusFilter = byId("status-filter");
const statusQuery = byId("status-query");
const statusSearch = byId("status-search-wrap");
const statusRefresh = byId("status-refresh");
const statusMore = byId("view-all-status");

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const JST_OFFSET = 9 * 60 * MINUTE;
const appPath = new URL("./", location.href).pathname;
const storagePrefix = appPath === "/" || location.protocol === "file:"
  ? "rail-navi" : `rail-navi:${appPath}`;
const FAVORITES_KEY = `${storagePrefix}:favorites`;
const DEPARTURE_SELECTION_KEY = `${storagePrefix}:departure-selection`;
const statusSnapshots = location.hostname.endsWith(".github.io")
  || document.querySelector('meta[name="rail-status-mode"]')?.content === "snapshot";
const STATUS_MAX_AGE = 30 * MINUTE;
const MAX_STATION_SUGGESTIONS = 16;
const ALL_STATUS = {
  normal: "平常運転",
  delay: "遅延",
  suspended: "運転見合わせ",
  affected: "運行情報あり",
  unknown: "確認できず",
};

const HOLIDAY_SOURCE = "https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html";
const officialHolidays = {
  2026: new Set([
    "01-01", "01-12", "02-11", "02-23", "03-20", "04-29", "05-03", "05-04",
    "05-05", "05-06", "07-20", "08-11", "09-21", "09-22", "09-23", "10-12",
    "11-03", "11-23",
  ]),
  2027: new Set([
    "01-01", "01-11", "02-11", "02-23", "03-21", "03-22", "04-29", "05-03",
    "05-04", "05-05", "07-19", "08-11", "09-20", "09-23", "10-11", "11-03",
    "11-23",
  ]),
};

const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
const scheduleLabels = { weekday: "平日", monday: "月曜", saturday: "土曜", weekend: "土休日" };
const linesById = new Map(lines.map((line) => [line.id, line]));
const navigation = {
  dashboard: byId("nav-dashboard"),
  timetable: byId("nav-timetable"),
  status: byId("nav-status"),
  favorites: byId("nav-favorites"),
  photos: byId("nav-photos"),
  national: byId("nav-national"),
};
const navigationLabels = {
  dashboard: "ダッシュボード",
  timetable: "時刻表",
  status: "運行情報",
  favorites: "お気に入り",
  photos: "車両写真",
  national: "全国の駅・路線",
};

let station = stations.find(({ id }) => id === "nagoya") ?? stations[0];
let route = station.lines[0];
let coveredStations = stations;
let stationById = new Map(stations.map((station) => [station.id, station]));
let nationalStationById = new Map();
let stationSearchIndex = stations.map(indexStation);
let directionIndex = 0;
let pendingDepartureSelection = readDepartureSelection();
let favorites = readFavorites();
let suggestions = [];
let activeSuggestion = -1;
let navigationKey = "dashboard";
let expandedStatus = false;
let statusLines = localStatusLines;
let statusRegionName = "";
let statusRequest;
let statusRecords = {};
let statusCheckedAt = "";
let statusLoading = false;
let statusAttempted = false;
let activeStatusLine = null;
let toastTimer;
let departureTimer;
let renderedMinute;

function element(tag, className, text) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text != null) result.textContent = text;
  return result;
}

function setText(id, value) {
  const target = byId(id);
  if (target) target.textContent = value;
}

function safeExternalUrl(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function externalLink(label, url, className) {
  const anchor = element("a", className, label);
  anchor.href = url;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  return anchor;
}

function readFavorites() {
  try {
    const stored = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? "[]");
    return new Set(Array.isArray(stored) ? stored : []);
  } catch {
    return new Set();
  }
}

function readDepartureSelection() {
  try {
    const stored = JSON.parse(localStorage.getItem(DEPARTURE_SELECTION_KEY));
    return typeof stored?.stationId === "string" ? stored : null;
  } catch {
    return null;
  }
}

function saveDepartureSelection() {
  pendingDepartureSelection = null;
  try {
    localStorage.setItem(DEPARTURE_SELECTION_KEY, JSON.stringify({
      stationId: station.id,
      routeId: route?.id,
      directionLabel: route?.directions[directionIndex]?.label,
    }));
  } catch {
    // Keep the board usable if browser storage is unavailable.
  }
}

function pad(number) {
  return String(number).padStart(2, "0");
}

function tokyoDate(timestamp = Date.now()) {
  return new Date(timestamp + JST_OFFSET);
}

function clockTime(date) {
  return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

function calendarDate(date) {
  return `${date.getUTCMonth() + 1}月${date.getUTCDate()}日（${weekdays[date.getUTCDay()]}）`;
}

function serviceDate(day) {
  return `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`;
}

function scheduleKind(day, direction) {
  const dayOfWeek = day.getUTCDay();
  const date = serviceDate(day);
  if (direction.dateDepartures?.[date]) return date;
  const override = direction.dayOverrides?.[date];
  if (override) return override;
  const holiday = officialHolidays[day.getUTCFullYear()]?.has(date.slice(5));
  if (dayOfWeek === 0 || holiday || direction.weekendOverrides?.includes(date)) return "weekend";
  if (dayOfWeek === 6) return direction.saturday ? "saturday" : "weekend";
  if (dayOfWeek === 1 && direction.monday && !direction.mondayExceptions?.includes(date)) return "monday";
  return "weekday";
}

function scheduleLabel(kind, direction) {
  if (direction.dateDepartures?.[kind]) {
    const date = new Date(`${kind}T00:00:00Z`);
    return `${date.getUTCMonth() + 1}/${date.getUTCDate()}（${weekdays[date.getUTCDay()]}）`;
  }
  if (direction.scheduleLabels?.[kind]) return direction.scheduleLabels[kind];
  if (kind === "weekend" && direction.saturday) return "日祝";
  return kind === "weekday" && direction.monday ? "平日（通常）" : scheduleLabels[kind];
}

function withinSchedulePeriod(direction, date) {
  return (!direction.validFrom || date >= direction.validFrom) && (!direction.validThrough || date <= direction.validThrough);
}

function scheduleFor(direction, kind) {
  return direction.dateDepartures?.[kind] ?? direction[kind];
}

function timetableMinutes(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function upcomingTrains(direction, now) {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const nowMinute = now.getUTCHours() * 60 + now.getUTCMinutes();
  return [-1, 0, 1].flatMap((dayOffset) => {
    const day = new Date(midnight + dayOffset * DAY);
    if (!withinSchedulePeriod(direction, serviceDate(day))) return [];
    const kind = scheduleKind(day, direction);
    const schedule = scheduleFor(direction, kind) ?? [];
    return schedule.map((train, index) => {
      const trainMinute = timetableMinutes(train.time);
      return {
        ...train,
        scheduledMinute: (midnight + dayOffset * DAY) / MINUTE + trainMinute,
        scheduleIndex: index,
        minutesLeft: dayOffset * 1440 + trainMinute - nowMinute,
        displayTime: `${pad(Math.floor(trainMinute / 60) % 24)}:${pad(trainMinute % 60)}`,
        dayOffset: dayOffset + Math.floor(trainMinute / 1440),
        kind,
      };
    });
  }).filter(({ minutesLeft }) => minutesLeft > 0)
    .sort((a, b) => a.minutesLeft - b.minutesLeft);
}

function countdown({ minutesLeft, dayOffset }) {
  if (dayOffset > 0 && minutesLeft >= 60) return "翌日";
  if (minutesLeft <= 1) return "まもなく";
  if (minutesLeft < 60) return `あと ${minutesLeft}分`;
  const hours = Math.floor(minutesLeft / 60);
  const minutes = minutesLeft % 60;
  return `あと ${hours}時間${minutes ? `${minutes}分` : ""}`;
}

function platformLabel(value) {
  return /^\d+$/.test(value) ? `${value}番線` : value || "不明";
}

function replaceDepartureRows(list, rows, now, animate) {
  const first = list.firstElementChild;
  const minute = Math.floor(now.getTime() / MINUTE);
  const shouldAnimate = animate && first?.animate
    && first.dataset.scheduledMinute === String(minute)
    && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!shouldAnimate || !list.offsetWidth) {
    list.replaceChildren(...rows);
    return;
  }

  const previousPositions = new Map([...list.children].map((row) => [
    row.dataset.departureKey, row.getBoundingClientRect().top,
  ]));
  const exitTop = first.getBoundingClientRect().top - list.getBoundingClientRect().top;
  const exitHeight = first.getBoundingClientRect().height;
  list.replaceChildren(...rows);

  const motion = { duration: 360, easing: "cubic-bezier(.22, .68, .25, 1)" };
  for (const row of rows) {
    const previousTop = previousPositions.get(row.dataset.departureKey);
    if (previousTop === undefined) continue;
    const offset = previousTop - row.getBoundingClientRect().top;
    if (offset > 0) row.animate([{ transform: `translateY(${offset}px)` }, { transform: "translateY(0)" }], motion);
  }

  first.classList.add("departure-exiting");
  first.setAttribute("aria-hidden", "true");
  first.inert = true;
  first.style.top = `${exitTop}px`;
  first.style.height = `${exitHeight}px`;
  if (!rows.length) list.style.setProperty("--departure-exit-height", `${exitHeight}px`);
  list.append(first);
  const exit = first.animate([
    { transform: "translateX(0)", opacity: 1 },
    { transform: "translateX(105%)", opacity: 0 },
  ], motion);
  exit.addEventListener("finish", () => {
    first.remove();
    if (!rows.length) list.style.removeProperty("--departure-exit-height");
  }, { once: true });
}

function updateTimetableReport(reason) {
  if (!byId("timetable-feedback")) return;
  const detail = reason && route ? {
    stationId: station.id,
    stationName: stationDisplayName(station),
    routeId: route.id,
    routeName: route.label,
    reason,
  } : null;
  document.dispatchEvent(new CustomEvent("rnv:timetable-report-context", { detail }));
}

function renderDepartures(now = tokyoDate(), { animate = false } = {}) {
  const direction = route?.directions?.[directionIndex];
  const list = byId("departure-list");
  const selection = JSON.stringify([station.id, route?.id, directionIndex]);
  const sameSelection = list.dataset.departureSelection === selection;
  list.dataset.departureSelection = selection;
  if (!direction) {
    setText("board-calendar", "時刻表未掲載");
    setText("board-date", "");
    const empty = element("li", "empty-state");
    empty.append(element("p", undefined, "この駅・路線の発車時刻は未掲載です。"));
    const timetable = safeExternalUrl(route?.officialUrl);
    const operatorSite = safeExternalUrl(route?.operatorUrl);
    if (timetable) empty.append(externalLink("事業者の時刻表を確認 ↗", timetable, "dialog-source-link"));
    else if (operatorSite) empty.append(externalLink("事業者の公式サイトを開く ↗", operatorSite, "dialog-source-link"));
    list.replaceChildren(empty);
    updateTimetableReport("unpublished");
    return;
  }
  const trains = upcomingTrains(direction, now).slice(0, 4);
  const current = withinSchedulePeriod(direction, serviceDate(now));
  const todayKind = scheduleKind(now, direction);
  const kind = trains[0]?.kind ?? todayKind;
  const todayPublished = current && !!scheduleFor(direction, todayKind);
  const boardLabel = todayPublished || trains.length ? scheduleLabel(kind, direction)
    : current ? "時刻表未掲載" : "掲載期間外";
  setText("board-calendar", boardLabel);
  const revision = direction.validThrough ? `${direction.validThrough.replaceAll("-", "/")} まで`
    : direction.revision ? `${direction.revision.replaceAll("-", "/")} 改正` : "";
  setText("board-date", revision);

  const rows = trains.map((train, index) => {
    const first = index === 0;
    const row = element("li", `departure-row${first ? " is-next" : ""}`);
    row.dataset.departureKey = `${train.scheduledMinute}:${train.scheduleIndex}`;
    row.dataset.scheduledMinute = train.scheduledMinute;
    const time = element("time", "departure-time", train.displayTime);
    time.dateTime = train.displayTime;
    const destination = element("div", "departure-destination");
    destination.append(element("strong", undefined, train.destination));
    if (train.service) destination.append(element("small", "departure-service", train.service));

    const platform = element("span", "departure-platform", platformLabel(train.platform ?? direction.platform));
    const remaining = element("span", `departure-countdown${first ? " is-next" : ""}`, countdown(train));
    row.append(time, destination, platform, remaining);
    return row;
  });
  replaceDepartureRows(list, rows, now, animate && sameSelection);
  if (!rows.length) {
    const message = todayPublished ? "掲載されている発車時刻がありません。"
      : current ? "この日の時刻表は未掲載です。" : "時刻表の掲載期間外です。詳しくは情報元の案内をご確認ください。";
    list.append(element("li", "empty-state", message));
  }
  updateTimetableReport(rows.length || todayPublished ? null : current ? "unpublished" : "expired");
}

function renderDirections() {
  const tabs = (route?.directions ?? []).map((direction, index) => {
    const active = index === directionIndex;
    const tab = element("button", `direction-tab${active ? " is-active" : ""}`, direction.label);
    tab.type = "button";
    tab.setAttribute("aria-pressed", String(active));
    tab.setAttribute("aria-controls", "departure-list");
    tab.addEventListener("click", () => {
      directionIndex = index;
      saveDepartureSelection();
      renderDirections();
      renderDepartures();
      directions.children[index].focus({ preventScroll: true });
    });
    return tab;
  });
  directions.replaceChildren(...tabs);
  directions.hidden = !tabs.length;
  departureTableHead.hidden = !tabs.length;
  fullTimetable.closest(".panel-footer").hidden = !tabs.length;
}

function renderFavoriteButton() {
  const selected = favorites.has(station.id);
  const label = selected ? "お気に入りから削除" : "お気に入りに追加";
  favoriteButton.classList.toggle("is-favorite", selected);
  favoriteButton.setAttribute("aria-pressed", String(selected));
  favoriteButton.setAttribute("aria-label", label);
  favoriteButton.title = label;
  const text = favoriteButton.querySelector("[data-favorite-label]");
  if (text) text.textContent = selected ? "登録済み" : "お気に入り";
}

function stationDisplayName({ name, suffix = "駅" }) {
  return name.endsWith(suffix) ? name : `${name}${suffix}`;
}

function routeOperator(item) {
  return item.operator ?? linesById.get(item.id)?.operator ?? "その他";
}

function stationOperators(item) {
  return [...new Set(item.lines.map(routeOperator))];
}

function setDepartureSelection(item, routeId, directionLabel) {
  station = item;
  const preferred = item.lines.find(({ id }) => id === routeId)
    ?? item.lines.find(({ nationalIds }) => nationalIds?.includes(routeId));
  route = preferred ?? item.lines[0];
  directionIndex = Math.max(0, preferred?.directions.findIndex(({ label }) => label === directionLabel) ?? 0);
}

function restoreDepartureSelection() {
  if (!pendingDepartureSelection) return false;
  const { stationId, routeId, directionLabel } = pendingDepartureSelection;
  const item = stationById.get(stationId) ?? nationalStationById.get(stationId);
  if (!item) return false;
  setDepartureSelection(item, routeId, directionLabel);
  return true;
}

function optionGroups(items, groupLabel, optionLabel) {
  const groups = new Map();
  for (const item of items) {
    const label = groupLabel(item);
    if (!groups.has(label)) {
      const group = element("optgroup");
      group.label = label;
      groups.set(label, group);
    }
    groups.get(label).append(new Option(optionLabel(item), item.id));
  }
  return [...groups.values()];
}

function renderBoard() {
  setText("board-station", stationDisplayName(station));
  populateStationSelect();
  stationSelect.value = station.id;
  setText("board-roman", station.roman || station.prefecture || "");
  const routeGroups = optionGroups(station.lines, routeOperator, ({ label }) => label);
  lineSelect.replaceChildren(...(routeGroups.length === 1 ? routeGroups[0].children : routeGroups));
  lineSelect.value = route?.id ?? "";
  lineSelect.disabled = !route;
  lineSelect.title = route ? `${routeOperator(route)} ${route.label}` : "";
  const line = route ? linesById.get(route.id) ?? route : null;
  lineSelect.style.setProperty("--line-color", line?.color ?? "");
  const lineDot = byId("board-line-dot");
  if (lineDot) {
    lineDot.style.setProperty("--line-color", line?.color ?? "");
    lineDot.textContent = line?.code ?? "";
  }
  renderDirections();
  renderDepartures();
  renderFavoriteButton();
}

function normalizeSearch(value) {
  return String(value ?? "").normalize("NFKC").toLowerCase().trim()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC")
    .replace(/[ァ-ヶ]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) - 0x60))
    .replace(/[\s・]+/g, "");
}

function normalizeStationName(value) {
  return normalizeSearch(value).replace(/[-‐‑–]/g, "").replace(/(?:停留場|駅)$/, "");
}

function indexStation(item) {
  const names = [item.name, item.roman, item.kana].map(normalizeStationName).filter(Boolean);
  const aliases = (item.aliases ?? []).map(normalizeStationName).filter(Boolean);
  return { item, names, aliases };
}

function stationMatchRank({ names, aliases }, query) {
  if (names.includes(query)) return 0;
  if (aliases.includes(query)) return 1;
  if (names.some((text) => text.endsWith(query))) return 2;
  if (names.some((text) => text.startsWith(query))) return 3;
  if (names.some((text) => text.includes(query)) || aliases.some((text) => text.includes(query))) return 4;
  return Infinity;
}

function stationMatches(value) {
  const query = normalizeStationName(value);
  if (!query) return coveredStations.slice(0, MAX_STATION_SUGGESTIONS);
  return stationSearchIndex.map((entry) => ({ item: entry.item, rank: stationMatchRank(entry, query) }))
    .filter(({ rank }) => Number.isFinite(rank))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MAX_STATION_SUGGESTIONS)
    .map(({ item }) => item);
}

function dashboardRoute(item, operator, stationRecord) {
  const timetable = findGtfsTimetable(stationRecord.id, item.id);
  return {
    id: item.id,
    label: item.name,
    operator: operator?.name ?? "事業者不明",
    color: item.color,
    code: item.code,
    officialUrl: stationRecord.timetableUrl ?? item.timetableUrl ?? operator?.timetableUrl,
    operatorUrl: item.officialUrl ?? operator?.officialUrl,
    get directions() { return timetable ? gtfsDirections(timetable) : []; },
  };
}

function cataloguedStation(record, routes, operators, today) {
  const scheduled = (item) => Number(hasGtfsService(record.id, item.id, today));
  const orderedRoutes = [...routes].sort((first, second) => scheduled(second) - scheduled(first));
  return {
    id: record.id,
    name: record.name,
    kana: record.kana,
    roman: record.roman,
    aliases: record.aliases,
    prefecture: record.prefecture,
    suffix: record.suffix ?? (routes.length && routes.every(({ kind }) => kind === "tram") ? "停留場" : "駅"),
    lines: orderedRoutes.map((item) => dashboardRoute(item, operators.get(item.operatorId), record)),
  };
}

function onNationalLoaded(catalogue) {
  const today = serviceDate(tokyoDate());
  const operatorById = new Map(catalogue.operators.map((item) => [item.id, item]));
  const nationalRoutesById = new Map(catalogue.lines.map((item) => [item.id, item]));
  const localById = new Map(stations.map((item) => [item.id, item]));
  const localByName = new Map();
  for (const item of stations) {
    const key = normalizeStationName(item.name);
    if (!localByName.has(key)) localByName.set(key, []);
    localByName.get(key).push(item);
  }

  const matches = new Map();
  const withoutSchedules = [];
  for (const record of catalogue.stations) {
    const routes = record.routes.map((id) => nationalRoutesById.get(id)).filter(Boolean);
    const explicit = localById.get(record.localId);
    const aliases = new Set(routes.flatMap(({ appRouteIds }) => appRouteIds ?? []));
    const candidates = (localByName.get(normalizeStationName(record.name)) ?? [])
      .filter((candidate) => candidate.lines.some(({ id }) => aliases.has(id)));
    const local = explicit ?? (candidates.length === 1 ? candidates[0] : undefined);
    const result = { record, routes };
    if (!local) {
      withoutSchedules.push(cataloguedStation(record, routes, operatorById, today));
      continue;
    }
    if (!matches.has(local.id)) matches.set(local.id, []);
    matches.get(local.id).push(result);
  }

  const nationalById = new Map(withoutSchedules.map((item) => [item.id, item]));
  coveredStations = stations.map((local) => {
    const associations = matches.get(local.id);
    if (!associations) return local;
    const record = associations[0].record;
    const nationalRoutes = [...new Map(associations.flatMap(({ routes }) => routes.map((item) => [item.id, item]))).values()];
    const linkedRoutes = new Set();
    const verifiedRoutes = local.lines.map((item) => {
      const nationalIds = nationalRoutes.filter(({ appRouteIds }) => appRouteIds?.includes(item.id)).map(({ id }) => id);
      for (const id of nationalIds) linkedRoutes.add(id);
      return { ...item, nationalIds };
    });
    const remainingRoutes = nationalRoutes.filter(({ id }) => !linkedRoutes.has(id))
      .map((item) => {
        const members = associations.filter(({ routes }) => routes.some(({ id }) => id === item.id));
        const member = members.find(({ record }) => findGtfsTimetable(record.id, item.id)) ?? members[0];
        return dashboardRoute(item, operatorById.get(item.operatorId), member.record);
      });
    const merged = { ...local, prefecture: record.prefecture, lines: [...verifiedRoutes, ...remainingRoutes] };
    for (const entry of associations) nationalById.set(entry.record.id, merged);
    return merged;
  });

  nationalStationById = nationalById;
  const choices = [...coveredStations, ...withoutSchedules];
  stationById = new Map(choices.map((item) => [item.id, item]));
  stationSearchIndex = choices.map(indexStation);
  if (!restoreDepartureSelection()) {
    setDepartureSelection(stationById.get(station.id) ?? station, route?.id, route?.directions[directionIndex]?.label);
  }
  pendingDepartureSelection = null;
  renderBoard();
  renderFavorites();
  if (!stationResults.hidden) renderSuggestions();
}

export const railDashboard = {
  onNationalLoaded,
  showView: navigateTo,
  showStation(value, routeId) {
    const id = typeof value === "string" ? value : value?.id;
    const item = nationalStationById.get(id) ?? stationById.get(id);
    if (!item) return false;
    chooseStation(item, false, routeId);
    navigateTo("timetable");
    return true;
  },
};

function hideSuggestions() {
  stationResults.hidden = true;
  stationQuery.setAttribute("aria-expanded", "false");
  stationQuery.removeAttribute("aria-activedescendant");
  activeSuggestion = -1;
}

function highlightSuggestion(index) {
  activeSuggestion = index;
  const options = [...stationResults.querySelectorAll(".station-option")];
  options.forEach((option, offset) => {
    const active = offset === index;
    option.classList.toggle("is-active", active);
    option.setAttribute("aria-selected", String(active));
  });
  const chosen = options[index];
  if (chosen) {
    stationQuery.setAttribute("aria-activedescendant", chosen.id);
    chosen.scrollIntoView({ block: "nearest" });
  } else {
    stationQuery.removeAttribute("aria-activedescendant");
  }
}

function renderSuggestions() {
  suggestions = stationMatches(stationQuery.value);
  activeSuggestion = -1;
  stationQuery.removeAttribute("aria-activedescendant");
  const options = suggestions.map((item, index) => {
    const option = element("button", "station-option");
    option.type = "button";
    option.id = `station-option-${item.id}`;
    option.tabIndex = -1;
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", "false");
    const operators = stationOperators(item);
    const labels = item.prefecture ? [item.prefecture, ...operators]
      : operators.length > 1 ? operators : item.lines.map(({ label }) => label);
    option.append(element("strong", undefined, item.name), element("small", undefined, labels.join("・")));
    option.addEventListener("mousedown", (event) => event.preventDefault());
    option.addEventListener("click", () => chooseStation(suggestions[index]));
    return option;
  });
  stationResults.replaceChildren(...options);
  if (!options.length) {
    stationResults.append(element("p", "empty-state", "駅が見つかりませんでした。"));
  }
  stationResults.hidden = false;
  stationQuery.setAttribute("aria-expanded", "true");
}

function chooseStation(item, revealBoard = true, routeId) {
  if (!item) return;
  setDepartureSelection(stationById.get(item.id) ?? item, routeId);
  saveDepartureSelection();
  stationQuery.value = "";
  hideSuggestions();
  renderBoard();
  if (!revealBoard) return;

  if (["favorites", "national", "photos"].includes(navigationKey)) {
    navigateTo("timetable");
    return;
  }
  const section = byId("schedule-section");
  const { top } = section.getBoundingClientRect();
  if (top >= window.innerHeight * 0.72 || top < 0) {
    section.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  }
}

function populateStationSelect() {
  const options = coveredStations.some(({ id }) => id === station.id) ? coveredStations : [...coveredStations, station];
  const groups = optionGroups(options, (item) => {
    const operators = stationOperators(item);
    return operators.length > 1 ? "複数事業者の駅" : operators[0];
  }, stationDisplayName);
  stationSelect.replaceChildren(...groups);
}

function renderQuickStations() {
  const quickStations = byId("quick-stations");
  if (!quickStations) return;
  quickStations.replaceChildren(...stations.slice(0, 3).map((item) => {
    const button = element("button", "quick-station", item.name);
    button.type = "button";
    button.dataset.station = item.id;
    button.addEventListener("click", () => chooseStation(item));
    return button;
  }));
}

function showToast(message) {
  const toast = byId("toast");
  if (!toast) return;
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 2600);
}

function renderFavorites() {
  const list = byId("favorite-list");
  const selected = [...favorites].map((id) => stationById.get(id)).filter(Boolean);
  const items = selected.map((item) => {
    const card = element("button", "favorite-card");
    card.type = "button";
    const name = element("span", "favorite-name");
    name.append(element("strong", undefined, stationDisplayName(item)), element("small", undefined, item.roman || item.prefecture));
    const routes = element("span", "favorite-lines", item.lines.map(({ label }) => label).join("・"));
    card.append(name, routes, element("span", "favorite-arrow", "›"));
    card.addEventListener("click", () => chooseStation(item));
    const row = element("li");
    row.append(card);
    return row;
  });

  if (!items.length) {
    const empty = element("li", "empty-state");
    empty.append(element("strong", undefined, "お気に入りの駅がありません。"));
    empty.append(element("p", undefined, "発車案内の星マークから駅を追加できます。"));
    items.push(empty);
  }
  list.replaceChildren(...items);
}

function renderPhotos(region) {
  const items = photos.filter((photo) => !region || photo.region === region);
  byId("photo-list").replaceChildren(...items.map((photo) => {
    const figure = element("figure", "photo-card");
    const frame = externalLink(undefined, photo.source, "photo-frame");
    frame.setAttribute("aria-label", `${photo.name}の元写真を開く`);
    const image = element("img");
    image.src = photo.image;
    image.alt = photo.name;
    image.loading = "lazy";
    frame.append(image);

    const caption = element("figcaption", "photo-caption");
    caption.append(element("span", "photo-region", photo.region));
    caption.append(element("h2", undefined, photo.name));
    const credits = element("div", "photo-credits");
    credits.append(externalLink(photo.author, photo.source));
    credits.append(externalLink(photo.license, photo.licenseUrl));
    credits.append(element("span", undefined, "サイズ調整"));
    caption.append(credits);
    figure.append(frame, caption);
    return figure;
  }));
}

function setupPhotoRegions() {
  const filters = byId("photo-regions");
  const regions = ["", ...new Set(photos.map((photo) => photo.region))];
  for (const region of regions) {
    const button = element("button", "photo-filter", region || "すべて");
    button.type = "button";
    button.setAttribute("aria-pressed", String(!region));
    button.addEventListener("click", () => {
      for (const filter of filters.children) {
        filter.setAttribute("aria-pressed", String(filter === button));
      }
      renderPhotos(region);
    });
    filters.append(button);
  }
  renderPhotos("");
}

function toggleFavorite() {
  const had = favorites.has(station.id);
  if (had) favorites.delete(station.id);
  else favorites.add(station.id);

  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify([...favorites]));
  } catch {
    showToast("このブラウザでは設定を保存できません。");
    renderFavoriteButton();
    renderFavorites();
    return;
  }

  renderFavoriteButton();
  renderFavorites();
  const action = had ? "お気に入りから削除しました" : "お気に入りに追加しました";
  showToast(`${stationDisplayName(station)}を${action}`);
}

function timetableHours(schedule, direction, showTrainPlatforms) {
  const container = element("div", "timetable-hours");
  const hours = new Map();
  const trainKinds = new Set(schedule.map(({ service }) => service).filter(Boolean));
  const showService = trainKinds.size > 1 || [...trainKinds].some((service) => !["普通", "各停", "各駅停車"].includes(service));
  for (const train of schedule) {
    const hour = Number(train.time.split(":")[0]);
    if (!hours.has(hour)) hours.set(hour, []);
    hours.get(hour).push(train);
  }
  for (const [hour, trains] of [...hours.entries()].sort((a, b) => a[0] - b[0])) {
    const row = element("div", "timetable-hour");
    const label = element("strong", "timetable-hour-label", `${pad(hour)}時`);
    const services = element("div", "timetable-services");
    for (const train of trains.sort((a, b) => timetableMinutes(a.time) - timetableMinutes(b.time))) {
      const item = element("div", "timetable-train");
      const title = element("strong", undefined, train.time);
      item.append(title, element("small", undefined, train.destination));
      if (showService && train.service) item.append(element("small", "departure-service", train.service));
      if (showTrainPlatforms) {
        item.append(element("small", undefined, platformLabel(train.platform ?? direction.platform)));
      }
      services.append(item);
    }
    row.append(label, services);
    container.append(row);
  }
  if (!hours.size) container.append(element("p", "empty-state", "この運転日の掲載時刻はありません。"));
  return container;
}

function openTimetable() {
  const direction = route?.directions?.[directionIndex];
  if (!direction) return;
  const content = byId("dialog-content");
  setText("dialog-title", `${stationDisplayName(station)}の時刻表`);

  const controls = element("div", "timetable-controls");
  const description = element("p", "timetable-direction", `${routeOperator(route)} ${route.label}・${direction.label}`);
  const dayLabel = element("label", "timetable-day-control");
  const daySelect = element("select");
  const datedKinds = Object.keys(direction.dateDepartures ?? {}).filter((date) => withinSchedulePeriod(direction, date)).sort();
  const genericKinds = Object.keys({ ...scheduleLabels, ...direction.scheduleLabels }).filter((kind) => direction[kind]);
  const kinds = [...datedKinds, ...genericKinds];
  daySelect.replaceChildren(...kinds.map((kind) => new Option(scheduleLabel(kind, direction), kind)));
  const now = tokyoDate();
  const todayKind = scheduleKind(now, direction);
  const selectedKind = todayKind === serviceDate(now) ? todayKind : upcomingTrains(direction, now)[0]?.kind ?? todayKind;
  daySelect.value = kinds.includes(selectedKind) ? selectedKind : kinds[0] ?? "";
  dayLabel.append(element("span", undefined, "運転日"), daySelect);
  controls.append(description, dayLabel);

  const timetable = element("div", "timetable-detail");
  const platform = element("p", "timetable-attribution");
  const official = element("div");
  const source = safeExternalUrl(direction.sourceUrl);
  const defaultOfficialUrl = safeExternalUrl(direction.officialUrl ?? route.officialUrl ?? (source ? "" : sources.timetable));
  const update = () => {
    const schedule = scheduleFor(direction, daySelect.value) ?? [];
    const showTrainPlatforms = schedule.some(({ platform: departurePlatform }) => (
      departurePlatform != null && departurePlatform !== "" && departurePlatform !== direction.platform
    ));
    platform.hidden = showTrainPlatforms || !schedule.length;
    platform.textContent = `のりば　${platformLabel(direction.platform)}`;
    timetable.replaceChildren(timetableHours(schedule, direction, showTrainPlatforms));
    const specificUrls = {
      weekday: direction.officialWeekdayUrl,
      monday: direction.officialWeekdayUrl,
      saturday: direction.officialSaturdayUrl ?? direction.officialWeekendUrl,
      weekend: direction.officialWeekendUrl,
    };
    const dayUrl = direction.dateOfficialUrls?.[daySelect.value] ?? specificUrls[daySelect.value];
    const officialUrl = safeExternalUrl(dayUrl) || defaultOfficialUrl;
    official.replaceChildren();
    if (officialUrl) official.append(externalLink("公式の時刻表を確認 ↗", officialUrl, "dialog-source-link"));
  };
  daySelect.addEventListener("change", update);
  update();
  content.replaceChildren(controls, platform);
  if (direction.validFrom && direction.validThrough) {
    const period = `${direction.validFrom.replaceAll("-", "/")}〜${direction.validThrough.replaceAll("-", "/")}`;
    content.append(element("p", "timetable-attribution", `データの適用期間　${period}`));
  }
  if (direction.validFrom && !direction.validThrough) {
    content.append(element("p", "timetable-attribution", `データの適用開始　${direction.validFrom.replaceAll("-", "/")}`));
  }
  if (direction.note) content.append(element("p", "timetable-attribution", direction.note));
  content.append(timetable);
  if (source && direction.sourceLabel) {
    const attribution = element("p", "timetable-attribution");
    attribution.append(externalLink(`${direction.sourceLabel} ↗`, source, "dialog-source-link"));
    content.append(attribution);
  }
  const license = safeExternalUrl(direction.licenseUrl);
  if (license) content.append(externalLink("オープンデータのライセンス ↗", license, "dialog-source-link"));
  const operatorSite = safeExternalUrl(direction.operatorUrl);
  if (operatorSite && operatorSite !== source && operatorSite !== defaultOfficialUrl) {
    content.append(externalLink("事業者の公式サイトを開く ↗", operatorSite, "dialog-source-link"));
  }
  content.append(official);
  timetableDialog.showModal();
}

function renderInfoLinks() {
  const container = infoDialog.querySelector("[data-source-links]");
  if (!container) return;
  const items = [
    [sources.timetableLabel ?? "名古屋市交通局の時刻表", sources.timetable],
    ...(sources.additionalTimetables ?? []).map(({ label, url }) => [label, url]),
    ["オープンデータのライセンス（CC BY 4.0）", sources.license],
    ["国民の祝日（内閣府）", HOLIDAY_SOURCE],
  ].flatMap(([label, href]) => {
    const url = safeExternalUrl(href);
    return url ? [externalLink(`${label} ↗`, url, "dialog-source-link")] : [];
  });
  container.replaceChildren(...items);
}

function recordedStatus(lineId) {
  const record = statusRecords[lineId] ?? {};
  if (statusSnapshots && !freshStatusSnapshot()) {
    return { status: "unknown", label: statusCheckedAt ? "更新待ち" : ALL_STATUS.unknown,
      sourceUrl: record.sourceUrl, sourceName: record.sourceName };
  }
  const status = Object.hasOwn(ALL_STATUS, record.status) ? record.status : "unknown";
  return { ...record, status, label: record.label || ALL_STATUS[status] };
}

function freshStatusSnapshot() {
  const age = Date.now() - Date.parse(statusCheckedAt);
  return age >= -5 * MINUTE && age < STATUS_MAX_AGE;
}

function isAffected(status) {
  return status !== "normal" && status !== "unknown";
}

function lineCode(line) {
  const badge = element("span", "line-code", line.code);
  badge.style.setProperty("--line-color", line.color);
  return badge;
}

function statusBadge(record) {
  return element("span", `status-badge is-${record.status}`, record.label);
}

function statusTime(value) {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return null;
  const date = tokyoDate(timestamp);
  const label = `${date.getUTCFullYear()}年${date.getUTCMonth() + 1}月${date.getUTCDate()}日 ${clockTime(date)} JST`;
  const time = element("time", undefined, label);
  time.dateTime = new Date(timestamp).toISOString();
  return time;
}

function statusDetail(record) {
  if (record.detail) return record.detail;
  if (record.status === "normal") return "現在、運行への影響は掲載されていません。";
  if (record.status !== "unknown") return `情報元は「${record.label}」と案内しています。`;
  if (statusSnapshots && statusCheckedAt && !freshStatusSnapshot()) return "掲載データの更新を待っています。最新の運行状況は情報元でご確認ください。";
  return statusLoading && !statusAttempted ? "運行情報を確認しています。" : "現在の運行情報を取得できませんでした。";
}

function renderStatusDetail() {
  if (!activeStatusLine) return;
  const line = activeStatusLine;
  const record = recordedStatus(line.id);
  const content = byId("status-dialog-content");
  const focusedSource = content.contains(document.activeElement);

  setText("status-dialog-title", `${line.name}の運行情報`);
  const heading = element("div", "status-detail-heading");
  heading.append(lineCode(line), element("strong", undefined, line.operator), statusBadge(record));
  const message = element("p", "status-detail-message", statusDetail(record));

  const meta = element("dl", "status-detail-meta");
  const details = [
    ["情報元", record.sourceName ? element("span", undefined, record.sourceName) : null],
    ["情報元の更新", statusTime(record.updatedAt)],
    [statusSnapshots ? "掲載データの取得時刻" : "取得時刻", statusTime(statusCheckedAt)],
  ];
  for (const [label, value] of details) {
    if (!value) continue;
    const description = element("dd");
    description.append(value);
    meta.append(element("dt", undefined, label), description);
  }

  content.replaceChildren(heading, message);
  if (meta.childElementCount) content.append(meta);
  const source = safeExternalUrl(record.sourceUrl) || safeExternalUrl(line.statusUrl);
  const citation = source ? externalLink("情報元の案内を開く ↗", source, "dialog-source-link") : null;
  if (citation) content.append(citation);
  if (focusedSource) (citation ?? statusDialog.querySelector("button")).focus({ preventScroll: true });
}

function openStatusDetail(line) {
  activeStatusLine = line;
  renderStatusDetail();
  statusDialog.showModal();
}

function statusRowButton(lineId) {
  return statusList.querySelector(`button[data-line-id="${CSS.escape(lineId)}"]`);
}

function renderStatus() {
  const filter = statusFilter.value;
  const query = expandedStatus ? normalizeSearch(statusQuery.value) : "";
  const decorated = statusLines.map((line) => ({ line, record: recordedStatus(line.id) }));
  const count = decorated.filter(({ record }) => isAffected(record.status)).length;
  const known = decorated.filter(({ record }) => record.status !== "unknown").length;
  const eligible = decorated.filter(({ record }) => (
    filter === "all" || (filter === "affected" && isAffected(record.status)) || record.status === filter
  ));
  const visible = eligible.filter(({ line }) => (
    [line.name, line.operator, line.code].some((text) => normalizeSearch(text).includes(query))
  )).sort((a, b) => Number(isAffected(b.record.status)) - Number(isAffected(a.record.status)));

  const stale = statusSnapshots && statusCheckedAt && !freshStatusSnapshot();
  let summary = stale ? "運行情報の更新待ち" : "公式情報をご確認ください";
  let summaryState = "unknown";
  if (count) {
    summary = `${count}路線に運行情報あり`;
    summaryState = "affected";
  } else if (known) {
    summary = known === statusLines.length ? "掲載路線は平常運転" : `確認済みの${known}路線は平常運転`;
    summaryState = "normal";
  } else if (statusLoading && !statusAttempted) {
    summary = "運行情報を確認中";
  }
  setText("status-heading", statusRegionName ? `${statusRegionName}の運行状況` : "運行状況");
  setText("status-summary", summary);
  byId("status-summary").dataset.state = summaryState;

  const checked = new Date(statusCheckedAt).getTime();
  const checkedDate = tokyoDate(checked);
  const timestamp = statusSnapshots
    ? `${checkedDate.getUTCMonth() + 1}/${checkedDate.getUTCDate()} ${clockTime(checkedDate)} 取得`
    : `${clockTime(checkedDate)} 確認`;
  setText("status-updated", Number.isFinite(checked) ? timestamp : "更新時刻未取得");

  const shown = expandedStatus ? visible : visible.slice(0, 5);
  const rows = shown.map(({ line, record }) => {
    const row = element("li", "status-row");
    const body = element("button", "status-row-link");
    body.type = "button";
    body.dataset.lineId = line.id;
    body.setAttribute("aria-haspopup", "dialog");
    const title = element("span", "status-line");
    title.append(element("strong", undefined, line.name), element("small", undefined, line.operator));
    body.append(lineCode(line), title, statusBadge(record));
    body.addEventListener("click", () => openStatusDetail(line));
    row.append(body);
    return row;
  });
  if (!rows.length) {
    const message = statusLoading && !statusAttempted ? "運行情報を取得しています。"
      : !statusLines.length ? "この地域の運行情報を取得できませんでした。"
      : filter === "affected" && stale ? "最新の運行状況は情報元でご確認ください。"
      : filter === "affected" && !known ? "運行情報を取得できていません。"
      : query && eligible.length ? "路線が見つかりませんでした。" : "該当する路線はありません。";
    rows.push(element("li", "empty-state", message));
  }
  const focusedLine = statusList.contains(document.activeElement) ? document.activeElement.dataset.lineId : "";
  statusList.replaceChildren(...rows);
  if (focusedLine) (statusRowButton(focusedLine) ?? statusFilter).focus({ preventScroll: true });
  statusSearch.hidden = !expandedStatus;
  statusMore.hidden = !expandedStatus && eligible.length <= 5;
  statusMore.setAttribute("aria-expanded", String(expandedStatus));
  const moreLabel = statusMore.querySelector("[data-status-more-label]");
  const moreText = expandedStatus ? "一部の路線を表示" : "すべての路線を見る";
  if (moreLabel) moreLabel.textContent = moreText;
  else statusMore.textContent = moreText;
}

async function refreshStatus(manual = false) {
  if (statusRequest) return;
  const request = new AbortController();
  statusRequest = request;
  const area = statusArea?.value ?? "local";
  const local = area === "local";
  const url = statusSnapshots
    ? local ? "./status/local.json" : `./status/area-${encodeURIComponent(area)}.json`
    : local ? "./api/status" : `./api/national-status?${new URLSearchParams({ area })}`;
  statusLoading = true;
  statusRefresh.disabled = true;
  statusRefresh.classList.add("is-loading");
  statusList.setAttribute("aria-busy", "true");
  renderStatus();
  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(20_000)]),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    if (statusRequest !== request) return;
    if (!local) {
      statusLines = payload.lines ?? [];
      statusRegionName = payload.area?.name ?? statusRegionName;
    }
    statusRecords = payload.results ?? {};
    statusCheckedAt = Number.isFinite(Date.parse(payload.fetchedAt)) ? payload.fetchedAt : "";
    if (manual) {
      const someKnown = statusLines.some(({ id }) => recordedStatus(id).status !== "unknown");
      showToast(someKnown ? "運行情報を更新しました"
        : statusSnapshots && statusCheckedAt ? "新しい運行情報を待っています" : "運行情報を取得できませんでした");
    }
  } catch {
    if (statusRequest !== request) return;
    statusRecords = {};
    statusCheckedAt = "";
    if (manual) showToast("運行情報を取得できませんでした");
  } finally {
    if (statusRequest === request) {
      statusRequest = null;
      statusAttempted = true;
      statusLoading = false;
      statusRefresh.disabled = false;
      statusRefresh.classList.remove("is-loading");
      statusList.setAttribute("aria-busy", "false");
      renderStatus();
      if (statusDialog.open) renderStatusDetail();
    }
  }
}

function changeStatusArea() {
  statusRequest?.abort();
  statusRequest = null;
  const local = statusArea.value === "local";
  statusLines = local ? localStatusLines : [];
  statusRegionName = local ? "" : statusArea.selectedOptions[0].textContent;
  statusRecords = {};
  statusCheckedAt = "";
  statusAttempted = false;
  statusQuery.value = "";
  refreshStatus();
}

function scrollBehavior() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

function navigateTo(key) {
  if (!Object.hasOwn(navigation, key)) return;
  navigationKey = key;
  setText("page-label", navigationLabels[key]);
  for (const [name, item] of Object.entries(navigation)) {
    if (!item) continue;
    item.classList.toggle("is-active", name === key);
    if (name === key) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  }
  for (const link of document.querySelectorAll("[data-nav]")) {
    const active = link.dataset.nav === key;
    link.classList.toggle("is-active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const showFavorites = key === "favorites";
  const showPhotos = key === "photos";
  const showNational = key === "national";
  byId("dashboard-view").hidden = showFavorites || showPhotos || showNational;
  byId("favorites-view").hidden = !showFavorites;
  byId("photos-view").hidden = !showPhotos;
  const nationalView = byId("national-view");
  if (nationalView) nationalView.hidden = !showNational;
  if (key === "timetable" || key === "status") {
    if (key === "status") {
      expandedStatus = true;
      renderStatus();
    }
    const section = byId(key === "timetable" ? "schedule-section" : "status-section");
    section.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  } else {
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  }
}

function updateClock({ force = false, tick = false } = {}) {
  clearTimeout(departureTimer);
  if (document.hidden) return;

  const timestamp = Date.now();
  updateChristmasTheme(timestamp);
  const minute = Math.floor(timestamp / MINUTE);
  if (force || minute !== renderedMinute) {
    const now = tokyoDate(timestamp);
    setText("clock-date", calendarDate(now));
    setText("clock-time", clockTime(now));
    const animate = tick && minute === renderedMinute + 1 && timestamp - minute * MINUTE < 1500;
    renderDepartures(now, { animate });
    renderedMinute = minute;
  }

  // Recalculate from the device clock at each minute boundary, including after suspension.
  departureTimer = setTimeout(() => updateClock({ tick: true }), (minute + 1) * MINUTE - Date.now());
}

stationQuery.setAttribute("role", "combobox");
stationQuery.setAttribute("aria-controls", stationResults.id);
stationQuery.setAttribute("aria-autocomplete", "list");
stationQuery.setAttribute("aria-expanded", "false");
stationResults.setAttribute("role", "listbox");
stationResults.setAttribute("aria-label", "駅の候補");
stationQuery.addEventListener("focus", renderSuggestions);
stationQuery.addEventListener("input", renderSuggestions);
stationQuery.addEventListener("keydown", (event) => {
  if (event.isComposing) return;
  if (event.key === "Escape" || event.key === "Tab") {
    hideSuggestions();
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (stationResults.hidden) renderSuggestions();
    if (!suggestions.length) return;
    const change = event.key === "ArrowDown" ? 1 : -1;
    const start = activeSuggestion < 0 && change < 0 ? 0 : activeSuggestion;
    highlightSuggestion((start + change + suggestions.length) % suggestions.length);
  }
});
stationForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!stationQuery.value.trim() && activeSuggestion < 0) {
    stationQuery.focus();
    renderSuggestions();
    return;
  }
  const chosen = suggestions[activeSuggestion] ?? stationMatches(stationQuery.value)[0];
  if (chosen) chooseStation(chosen);
  else renderSuggestions();
});
document.addEventListener("pointerdown", (event) => {
  if (!stationForm.contains(event.target) && !stationResults.contains(event.target)) hideSuggestions();
});

stationSelect.addEventListener("change", () => {
  chooseStation(stationById.get(stationSelect.value), false);
});
lineSelect.addEventListener("change", () => {
  setDepartureSelection(station, lineSelect.value);
  saveDepartureSelection();
  renderBoard();
});
favoriteButton.addEventListener("click", toggleFavorite);
fullTimetable.addEventListener("click", openTimetable);
byId("departure-refresh").addEventListener("click", () => {
  updateClock({ force: true });
  showToast("発車案内を更新しました");
});
byId("open-info").addEventListener("click", () => infoDialog.showModal());
for (const button of document.querySelectorAll("[data-open-info]")) {
  button.addEventListener("click", () => infoDialog.showModal());
}

statusFilter.addEventListener("change", renderStatus);
statusArea?.addEventListener("change", changeStatusArea);
statusQuery.addEventListener("input", renderStatus);
statusMore.addEventListener("click", () => {
  expandedStatus = !expandedStatus;
  if (!expandedStatus) statusQuery.value = "";
  renderStatus();
});
statusRefresh.addEventListener("click", () => refreshStatus(true));
statusDialog.addEventListener("close", () => {
  const line = activeStatusLine;
  activeStatusLine = null;
  if (line) (statusRowButton(line.id) ?? statusFilter).focus({ preventScroll: true });
});

for (const [key, link] of Object.entries(navigation)) {
  link?.addEventListener("click", (event) => {
    event.preventDefault();
    navigateTo(key);
  });
}
for (const link of document.querySelectorAll("[data-nav]")) {
  link.addEventListener("click", (event) => {
    const key = link.dataset.nav;
    if (!Object.hasOwn(navigation, key)) return;
    event.preventDefault();
    navigateTo(key);
  });
}
for (const brand of document.querySelectorAll(".brand, .mobile-brand")) {
  brand.addEventListener("click", (event) => {
    event.preventDefault();
    navigateTo("dashboard");
  });
}
for (const dialog of [timetableDialog, infoDialog, statusDialog]) {
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
}

renderQuickStations();
restoreDepartureSelection();
renderBoard();
renderFavorites();
renderInfoLinks();
setupPhotoRegions();
updateClock();
if (statusArea && statusArea.value !== "local") changeStatusArea();
else refreshStatus();
document.addEventListener("visibilitychange", updateClock);
window.addEventListener("pageshow", updateClock);
window.addEventListener("focus", updateClock);
setInterval(refreshStatus, 3 * MINUTE);
