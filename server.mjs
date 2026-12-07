import * as http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { additionalStatusRoutes, yahooStatusUrl } from './status-lines.js';

if (process.env.HTTPS_PROXY || process.env.https_proxy) {
  http.setGlobalProxyFromEnv?.();
}

const jrBase = 'https://traininfo.jr-central.co.jp/zairaisen/';
const subwayBase = 'https://www.kotsu.city.nagoya.jp/';
const meitetsuUrl = 'https://top.meitetsu.co.jp/em/';
const toyotetsuUrl = 'https://www.toyotetsu.com/';
const yahooBase = 'https://transit.yahoo.co.jp/';
export const nationalAreas = {
  1: '新幹線', 2: '北海道', 3: '東北', 4: '関東', 5: '中部',
  6: '近畿', 7: '九州', 8: '中国', 9: '四国',
};
const shinkansenOperators = {
  637: 'JR北海道', 1: 'JR東日本', 6: 'JR東日本', 5: 'JR東日本', 3: 'JR東日本',
  624: 'JR東日本・JR西日本', 7: 'JR東海', 8: 'JR西日本', 410: 'JR九州', 640: 'JR九州',
};
const operatorColors = {
  JR北海道: '#238439', JR東日本: '#008759', JR東海: '#c06311',
  JR西日本: '#2066a3', JR四国: '#196f83', JR九州: '#ae3a46',
};
const yahooRegionCache = new Map();
const nationalCache = new Map();
const cacheFor = 45_000;
const jrLines = {
  tokaido: ['東海道線(豊橋～米原)', '東海道線'],
  chuo: ['中央線(名古屋～塩尻)', '中央線'],
  kansai: ['関西線(名古屋～亀山)', '関西線'],
  ...Object.fromEntries(additionalStatusRoutes.filter((route) => route.jrNames)
    .map(({ id, jrNames }) => [id, jrNames])),
};
const subwayLines = {
  higashiyama: ['H_LINE', 'HIG'],
  meijo: ['M_LINE', 'MEI'],
  meiko: ['M_LINE', 'MEI'],
  tsurumai: ['T_LINE', 'TSU'],
  sakuradori: ['S_LINE', 'SAK'],
  kamiiida: ['K_LINE', 'KAM'],
};
const yahooLines = {
  tokaido: '192/193',
  chuo: '201/201',
  kansai: '204/0',
  meitetsu: '208/0',
  higashiyama: '240/0',
  meijo: '241/0',
  meiko: '241/0',
  tsurumai: '242/0',
  sakuradori: '243/0',
  kamiiida: '400/0',
  aonami: '548/0',
  kintetsu: '230/0',
  ...Object.fromEntries(additionalStatusRoutes.map(({ id, yahooCode }) => [id, yahooCode])),
};
const meitetsuLines = {
  meitetsu: ['名古屋本線'],
  ...Object.fromEntries(additionalStatusRoutes.filter((route) => route.meitetsuNames)
    .map(({ id, meitetsuNames }) => [id, meitetsuNames])),
};
const toyotetsuLines = {
  'toyotetsu-atsumi': '渥美線',
  'toyotetsu-city': '市内線',
};
const statusLabels = {
  normal: '平常運転',
  delay: '遅延',
  suspended: '運転見合わせ',
  affected: '運行情報あり',
  unknown: '確認できません',
};
const statusRank = { unknown: -1, normal: 0, delay: 1, affected: 2, suspended: 3 };
const headers = { accept: 'application/json, text/html;q=0.9' };

const defaultSources = {
  ...Object.fromEntries(Object.entries(yahooLines).map(([id, code]) => [
    id, [yahooStatusUrl(code), 'Yahoo!路線情報'],
  ])),
  ...Object.fromEntries(Object.keys(jrLines).map((id) => [id, [`${jrBase}index.html`, 'JR東海']])),
  ...Object.fromEntries(Object.entries(subwayLines).map(([id, [, anchor]]) => [
    id, [`${subwayBase}rp/emergency/#${anchor}`, '名古屋市交通局'],
  ])),
  ...Object.fromEntries(Object.keys(meitetsuLines).map((id) => [id, [meitetsuUrl, '名古屋鉄道']])),
  ...Object.fromEntries(additionalStatusRoutes.filter(({ id }) => Object.hasOwn(toyotetsuLines, id))
    .map(({ id, statusUrl, operator }) => [id, [statusUrl, operator]])),
};

function statusRecord(status, [sourceUrl, sourceName], extras = {}) {
  return { status, label: statusLabels[status], sourceUrl, sourceName, ...extras };
}

function textOnly(value) {
  return typeof value === 'string'
    ? value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240)
    : '';
}

function timestamp(value, japaneseLocal = false) {
  if (!value) return null;
  if (japaneseLocal && typeof value !== 'string') return null;
  const date = new Date(japaneseLocal ? `${value.replace(' ', 'T')}+09:00` : value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

async function sourceResponse(url, timeout = 4500) {
  const response = await fetch(url, {
    headers,
    cache: 'no-store',
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`Status provider returned ${response.status}`);
  return response;
}

async function sourceJson(url) {
  const response = await sourceResponse(url);
  return response.json();
}

function classify(label) {
  if (/運転\s*見合[わ]?せ|運行停止|全区間運休/.test(label)) return 'suspended';
  if (/遅延|遅れ|一部運休/.test(label)) return 'delay';
  if (/(平常|通常)(運転|運行)/.test(label)) return 'normal';
  return 'affected';
}

function mostSignificant(incidents) {
  return incidents.sort((a, b) => statusRank[b.status] - statusRank[a.status]
    || (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
}

function incidentSummary(incidents) {
  const ordered = mostSignificant(incidents);
  const latest = ordered[0];
  if (!latest) return undefined;
  const detail = [...new Set(ordered.map((incident) => incident.detail).filter(Boolean))]
    .slice(0, 3).join(' / ').slice(0, 480);
  return { ...latest, detail };
}

function lineMatches(lines, names) {
  return Array.isArray(lines) && lines.some((line) => {
    if (line.lang !== 'ja' || typeof line.name !== 'string') return false;
    const name = line.name.replace(/（/g, '(').replace(/）/g, ')').replace(/〜/g, '～');
    return names.includes(name) || (names.length === 1 && name.split('(')[0] === names[0]);
  });
}

async function jrStatus() {
  const [response, service] = await Promise.all([
    sourceResponse(`${jrBase}data/trainInfo/json/unkou.json`),
    sourceJson(`${jrBase}data/hp_service_jotai_kanri.json`),
  ]);
  const feed = await response.json();
  if (service?.serviceJotai !== '0'
      || !['0', '1'].includes(feed?.check)
      || (feed.check === '1' && !Array.isArray(feed.events))) {
    throw new Error('JR Central data is unavailable');
  }
  const updatedAt = timestamp(response.headers.get('last-modified'));
  return Object.fromEntries(Object.entries(jrLines).map(([id, names]) => {
    const alerts = (feed.events ?? []).filter((event) => lineMatches(event.imp_line, names));
    const messages = (feed.message_info ?? []).filter((message) => lineMatches(message.trainline, names));
    const candidates = alerts.map((event, index) => {
      const statuses = (event.status ?? []).filter((item) => item.lang === 'ja' && item.name)
        .map((item) => ({ status: classify(item.name), label: textOnly(item.name) }));
      const result = mostSignificant(statuses)[0] ?? { status: 'affected' };
      const message = messages.length === alerts.length ? messages[index] : null;
      const notice = message?.delivery_msg?.find((item) => item.lang === 'ja');
      const detail = [textOnly(notice?.message), textOnly(event.recover_message)].filter(Boolean).join(' ');
      return { ...result, detail };
    });
    const result = incidentSummary(candidates) ?? { status: 'normal' };
    return [id, statusRecord(result.status, defaultSources[id], { ...result, updatedAt })];
  }));
}

async function subwayStatus() {
  const feed = await sourceJson(`${subwayBase}datas/latest_traffic.json`);
  if (!Array.isArray(feed)) throw new Error('Subway status records are unavailable');
  const icons = {
    N_T_ICO: 'normal',
    W_T_ICO: 'delay',
    C_T_ICO: 'affected',
    E_T_ICO: 'suspended',
  };
  const operatorStatus = (entry) => entry.icon_cd === 'N_T_ICO' && entry.traffic_title !== '平常運行'
    ? 'affected' : icons[entry.icon_cd];
  return Object.fromEntries(Object.entries(subwayLines).flatMap(([id, [code]]) => {
    const records = feed.filter((entry) => entry.rosen_id === code && Object.hasOwn(icons, entry.icon_cd))
      .map((record) => {
        const status = operatorStatus(record);
        const detail = status === 'normal' ? '' : [record.traffic_section, record.traffic_cause, record.traffic_message]
          .map(textOnly).filter(Boolean).join('・');
        return {
          status, label: textOnly(record.traffic_title) || statusLabels[status], detail,
          updatedAt: timestamp(record.create_datetime, true),
        };
      });
    const result = incidentSummary(records);
    return result ? [[id, statusRecord(result.status, defaultSources[id], result)]] : [];
  }));
}

async function meitetsuStatus() {
  const response = await sourceResponse(meitetsuUrl);
  const bytes = await response.arrayBuffer();
  let page = new TextDecoder().decode(bytes);
  if (!page.includes('列車運行情報')) page = new TextDecoder('shift_jis').decode(bytes);
  if (!page.includes('列車運行情報')) throw new Error('Meitetsu status page is unavailable');

  const published = page.match(/createDate\s*=\s*new Date\((\d{4}),\s*(\d{1,2})\s*-\s*1,\s*(\d{1,2}),\s*(\d{1,2}),\s*(\d{1,2})\)/);
  const [, year, month, day, hour, minute] = published ?? [];
  const updatedAt = published ? timestamp(
    `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T${hour.padStart(2, '0')}:${minute.padStart(2, '0')}:00`,
    true,
  ) : timestamp(response.headers.get('last-modified'));

  const alerts = [];
  let label = '';
  for (const [, heading, table] of page.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>|<table class="emTbl01">([\s\S]*?)<\/table>/g)) {
    if (heading !== undefined) {
      label = textOnly(heading);
      continue;
    }
    if (!/運転|運休|遅延|遅れ|運行/.test(label)) continue;
    const rows = Object.fromEntries([...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(([, row]) => [
      textOnly(row.match(/<th\b[^>]*>([\s\S]*?)<\/th>/)?.[1]).replace(/\s+/g, ''),
      row.match(/<td\b[^>]*>([\s\S]*?)<\/td>/)?.[1],
    ]));
    const affected = textOnly(rows['区間'] ?? rows['路線']);
    if (!affected) continue;
    const section = textOnly(rows['区間']);
    const reason = textOnly(rows['理由']?.match(/<span>([\s\S]*?)<\/span>/)?.[1] ?? rows['理由']);
    const resume = textOnly(rows['運転再開見込']);
    const detail = [section && `区間 ${section}`, reason, resume && `運転再開見込み ${resume}`]
      .filter(Boolean).join('。');
    alerts.push({ affected, label, status: classify(label), detail, updatedAt });
  }
  return Object.fromEntries(Object.entries(meitetsuLines).flatMap(([id, names]) => {
    const result = incidentSummary(alerts.filter(({ affected }) => names.some((name) => affected.includes(name)))
      .map(({ affected, ...incident }) => incident));
    return result ? [[id, statusRecord(result.status, defaultSources[id], result)]] : [];
  }));
}

async function toyotetsuStatus() {
  const response = await sourceResponse(toyotetsuUrl, 2300);
  const page = await response.text();
  const aside = page.match(/<aside class="unkou">([\s\S]*?)<\/aside>/)?.[1];
  if (!aside) return {};
  const statuses = Object.fromEntries([...aside.matchAll(/<li class="status_list_item">([\s\S]*?)<\/li>/g)]
    .map(([, item]) => [
      textOnly(item.match(/<p class="name">([\s\S]*?)<\/p>/)?.[1]),
      textOnly(item.match(/<p class="status">\s*<img\b[^>]*\balt="([^"]+)"/)?.[1]),
    ]));
  const records = await Promise.all(Object.entries(toyotetsuLines).map(async ([id, name]) => {
    const label = statuses[name];
    if (!label) return null;
    const status = classify(label);
    const source = defaultSources[id];
    if (status === 'normal') return [id, statusRecord(status, source, { label })];

    // An affected badge links to the operator's current line-specific advisory.
    const notice = await sourceResponse(source[0], 2300).then((result) => result.text()).catch(() => '');
    const article = notice.match(/<article class="post">([\s\S]*?)<\/article>/)?.[1];
    const title = textOnly(article?.match(/<h3 class="title">([\s\S]*?)<\/h3>/)?.[1]);
    const detail = textOnly(article?.match(/<div class="post_body">([\s\S]*?)<\/div>/)?.[1]);
    if (!article || /平常どおり/.test(title)) return [id, statusRecord(status, source, { label })];
    return [id, statusRecord(status, source, { label, detail: [title, detail].filter(Boolean).join('。') })];
  }));
  return Object.fromEntries(records.filter(Boolean));
}

function yahooDetail(item) {
  const stations = [...new Set([item.stationName1, item.stationName2].map(textOnly).filter(Boolean))];
  const cause = textOnly(item.causeName);
  const impact = textOnly(item.impactRange).replaceAll('[', '（').replaceAll(']', '）');
  const message = textOnly(item.message);
  const conditions = textOnly(item.situation) || ['運転変更', '運転区間変更', '一部列車に運休', '終日運休']
    .filter((term) => message.includes(term)).join('・');
  const details = [stations.length && `発生区間 ${stations.join('〜')}`, cause && `原因 ${cause}`,
    impact && `影響範囲 ${impact}`, conditions && `状況 ${conditions}`].filter(Boolean);
  return details.length ? details.join('・') : message;
}

async function yahooPage(path, timeout) {
  const response = await sourceResponse(new URL(path, yahooBase), timeout);
  const page = await response.text();
  const embedded = page.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)?.[1];
  if (!embedded) throw new Error('Yahoo! route records are unavailable');
  return JSON.parse(embedded).props?.pageProps;
}

function memoizedStatus(cache, key, load, lifetime = cacheFor) {
  const state = cache.get(key) ?? {};
  if (state.value && Date.now() < state.expires) return state.value;
  state.pending ??= Promise.resolve().then(() => load(state.value))
    .then((value) => {
      state.value = value;
      state.expires = Date.now() + (value.fetchedAt === null ? 10_000 : lifetime);
      return value;
    }).finally(() => { state.pending = undefined; });
  cache.set(key, state);
  return state.pending;
}

function yahooRegion(area) {
  return memoizedStatus(yahooRegionCache, area, async () => {
    const payload = await yahooPage(`diainfo/area/${area}`);
    if (String(payload?.areaId) !== area || !Array.isArray(payload.diainfoTrainFeatures)) {
      throw new Error('Yahoo! route data did not match the expected area');
    }
    const entries = [...payload.diainfoTrainFeatures.flat(), ...(payload.troubleRails ?? [])];
    const routes = new Map();
    for (const entry of entries) {
      const route = entry?.routeInfo?.property;
      if (route?.category !== 'train' || !textOnly(route.displayName)
          || !/^\d+$/.test(route.railCode) || !/^\d+$/.test(route.railRangeCode)) continue;
      const code = `${route.railCode}/${route.railRangeCode}`;
      const prior = routes.get(code);
      if (!prior || route.diainfo?.length) routes.set(code, route);
    }
    if (!routes.size) throw new Error('Yahoo! area roster was empty');
    return { routes, updatedAt: timestamp(payload.serverTimer) };
  });
}

function yahooRouteStatus(route, code, updatedAt) {
  const source = [yahooStatusUrl(code), 'Yahoo!路線情報'];
  if (route.diainfo != null && !Array.isArray(route.diainfo)) return statusRecord('unknown', source);
  const incidents = (route.diainfo ?? []).map((item) => {
    const label = textOnly(item.status);
    const status = classify(`${label} ${textOnly(item.situation)}`);
    return {
      status, label: label || statusLabels[status], detail: status === 'normal' ? '' : yahooDetail(item),
      updatedAt: timestamp(item.updateTimestamp) ?? timestamp(item.updateDate, true),
    };
  });
  const result = incidentSummary(incidents) ?? {
    status: updatedAt ? 'normal' : 'unknown', updatedAt,
  };
  return statusRecord(result.status, source, result);
}

async function yahooStatus() {
  const { routes, updatedAt } = await yahooRegion('5');
  return Object.fromEntries(Object.entries(yahooLines).flatMap(([id, code]) => {
    const route = routes.get(code);
    return route ? [[id, yahooRouteStatus(route, code, updatedAt)]] : [];
  }));
}

function nationalLine(code, name, operator, highSpeed = false) {
  return {
    id: `rail-${code.replace('/', '-')}`,
    name,
    operator,
    code: /^JR/.test(operator) ? 'JR' : '鉄道',
    color: highSpeed ? '#3266a6' : operatorColors[operator] ?? '#526d98',
    statusUrl: yahooStatusUrl(code),
  };
}

async function shinkansenStatus() {
  const payload = await yahooPage('diainfo');
  const entries = payload?.diainfoCheckParam?.expressDetails;
  if (!Array.isArray(entries) || !entries.length) throw new Error('Shinkansen roster was unavailable');
  const records = await Promise.all(entries.filter((entry) => /^\d+$/.test(entry.railCode) && textOnly(entry.railName))
    .map(async (entry) => {
      const code = `${entry.railCode}/0`;
      const line = nationalLine(code, textOnly(entry.railName), shinkansenOperators[entry.railCode] ?? '', true);
      const source = [line.statusUrl, 'Yahoo!路線情報'];
      const current = entry.diainfo;
      const updatedAt = timestamp(current?.updateDate, true);
      const condition = String(current?.serviceCondition);
      if (Number(current?.serviceStatus) !== 1 || !updatedAt) {
        return [line, statusRecord('unknown', source)];
      }
      if (condition === '0') return [line, statusRecord('normal', source, { updatedAt })];
      if (condition !== '1') return [line, statusRecord('unknown', source)];
      try {
        const detail = await yahooPage(`diainfo/${code}`, 2600);
        const route = detail?.diainfoTrainFeature?.routeInfo?.property;
        if (route?.railCode === entry.railCode && route.diainfo?.length) {
          return [line, yahooRouteStatus(route, code, updatedAt)];
        }
      } catch {
        // The all-Shinkansen source still confirms an active notice.
      }
      return [line, statusRecord('affected', source, { updatedAt })];
    }));
  if (!records.length) throw new Error('Shinkansen status records were unavailable');
  return records;
}

async function regionStatus(area) {
  const [{ routes, updatedAt }, curated] = await Promise.all([
    yahooRegion(area), area === '5' ? currentStatus() : undefined,
  ]);
  const officialByCode = new Map();
  if (curated) {
    for (const [id, code] of Object.entries(yahooLines)) {
      const record = curated.results[id];
      if (record && record.status !== 'unknown' && record.sourceName !== 'Yahoo!路線情報') officialByCode.set(code, record);
    }
  }
  return [...routes.entries()].map(([code, route]) => {
    const line = nationalLine(code, textOnly(route.displayName), textOnly(route.companyName));
    const result = officialByCode.get(code) ?? yahooRouteStatus(route, code, updatedAt);
    return [line, result];
  });
}

export function currentNationalStatus(areaId) {
  const area = { id: areaId, name: nationalAreas[areaId] };
  return memoizedStatus(nationalCache, areaId, async (last) => {
    try {
      const records = areaId === '1' ? await shinkansenStatus() : await regionStatus(areaId);
      return {
        area,
        fetchedAt: new Date().toISOString(),
        lines: records.map(([line]) => line),
        results: Object.fromEntries(records.map(([line, result]) => [line.id, result])),
      };
    } catch {
      const lines = last?.lines ?? [];
      const results = Object.fromEntries(lines.map((line) => [
        line.id, statusRecord('unknown', [line.statusUrl, 'Yahoo!路線情報']),
      ]));
      return { area, fetchedAt: null, lines, results };
    }
  }, 30_000);
}

let statusCache;
let pendingStatus;

async function collectStatus() {
  const responses = await Promise.allSettled([yahooStatus(), jrStatus(), subwayStatus(), meitetsuStatus(), toyotetsuStatus()]);
  const results = Object.fromEntries(Object.entries(defaultSources).map(([id, source]) => [
    id, statusRecord('unknown', source),
  ]));
  for (const response of responses) {
    if (response.status !== 'fulfilled') continue;
    for (const [id, record] of Object.entries(response.value)) {
      const prior = results[id];
      if (record.status === prior.status && prior.detail && !record.detail) continue;
      results[id] = record;
    }
  }
  const fetchedAt = new Date().toISOString();
  statusCache = { fetchedAt, results };
  return statusCache;
}

export function currentStatus() {
  if (statusCache && Date.now() - Date.parse(statusCache.fetchedAt) < cacheFor) return statusCache;
  pendingStatus ??= collectStatus().finally(() => { pendingStatus = undefined; });
  return pendingStatus;
}

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function send(response, status, type, body, head = false, cache = 'no-store') {
  response.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(head ? undefined : body);
}

const server = http.createServer(async (request, response) => {
  const head = request.method === 'HEAD';
  if (request.method !== 'GET' && !head) {
    response.setHeader('Allow', 'GET, HEAD');
    send(response, 405, 'text/plain; charset=utf-8', 'Method not allowed');
    return;
  }
  try {
    const url = new URL(request.url, 'http://localhost');
    const pathname = url.pathname;
    if (pathname === '/download/mango-rnv.html') {
      const body = await readFile(new URL('./download/mango-rnv.html', import.meta.url));
      response.setHeader('Content-Disposition', 'attachment; filename="mango-rnv.html"');
      response.setHeader('Content-Length', body.length);
      send(response, 200, types['.html'], body, head);
      return;
    }
    if (pathname === '/api/status') {
      const data = await currentStatus();
      send(response, 200, 'application/json; charset=utf-8', JSON.stringify(data), head);
      return;
    }
    if (pathname === '/api/national-status') {
      const area = url.searchParams.get('area') ?? '5';
      if (!Object.hasOwn(nationalAreas, area)) {
        send(response, 400, types['.json'], JSON.stringify({ error: 'Invalid railway area' }), head);
        return;
      }
      const data = await currentNationalStatus(area);
      send(response, 200, types['.json'], JSON.stringify(data), head);
      return;
    }
    const filePath = pathname === '/' ? '/index.html' : pathname;
    const type = types[extname(filePath)];
    if (!type || !/^\/(?:assets\/)?[\w.-]+$/.test(filePath)) {
      send(response, 404, 'text/plain; charset=utf-8', 'Not found', head);
      return;
    }
    const body = await readFile(new URL(`.${filePath}`, import.meta.url));
    const cache = filePath.startsWith('/assets/') ? 'public, max-age=3600' : 'no-cache';
    send(response, 200, type, body, head, cache);
  } catch (error) {
    if (error.code === 'ENOENT') {
      send(response, 404, 'text/plain; charset=utf-8', 'Not found', head);
      return;
    }
    console.error(error);
    send(response, 500, 'text/plain; charset=utf-8', 'Server error', head);
  }
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => console.log(`Rail Navi listening on 0.0.0.0:${port}`));
}
