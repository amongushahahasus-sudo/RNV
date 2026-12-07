const jrStatusUrl = 'https://traininfo.jr-central.co.jp/zairaisen/index.html';
const meitetsuStatusUrl = 'https://top.meitetsu.co.jp/em/';
const kintetsuStatusUrl = 'https://www.kintetsu.jp/unkou/unkou.html';

export function yahooStatusUrl(routeCode) {
  return `https://transit.yahoo.co.jp/diainfo/${routeCode}`;
}

function jrRoute(id, name, code, color, yahooCode, jrNames) {
  return {
    id, name, code, color, operator: 'JR東海', yahooCode,
    statusUrl: jrStatusUrl, jrNames,
  };
}

function meitetsuRoute(id, name, code, yahooCode, meitetsuNames) {
  return {
    id, name, code, color: '#c63344', operator: '名古屋鉄道', yahooCode,
    statusUrl: meitetsuStatusUrl, meitetsuNames,
  };
}

function regionalRoute(id, name, code, color, operator, yahooCode, statusUrl = yahooStatusUrl(yahooCode)) {
  return { id, name, code, color, operator, statusUrl, yahooCode };
}

export const additionalStatusRoutes = [
  jrRoute('tokaido-east', '東海道本線（熱海〜豊橋）', 'CA', '#d56c13', '192/192', ['東海道線(熱海～豊橋)', '東海道線']),
  jrRoute('takayama', '高山本線（岐阜〜猪谷）', 'CG', '#a61e2b', '200/0', ['高山線']),
  jrRoute('taketoyo', '武豊線', 'CE', '#76432c', '199/0', ['武豊線']),
  jrRoute('iida', '飯田線', 'CD', '#4779be', '197/0', ['飯田線']),
  jrRoute('taita', '太多線', 'CI', '#837921', '203/0', ['太多線']),
  jrRoute('kisei', '紀勢本線（亀山〜新宮）', 'JR', '#636f7d', '205/0', ['紀勢線']),
  jrRoute('gotemba', '御殿場線', 'CB', '#3d733d', '195/0', ['御殿場線']),
  jrRoute('minobu', '身延線', 'CC', '#6b3174', '196/0', ['身延線']),
  jrRoute('sangu', '参宮線', 'JR', '#636f7d', '206/0', ['参宮線']),
  jrRoute('meisho', '名松線', 'JR', '#636f7d', '207/0', ['名松線']),
  meitetsuRoute('meitetsu-inuyama', '名鉄犬山線', 'IY', '220/0', ['犬山線']),
  meitetsuRoute('meitetsu-airport', '名鉄常滑線・空港線', 'TA', '213/0', ['常滑線', '空港線']),
  meitetsuRoute('meitetsu-kowa', '名鉄河和線・知多新線', 'KC', '215/0', ['河和線', '知多新線']),
  meitetsuRoute('meitetsu-seto', '名鉄瀬戸線', 'ST', '217/0', ['瀬戸線']),
  meitetsuRoute('meitetsu-hiromi', '名鉄広見線', 'HM', '221/0', ['広見線']),
  meitetsuRoute('meitetsu-mikawa', '名鉄三河線', 'MY', '210/0', ['三河線']),
  meitetsuRoute('meitetsu-toyota', '名鉄豊田線', 'TT', '211/0', ['豊田線']),
  regionalRoute('linimo', 'リニモ', 'L', '#286d9f', '愛知高速交通', '408/0'),
  regionalRoute('aichi-loop', '愛知環状鉄道線', '愛環', '#2176a7', '愛知環状鉄道', '259/0'),
  regionalRoute('toyotetsu-atsumi', '豊橋鉄道渥美線', '渥美', '#aa3b52', '豊橋鉄道', '250/0', 'https://www.toyotetsu.com/unkou/atsumisen.html'),
  regionalRoute('toyotetsu-city', '豊橋鉄道市内線', '市内', '#a35b25', '豊橋鉄道', '251/0', 'https://www.toyotetsu.com/unkou/shinaisen.html'),
  regionalRoute('ise', '伊勢鉄道線', '伊勢', '#277c96', '伊勢鉄道', '260/0'),
  regionalRoute('yoro', '養老鉄道線', '養老', '#824273', '養老鉄道', '563/0'),
  regionalRoute('akechi', '明知鉄道線', '明知', '#855c3b', '明知鉄道', '257/0', 'https://www.aketetsu.co.jp/'),
  regionalRoute('shizutetsu', '静岡鉄道線', 'S', '#1f6eab', '静岡鉄道', '246/0'),
  regionalRoute('entetsu', '遠州鉄道線', 'ET', '#c33643', '遠州鉄道', '249/0'),
  regionalRoute('shinano', 'しなの鉄道線', 'SR', '#a2475b', 'しなの鉄道', '580/0'),
  regionalRoute('ainokaze', 'あいの風とやま鉄道線', 'あい', '#237787', 'あいの風とやま鉄道', '631/0'),
  regionalRoute('ir-ishikawa', 'IRいしかわ鉄道線', 'IR', '#2864a5', 'IRいしかわ鉄道', '632/0'),
  regionalRoute('hapiline', 'ハピラインふくい線', 'HF', '#a54671', 'ハピラインふくい', '643/0'),
  regionalRoute('hokuriku', '北陸本線', 'JR', '#456fa4', 'JR西日本', '481/0'),
  regionalRoute('kintetsu-yamada', '近鉄山田線・鳥羽線・志摩線', 'M', '#3478b4', '近畿日本鉄道', '237/0', kintetsuStatusUrl),
  regionalRoute('kintetsu-suzuka', '近鉄鈴鹿線', 'L', '#3478b4', '近畿日本鉄道', '231/0', kintetsuStatusUrl),
  regionalRoute('kintetsu-yunoyama', '近鉄湯の山線', 'K', '#3478b4', '近畿日本鉄道', '233/0', kintetsuStatusUrl),
];

export const additionalStatusLines = additionalStatusRoutes.map(
  ({ id, name, code, color, operator, statusUrl }) => ({ id, name, code, color, operator, statusUrl }),
);
