// Regular departure facts from Nanae's December 2026 public transport guide.
// Date-specific changes use JR Hokkaido's winter and year-end announcements.
const operator = "JR北海道";
const lineId = "shinkansen-hokkaido";
const lineName = "北海道新幹線";
const guideUrl = "https://www.town.nanae.hokkaido.jp/hotnews/files/00017200/00017299/20261130163923.pdf";
const yearEndUrl = "https://www.jrhokkaido.co.jp/CM/Info/press/pdf/20261022_KO_seikan260.pdf";
const winterUrl = "https://www.jrhokkaido.co.jp/travel/sl/pdf/20261022_newsrelease.pdf";
const timetableRoot = "https://timetables.jreast.co.jp/2612/timetable-v/";
const validFrom = "2026-12-01";
const validThrough = "2027-01-04";

export const shinkansenSource = { label: "七飯町・公共交通ガイド（北海道新幹線）", url: guideUrl };

export const shinkansenLines = [{
  id: lineId,
  name: lineName,
  code: "新幹線",
  color: "#18754a",
  operator,
  statusUrl: "https://www3.jrhokkaido.co.jp/webunkou/",
}];

// Northbound stop columns are 新青森, 奥津軽いまべつ, 木古内.
const northbound = [
  ["はやて91号", "06:33", "06:49", "07:23"],
  ["はやて93号", "07:56", "08:12", "08:46"],
  ["はやぶさ95号", "09:04", "", ""],
  ["はやぶさ1号", "09:51", "10:07", "10:41"],
  ["はやぶさ5号", "11:18", "", ""],
  ["はやぶさ11号", "12:36", "", ""],
  ["はやぶさ17号", "13:59", "14:15", "14:49"],
  ["はやぶさ23号", "15:31", "", "16:18"],
  ["はやぶさ25号", "16:45", "17:01", "17:35"],
  ["はやぶさ27号", "17:32", "", ""],
  ["はやぶさ31号", "18:41", "18:58", "19:31"],
  ["はやぶさ35号", "20:42", "20:58", "21:32"],
  ["はやぶさ39号", "22:32", "", ""],
];

// Southbound stop columns are 新函館北斗, 木古内, 奥津軽いまべつ.
const southbound = [
  ["はやぶさ10号", "東京", "06:39", "06:52", "07:26"],
  ["はやぶさ12号", "東京", "07:38", "", ""],
  ["はやぶさ16号", "東京", "09:35", "09:48", "10:22"],
  ["はやぶさ18号", "東京", "10:53", "", ""],
  ["はやぶさ24号", "東京", "12:48", "13:01", "13:35"],
  ["はやぶさ28号", "東京", "13:39", "", ""],
  ["はやぶさ32号", "東京", "14:48", "15:01", "15:35"],
  ["はやぶさ36号", "東京", "16:20", "16:33", ""],
  ["はやぶさ40号", "東京", "17:26", "", ""],
  ["はやぶさ44号", "東京", "18:40", "18:53", "19:27"],
  ["はやぶさ96号", "仙台", "19:41", "", ""],
  ["はやて98号", "盛岡", "20:43", "20:56", "21:30"],
  ["はやて100号", "新青森", "21:57", "22:10", "22:44"],
];

const decemberExtraNorth = [
  ["はやぶさ53号", "10:17", "", "11:04"],
  ["はやぶさ7号", "11:53", "", "12:40"],
];

const northEarlyChanges = {
  "はやて91号": ["06:39", "06:55", "07:23"],
  "はやて93号": ["07:56", "08:12", "08:40"],
  "はやぶさ1号": ["09:51", "10:07", "10:35"],
};

const southEarlyChanges = {
  "はやぶさ10号": ["東京", "06:45", "06:58", "07:26"],
  "はやぶさ12号": ["東京", "07:44", "", ""],
  "はやぶさ16号": ["東京", "09:41", "09:54", "10:22"],
  "はやぶさ18号": ["東京", "10:59", "", ""],
};

function changedDepartures(rows, changes) {
  return rows.map(([service, ...times]) => [service, ...(changes[service] ?? times)]);
}

const northDecember = [...northbound, ...decemberExtraNorth];
const northDecember30 = [...changedDepartures(northbound, northEarlyChanges),
  ["はやぶさ53号", "10:17", "", "10:58"], decemberExtraNorth[1]];
const northYearEnd = changedDepartures(northbound, {
  ...northEarlyChanges,
  "はやぶさ17号": ["13:59", "14:15", "14:43"],
});
const southDecember30 = changedDepartures(southbound, southEarlyChanges);
const southYearEnd = changedDepartures(southbound, {
  ...southEarlyChanges,
  "はやぶさ24号": ["東京", "12:54", "13:07", "13:35"],
  "はやぶさ28号": ["東京", "13:45", "", ""],
  "はやぶさ32号": ["東京", "14:54", "15:07", "15:35"],
});
const southJanuary = [...southYearEnd,
  ["はやぶさ60号", "東京", "14:24", "", ""],
  ["はやぶさ34号", "東京", "15:39", "", ""],
];

const northDates = {
  "2026-12-26": northDecember,
  "2026-12-27": northDecember,
  "2026-12-28": northDecember,
  "2026-12-29": northDecember,
  "2026-12-30": northDecember30,
  "2026-12-31": northYearEnd,
  "2027-01-01": northYearEnd,
  "2027-01-02": northYearEnd,
  "2027-01-03": northYearEnd,
  "2027-01-04": northYearEnd,
};

const southDates = {
  "2026-12-30": southDecember30,
  "2026-12-31": southYearEnd,
  "2027-01-01": southYearEnd,
  "2027-01-02": southJanuary,
  "2027-01-03": southJanuary,
  "2027-01-04": southJanuary,
};

function direction(label, stop, north) {
  const regular = north ? northbound : southbound;
  const dated = north ? northDates : southDates;
  const departures = (rows) => rows.flatMap(([service, ...columns]) => {
    const destination = north ? "新函館北斗" : columns[0];
    const time = columns[north ? stop : stop + 1];
    return time ? [{ time, service, destination }] : [];
  }).sort((first, second) => first.time.localeCompare(second.time));
  const schedule = departures(regular);
  const dateDepartures = Object.fromEntries(Object.entries(dated).map(([date, rows]) => [date, departures(rows)]));
  const dateOfficialUrls = Object.fromEntries(Object.keys(dated).map((date) => {
    const url = date < "2026-12-30" ? `${winterUrl}#page=3` : `${yearEndUrl}#page=${date === "2026-12-30" ? 3 : 4}`;
    return [date, url];
  }));
  return {
    label,
    officialUrl: `${timetableRoot}${north ? "003d2.html" : "003u2.html"}`,
    sourceLabel: shinkansenSource.label,
    sourceUrl: `${guideUrl}#page=${north ? 3 : 2}`,
    revision: "2026-03-14",
    validFrom,
    validThrough,
    weekday: schedule,
    weekend: schedule,
    dateDepartures,
    dateOfficialUrls,
    note: "定期列車と確認できた年末年始の臨時列車を掲載しています。変更や追加運転は公式案内をご確認ください。",
  };
}

const towardHokkaido = "新函館北斗方面";
const towardHonshu = "新青森・仙台・東京方面";
const line = (...directions) => [{ id: lineId, label: lineName, directions }];

export const shinkansenStations = [
  {
    id: "shinkansen-shin-aomori", name: "新青森", kana: "しんあおもり", roman: "Shin-Aomori",
    lines: line(direction(towardHokkaido, 0, true)),
  },
  {
    id: "shinkansen-okutsugaru-imabetsu", name: "奥津軽いまべつ", kana: "おくつがるいまべつ", roman: "Okutsugaru-Imabetsu",
    lines: line(direction(towardHokkaido, 1, true), direction(towardHonshu, 2, false)),
  },
  {
    id: "shinkansen-kikonai", name: "木古内", kana: "きこない", roman: "Kikonai",
    lines: line(direction(towardHokkaido, 2, true), direction(towardHonshu, 1, false)),
  },
  {
    id: "shinkansen-shin-hakodate-hokuto", name: "新函館北斗", kana: "しんはこだてほくと", roman: "Shin-Hakodate-Hokuto",
    lines: line(direction(towardHonshu, 0, false)),
  },
];
