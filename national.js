import { railDashboard } from "./app.js";
import { stations as timetableStations } from "./data.js";
import { hasGtfsService } from "./gtfs-timetables.js";

const byId = (id) => document.getElementById(id);
const stationTab = byId("national-tab-stations");
const lineTab = byId("national-tab-lines");
const query = byId("national-query");
const prefecture = byId("national-prefecture");
const kind = byId("national-kind");
const summary = byId("national-result-summary");
const results = byId("national-results");
const pages = byId("national-pages");
const previous = byId("national-prev");
const next = byId("national-next");
const routeDialog = byId("national-route-dialog");
const pageSize = 24;
const formatNumber = new Intl.NumberFormat("ja-JP");

const operatorKinds = {
  shinkansen: "新幹線",
  jr: "JR",
  private: "私鉄",
  public: "公営",
  thirdSector: "第三セクター",
  other: "その他",
};
const railwayKinds = {
  rail: "鉄道",
  shinkansen: "新幹線",
  tram: "路面電車",
  monorail: "モノレール",
  newTransit: "新交通システム",
  cable: "ケーブルカー",
  other: "その他",
};
const operatorLabels = {
  北海道旅客鉄道: "JR北海道",
  東日本旅客鉄道: "JR東日本",
  東海旅客鉄道: "JR東海",
  西日本旅客鉄道: "JR西日本",
  四国旅客鉄道: "JR四国",
  九州旅客鉄道: "JR九州",
  東京地下鉄: "東京メトロ",
  東京都: "東京都交通局",
  大阪市高速電気軌道: "Osaka Metro",
  名古屋市: "名古屋市交通局",
  札幌市: "札幌市営地下鉄",
  仙台市: "仙台市地下鉄",
  横浜市: "横浜市営地下鉄",
  京都市: "京都市営地下鉄",
  神戸市: "神戸市営地下鉄",
  福岡市: "福岡市地下鉄",
  名古屋鉄道: "名鉄",
  近畿日本鉄道: "近鉄",
  名古屋臨海高速鉄道: "あおなみ線",
};

let view = "stations";
let page = 0;
let directory;
let stationIndex = [];
let routeIndex = [];
let matches = [];
let pendingKind = "";

function element(tag, className, label) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (label != null) node.textContent = label;
  return node;
}

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS(svg.namespaceURI, "use");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

function normalized(value) {
  return String(value ?? "").normalize("NFKC").toLowerCase().trim()
    .replace(/[ァ-ヶ]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) - 0x60))
    .replace(/\s+/g, "");
}

function operatorLabel(operator) {
  if (!operator) return "";
  const name = operator.name?.replace(/株式会社/g, "");
  return operator.shortName || operatorLabels[name] || name;
}

function operatorSearch(operator) {
  const display = operatorLabel(operator);
  return [operator?.name, display, operator?.alias, operatorKinds[operator?.kind],
    display === "東京都交通局" ? "都営" : "",
    display === "Osaka Metro" ? "大阪メトロ" : ""].filter(Boolean);
}

function railwayLabel(line) {
  return line.name.replace(/^\d+号線(?=.+線$)/, "");
}

function compareJapanese(first, second) {
  return first.localeCompare(second, "ja");
}

function routeKinds(line) {
  const operatorKind = line.operator?.kind || "other";
  return line.kind === "shinkansen" ? [operatorKind, "shinkansen"] : [operatorKind];
}

function indexDirectory(catalogue) {
  const operators = new Map(catalogue.operators.map((operator) => [operator.id, operator]));
  const routes = new Map(catalogue.lines.map((line) => [line.id, { ...line, operator: operators.get(line.operatorId), stations: [] }]));
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", dateStyle: "short" }).format(new Date());
  const timetableRoutes = new Map(timetableStations.map((station) => [
    station.id,
    new Map(station.lines.map((line) => [line.id, line.directions.some((direction) =>
      (!direction.validFrom || today >= direction.validFrom) && (!direction.validThrough || today <= direction.validThrough)
    )])),
  ]));
  stationIndex = catalogue.stations.map((station) => {
    const stationRoutes = station.routes.map((id) => routes.get(id)).filter(Boolean);
    for (const route of stationRoutes) route.stations.push(station);
    return {
      record: station,
      routes: stationRoutes,
      prefectures: new Set([station.prefecture].filter(Boolean)),
      kinds: new Set(stationRoutes.flatMap(routeKinds)),
      names: [station.name, station.kana, ...(station.aliases ?? [])].map(normalized),
      search: normalized([station.name, station.kana, station.prefecture, ...(station.aliases ?? []),
        ...stationRoutes.flatMap((line) => [railwayLabel(line), ...operatorSearch(line.operator)])].join(" ")),
    };
  }).sort((a, b) => compareJapanese(a.record.prefectureCode || "", b.record.prefectureCode || "")
    || compareJapanese(a.record.kana || a.record.name, b.record.kana || b.record.name));

  routeIndex = [...routes.values()].map((route) => {
    const terms = operatorSearch(route.operator);
    route.scheduledStationIds = new Set(route.stations.filter((station) => {
      const curated = timetableRoutes.get(station.localId ?? station.id);
      const matchingIds = route.appRouteIds?.filter((id) => curated?.has(id));
      return matchingIds?.length ? matchingIds.some((id) => curated.get(id))
        : hasGtfsService(station.id, route.id, today);
    }).map(({ id }) => id));
    return {
      record: route,
      prefectures: new Set(route.stations.map((station) => station.prefecture).filter(Boolean)),
      kinds: new Set(routeKinds(route)),
      names: [route.name, railwayLabel(route), ...terms.map((term) => term + railwayLabel(route))].map(normalized),
      search: normalized([route.name, railwayLabel(route), ...terms, railwayKinds[route.kind],
        ...terms.map((term) => term + railwayLabel(route))].join(" ")),
    };
  }).sort((a, b) => compareJapanese(a.record.name, b.record.name)
    || compareJapanese(operatorLabel(a.record.operator), operatorLabel(b.record.operator)));
}

function populateFilters() {
  const prefCodes = new Map(stationIndex.filter(({ record }) => record.prefecture)
    .map(({ record }) => [record.prefecture, record.prefectureCode || "99"]));
  const prefectures = [...prefCodes].sort((a, b) => compareJapanese(a[1], b[1]) || compareJapanese(a[0], b[0]));
  prefecture.replaceChildren(new Option("全国", ""), ...prefectures.map(([name]) => new Option(name, name)));
  const presentKinds = new Set(routeIndex.flatMap(({ kinds }) => [...kinds]));
  kind.replaceChildren(new Option("すべての事業者", ""), ...Object.entries(operatorKinds).filter(([id]) => presentKinds.has(id))
    .map(([id, label]) => new Option(label, id)));
  if (pendingKind) kind.value = pendingKind;
}

function stationCard(entry) {
  const { record: station, routes } = entry;
  const card = element("button", "national-card");
  card.type = "button";
  const label = element("span", "national-card-main");
  const operators = [...new Set(routes.map((route) => operatorLabel(route.operator)).filter(Boolean))].slice(0, 2);
  const location = [station.prefecture, ...operators].filter(Boolean).join(" · ");
  if (location) label.append(element("span", "national-card-meta", location));
  label.append(element("strong", "national-card-name", station.name));
  const routeLabels = [...new Set(routes.map(railwayLabel))];
  const detail = routeLabels.slice(0, 2).join("・") + (routeLabels.length > 2 ? ` ほか${routeLabels.length - 2}路線` : "");
  if (detail) label.append(element("small", "national-card-detail", detail));
  if (routes.some((route) => route.scheduledStationIds.has(station.id))) {
    label.append(element("span", "national-service-station", "時刻表あり"));
  }
  card.append(label, icon("chevron"));
  card.addEventListener("click", () => railDashboard.showStation(station));
  return card;
}

function routeCard({ record: route }) {
  const card = element("button", "national-card");
  card.type = "button";
  const label = element("span", "national-card-main");
  label.append(element("span", "national-card-meta", operatorLabel(route.operator)));
  label.append(element("strong", "national-card-name", railwayLabel(route)));
  const scheduled = route.scheduledStationIds.size;
  const metadata = [railwayKinds[route.kind], `${formatNumber.format(route.stations.length)}駅・停留場`,
    scheduled ? `時刻表 ${formatNumber.format(scheduled)}駅` : ""].filter(Boolean);
  label.append(element("small", "national-card-detail", metadata.join(" · ")));
  card.append(label, icon("chevron"));
  card.addEventListener("click", () => showRoute(route));
  return card;
}

function showRoute(route) {
  byId("national-route-title").textContent = railwayLabel(route);
  const content = byId("national-route-detail");
  const metadata = [operatorLabel(route.operator), railwayKinds[route.kind]].filter(Boolean).join(" · ");
  const label = element("p", "national-route-meta", metadata);
  const filter = element("input", "national-route-search");
  filter.type = "search";
  filter.placeholder = "この路線の駅を絞り込む";
  filter.setAttribute("aria-label", filter.placeholder);
  const list = element("ul", "national-route-stations");
  const sorted = [...route.stations].sort((a, b) => compareJapanese(a.prefectureCode || "", b.prefectureCode || "")
    || compareJapanese(a.kana || a.name, b.kana || b.name));
  const render = () => {
    const term = normalized(filter.value).replace(/駅$/, "");
    const stations = sorted.filter((station) => normalized(`${station.name} ${station.kana || ""} ${station.prefecture || ""}`).includes(term));
    if (term) stations.sort((a, b) => Number(normalized(b.name) === term) - Number(normalized(a.name) === term));
    const rows = stations.map((station) => {
      const row = element("li");
      const button = element("button", "national-route-station");
      button.type = "button";
      const detail = element("span", "national-route-station-meta");
      detail.append(element("small", "", station.prefecture || ""));
      if (route.scheduledStationIds.has(station.id)) {
        detail.append(element("span", "national-service-station", "時刻表あり"));
      }
      button.append(element("strong", "", station.name), detail, icon("chevron"));
      button.addEventListener("click", () => {
        routeDialog.close();
        railDashboard.showStation(station, route.id);
      });
      row.append(button);
      return row;
    });
    if (!rows.length) rows.push(element("li", "empty-state", sorted.length ? "該当する駅はありません。" : "駅・停留場の情報は未掲載です。"));
    list.replaceChildren(...rows);
  };
  filter.addEventListener("input", render);
  content.replaceChildren(label, filter, list);
  if (!sorted.length) filter.hidden = true;
  render();
  routeDialog.showModal();
}

function renderResults() {
  const start = page * pageSize;
  const isStations = view === "stations";
  const countLabel = isStations ? "駅・停留場" : "路線";
  summary.textContent = `${formatNumber.format(matches.length)}${countLabel}`;
  const cards = matches.slice(start, start + pageSize).map((item) => {
    const row = element("li");
    row.append(isStations ? stationCard(item) : routeCard(item));
    return row;
  });
  if (!cards.length) cards.push(element("li", "empty-state", "条件に一致する駅・路線はありません。"));
  results.replaceChildren(...cards);
  const totalPages = Math.max(1, Math.ceil(matches.length / pageSize));
  pages.hidden = totalPages <= 1;
  previous.disabled = page === 0;
  next.disabled = page + 1 >= totalPages;
  byId("national-page-number").textContent = `${page + 1} / ${totalPages}`;
}

function matchRank(item, term) {
  if (item.names.includes(term)) return 0;
  if (item.names.some((name) => name.startsWith(term))) return 1;
  if ([...item.prefectures].some((name) => normalized(name).startsWith(term))) return 2;
  if (item.names.some((name) => name.includes(term))) return 3;
  return 4;
}

function updateMatches() {
  if (!directory) return;
  const searchTerm = (value) => {
    const text = normalized(value);
    return view === "stations" ? text.replace(/駅$/, "") : text;
  };
  const term = searchTerm(query.value);
  const terms = query.value.trim().split(/\s+/).map(searchTerm).filter(Boolean);
  const data = view === "stations" ? stationIndex : routeIndex;
  const filtered = data.filter((item) => (!prefecture.value || item.prefectures.has(prefecture.value))
    && (!kind.value || item.kinds.has(kind.value))
    && terms.every((part) => item.search.includes(part)));
  matches = term ? filtered.sort((a, b) => matchRank(a, term) - matchRank(b, term)) : filtered;
  page = 0;
  renderResults();
}

function selectView(value) {
  view = value;
  stationTab.setAttribute("aria-pressed", String(view === "stations"));
  lineTab.setAttribute("aria-pressed", String(view === "lines"));
  updateMatches();
}

function changePage(offset) {
  page += offset;
  renderResults();
  summary.scrollIntoView({ block: "start" });
}

async function loadDirectory() {
  summary.textContent = "全国の鉄道データを読み込み中";
  results.replaceChildren();
  try {
    const response = await fetch("./national-data.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const catalogue = await response.json();
    indexDirectory(catalogue);
    directory = catalogue;
    populateFilters();
    const { source } = catalogue;
    const snapshot = source.asOf?.replace(/^(\d{4})-(\d{2})-(\d{2})$/, (_, year, month, day) =>
      `${year}年${Number(month)}月${Number(day)}日時点`) ?? source.version;
    const updates = source.updates ?? [];
    const note = updates.length ? "・2026年の一部改廃を反映" : "";
    if (snapshot) byId("national-snapshot").textContent = `国土交通省の鉄道データ（${snapshot}${note}）`;
    byId("national-update-links").replaceChildren(...updates.map(({ label, url, date }) => {
      const row = element("li");
      const link = element("a", "", `${date.replaceAll("-", "/")} ${label}`);
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      row.append(link);
      return row;
    }));
    byId("national-updates").hidden = !updates.length;
    byId("national-station-count").textContent = formatNumber.format(catalogue.stations.length);
    byId("national-line-count").textContent = formatNumber.format(catalogue.lines.length);
    railDashboard.onNationalLoaded(catalogue);
    updateMatches();
  } catch (error) {
    console.error("National rail catalogue", error);
    summary.textContent = "全国の鉄道データを読み込めませんでした。";
    const row = element("li", "empty-state");
    const retry = element("button", "national-retry", "再読み込み");
    retry.type = "button";
    retry.addEventListener("click", loadDirectory, { once: true });
    row.append(retry);
    results.replaceChildren(row);
  }
}

stationTab.addEventListener("click", () => selectView("stations"));
lineTab.addEventListener("click", () => selectView("lines"));
byId("open-shinkansen").addEventListener("click", () => {
  railDashboard.showView("national");
  query.value = "";
  prefecture.value = "";
  pendingKind = "shinkansen";
  if (directory) kind.value = pendingKind;
  selectView("lines");
});
query.addEventListener("input", updateMatches);
prefecture.addEventListener("change", updateMatches);
kind.addEventListener("change", updateMatches);
previous.addEventListener("click", () => changePage(-1));
next.addEventListener("click", () => changePage(1));

loadDirectory();
