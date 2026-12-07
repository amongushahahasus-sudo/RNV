import { akechiStations } from "./akechi-data.js";
import { aonamiStations } from "./aonami-data.js";
import { gtfsTimetableSources } from "./gtfs-timetables.js";
import { jrSource, jrStations } from "./jr-data.js";
import { kintetsuStations } from "./kintetsu-data.js";
import { meitetsuStations } from "./meitetsu-data.js";
import { extraLines as toeiLines, extraStations as toeiStations } from "./national-timetable-a.js";
import { extraLines as yuiLines, extraStations as yuiStations } from "./national-timetable-b.js";
import { shinkansenLines as centralShinkansenLines, shinkansenSource as centralShinkansenSource, shinkansenStations as centralShinkansenStations } from "./shinkansen-central.js";
import { shinkansenLines as eastShinkansenLines, shinkansenSource as eastShinkansenSource, shinkansenStations as eastShinkansenStations } from "./shinkansen-east.js";
import { shinkansenLines as hokkaidoShinkansenLines, shinkansenSource as hokkaidoShinkansenSource, shinkansenStations as hokkaidoShinkansenStations } from "./shinkansen-hokkaido.js";
import { shinkansenLines as westShinkansenLines, shinkansenStations as westShinkansenStations } from "./shinkansen-west.js";
import { additionalStatusLines } from "./status-lines.js";
import { buildSubwayStations } from "./subway-data.js";
import { buildToyotetsuStations } from "./toyotetsu-data.js";

const jrStatus = "https://traininfo.jr-central.co.jp/zairaisen/index.html";
const subwayStatus = "https://www.kotsu.city.nagoya.jp/rp/emergency/";
const subwayOperator = "名古屋市交通局";
const toyotetsuTimetable = {
  label: "豊橋鉄道株式会社・公共交通オープンデータ（加工）",
  url: "https://bus-viewer.jp/toyotetsu/view/opendataToyotetsu.html",
};

export const sources = {
  reference: "https://transit.yahoo.co.jp/diainfo/area/5",
  timetable: "https://data.bodik.jp/dataset/231002_7107070000_subway-timetable",
  timetableLabel: "名古屋市交通局・地下鉄駅別ポケット時刻表（加工）",
  license: "https://creativecommons.org/licenses/by/4.0/deed.ja",
  additionalTimetables: [
    toyotetsuTimetable,
    { label: "豊橋鉄道 公式サイト", url: "https://www.toyotetsu.com/" },
    {
      label: "明知鉄道・GTFSデータリポジトリ（加工）",
      url: "https://gtfs-data.jp/search?agencyId=aketetsu&feedId=akechirailway",
    },
    jrSource,
    { label: "名古屋鉄道 公式路線別時刻表", url: "https://www.meitetsu.co.jp/train/timetable/" },
    { label: "あおなみ線 公式時刻表", url: "https://www.aonamiline.co.jp/train" },
    { label: "あおなみ線 臨時列車の時刻表", url: "https://www.aonamiline.co.jp/extra-train" },
    { label: "近鉄名古屋駅 公式時刻表", url: "https://www.kintetsu.co.jp/railway/Dia/pdf/260314/1704801.pdf" },
    { label: "東京都交通局 鉄道関連情報（オープンデータ）", url: "https://ckan.odpt.org/dataset/train-toei" },
    { label: "ゆいレール OTTOP（オープンデータ）", url: "https://www.ottop.org/gtfs-opendata" },
    centralShinkansenSource,
    eastShinkansenSource,
    hokkaidoShinkansenSource,
    { label: "JR九州 駅別時刻表", url: "https://www.jrkyushu-timetable.jp/" },
    ...gtfsTimetableSources,
  ],
};

export const localStatusLines = [
  { id: "tokaido", name: "東海道本線", code: "CA", color: "#d56c13", operator: "JR東海", statusUrl: jrStatus },
  { id: "chuo", name: "中央本線", code: "CF", color: "#236caa", operator: "JR東海", statusUrl: jrStatus },
  { id: "kansai", name: "関西本線", code: "CJ", color: "#2ba664", operator: "JR東海", statusUrl: jrStatus },
  { id: "meitetsu", name: "名鉄名古屋本線", code: "NH", color: "#c63344", operator: "名古屋鉄道", statusUrl: "https://top.meitetsu.co.jp/em/" },
  { id: "higashiyama", name: "東山線", code: "H", color: "#d1980a", operator: subwayOperator, statusUrl: `${subwayStatus}#HIG` },
  { id: "meijo", name: "名城線", code: "M", color: "#8e55bc", operator: subwayOperator, statusUrl: `${subwayStatus}#MEI` },
  { id: "meiko", name: "名港線", code: "E", color: "#a471c5", operator: subwayOperator, statusUrl: `${subwayStatus}#MEI` },
  { id: "tsurumai", name: "鶴舞線", code: "T", color: "#2385c2", operator: subwayOperator, statusUrl: `${subwayStatus}#TSU` },
  { id: "sakuradori", name: "桜通線", code: "S", color: "#d33953", operator: subwayOperator, statusUrl: `${subwayStatus}#SAK` },
  { id: "kamiiida", name: "上飯田線", code: "K", color: "#c95492", operator: subwayOperator, statusUrl: `${subwayStatus}#KAM` },
  { id: "aonami", name: "あおなみ線", code: "AN", color: "#2671bb", operator: "名古屋臨海高速鉄道", statusUrl: "https://www.aonamiline.co.jp/railinfo" },
  { id: "kintetsu", name: "近鉄名古屋線", code: "E", color: "#2574bf", operator: "近畿日本鉄道", statusUrl: "https://www.kintetsu.jp/unkou/unkou.html" },
  ...additionalStatusLines,
];

export const lines = [...localStatusLines, ...toeiLines, ...yuiLines,
  ...centralShinkansenLines, ...eastShinkansenLines, ...hokkaidoShinkansenLines, ...westShinkansenLines];

// The first value in each row is the service-day hour. A suffix on a minute
// identifies a destination other than the direction's usual terminus.
function direction({ destination, destinationCodes, ...details }, weekdayRows, weekendRows) {
  const departures = (rows) => rows.flatMap((row) => {
    const [hour, ...minutes] = row.split(" ");
    return minutes.map((minute) => ({
      time: `${hour}:${minute.slice(0, 2)}`,
      service: "普通",
      destination: destinationCodes[minute.slice(2)] ?? destination,
    }));
  });

  return {
    ...details,
    weekday: departures(weekdayRows),
    weekend: departures(weekendRows),
  };
}

function mergeStations(...stationLists) {
  const stationsById = new Map();
  for (const station of stationLists.flat()) {
    const current = stationsById.get(station.id);
    if (!current) {
      stationsById.set(station.id, station);
      continue;
    }
    stationsById.set(station.id, {
      ...station,
      ...current,
      aliases: [...new Set([...(current.aliases ?? []), ...(station.aliases ?? [])])],
      lines: [...current.lines, ...station.lines],
    });
  }
  return [...stationsById.values()];
}

export const stations = mergeStations(
  buildSubwayStations(direction),
  buildToyotetsuStations(direction, {
    sourceLabel: toyotetsuTimetable.label,
    sourceUrl: toyotetsuTimetable.url,
  }),
  akechiStations,
  jrStations,
  aonamiStations,
  meitetsuStations,
  kintetsuStations,
  toeiStations,
  yuiStations,
  centralShinkansenStations,
  eastShinkansenStations,
  hokkaidoShinkansenStations,
  westShinkansenStations,
);
