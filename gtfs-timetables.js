import gtfsFeeds from "./gtfs-data.js";
import cityFeeds from "./rail-city-data.js";

const feeds = [...gtfsFeeds, ...cityFeeds];
export const gtfsTimetableSources = feeds.flatMap(({ source }) => source.officialUrl
  ? [source, { label: source.officialLabel ?? `${source.label}・事業者公式サイト`, url: source.officialUrl }]
  : [source]);

const timetablesByStation = new Map();
for (const feed of feeds) {
  for (const [stationId, stationRoutes] of Object.entries(feed.stations)) {
    if (!timetablesByStation.has(stationId)) timetablesByStation.set(stationId, new Map());
    const routes = timetablesByStation.get(stationId);
    for (const [routeId, directions] of Object.entries(stationRoutes)) {
      if (!routes.has(routeId)) routes.set(routeId, { feed, directions });
    }
  }
}

export function findGtfsTimetable(stationId, routeId) {
  return timetablesByStation.get(stationId)?.get(routeId);
}

export function hasGtfsService(stationId, routeId, date) {
  const timetable = findGtfsTimetable(stationId, routeId);
  if (!timetable) return false;
  const { feed, directions } = timetable;
  if ((feed.validFrom && date < feed.validFrom) || (feed.validThrough && date > feed.validThrough)
    || feed.unavailableDates?.includes(date)) return false;
  const dated = feed.dayPatterns?.[date];
  const patternsForDate = dated === undefined ? Object.values(feed.weeklyPatterns ?? {}) : [dated];
  return directions.some(([, patterns]) => patternsForDate.some((pattern) => !!patterns[pattern]?.length));
}

function decodeDeparture(value, destinations) {
  const minute = Math.floor(value / destinations.length);
  const hours = String(Math.floor(minute / 60)).padStart(2, "0");
  const minutes = String(minute % 60).padStart(2, "0");
  return { time: `${hours}:${minutes}`, destination: destinations[value % destinations.length] };
}

function addScheduleGetters(target, index, schedule) {
  for (const [kind, pattern] of Object.entries(index)) {
    Object.defineProperty(target, kind, { enumerable: true, get: () => schedule(pattern) });
  }
}

function decodeDirection(feed, [label, patterns]) {
  const decoded = new Map();
  const schedule = (pattern) => {
    if (!decoded.has(pattern)) {
      decoded.set(pattern, (patterns[pattern] ?? []).map((value) => decodeDeparture(value, feed.destinations)));
    }
    return decoded.get(pattern);
  };
  const direction = {
    label,
    sourceLabel: feed.source.label,
    sourceUrl: feed.source.url,
    operatorUrl: feed.source.officialUrl,
    licenseUrl: feed.source.licenseUrl,
    validFrom: feed.validFrom,
    validThrough: feed.validThrough,
    weekendOverrides: feed.weekendOverrides,
    dayOverrides: feed.unavailableDates?.length
      ? Object.fromEntries(feed.unavailableDates.map((date) => [date, "unavailable"])) : undefined,
  };
  if (feed.dayPatterns) {
    direction.dateDepartures = {};
    addScheduleGetters(direction.dateDepartures, feed.dayPatterns, schedule);
  }
  if (feed.weeklyPatterns) addScheduleGetters(direction, feed.weeklyPatterns, schedule);
  return direction;
}

export function gtfsDirections(timetable) {
  const { feed, directions } = timetable;
  return timetable.decoded ??= directions.map((record) => decodeDirection(feed, record));
}
