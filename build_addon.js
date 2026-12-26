// 게임 애드온(addon/ForeverHerb)의 자료 파일을 만든다.
//   node build_addon.js          좌표(Data.lua)와 화살표 그림까지 모두
//   node build_addon.js prices   시세(Prices.lua)만 새로
const fs = require('fs');
const path = require('path');
global.window = {};
require('./data.js'); require('./ore.js');
const { route } = require('./route.js');
const H = window.HERB_DATA, O = window.ORE_DATA;
const OUT = path.join(__dirname, 'addon', 'ForeverHerb');
const PRICES = 'https://loodatools.com/wow-ah/data/forever-kr.json';

// model.js와 같은 가정: 함께 나오는 재료와 희귀 재료의 채집 1회당 기대 수량
const LOTUS = 13468, BONUS_LOTUS = 0.02, PER_NODE = 4;
const EXTRAS = { mageroyal: [[2452, 0.4]], briarthorn: [[2452, 0.8]], 'purple-lotus': [[8153, 0.192]] };
const RARE = [
  [249399, 0.06, ['earthroot', 'mageroyal', 'briarthorn', 'stranglekelp', 'bruiseweed', 'wild-steelbloom', 'kingsblood']],
  [249424, 0.08, ['liferoot', 'fadeleaf', 'goldthorn', 'khadgars-whisker', 'wintersbite', 'firebloom', 'purple-lotus']],
  [249274, 0.13, ['arthas-tears', 'sungrass', 'blindweed', 'ghost-mushroom', 'gromsblood', 'golden-sansam', 'dreamfoil', 'mountain-silversage', 'plaguebloom', 'icecap']],
];
const NAMES = { 2452: '토끼엉겅퀴풀', 8153: '야생덩굴', 249399: '주름진 이끼', 249424: '장미갓', 249274: '가시덩굴' };

const items = []; // 루아에서 쓰는 번호는 1부터
const at = {};
for (const [slug, h] of Object.entries(H.herbs)) {
  const extra = [...(EXTRAS[slug] || []), ...RARE.filter((r) => r[2].includes(slug)).map((r) => [r[0], r[1]]), ...(h.bonusLotus ? [[LOTUS, BONUS_LOTUS]] : [])];
  at['h:' + slug] = items.push({ kind: 'herb', ...h, per: slug === 'black-lotus' ? 1 : PER_NODE, extra, water: slug === 'stranglekelp' });
}
for (const [slug, h] of Object.entries(O.herbs)) at['o:' + slug] = items.push({ kind: 'ore', ...h });

const q = (s) => JSON.stringify(s);
function data() {
  let s = `-- build_addon.js가 만든 파일입니다. 직접 고치지 마세요. 좌표 자료: ${H.fetched}\nlocal _, ns = ...\n\nns.ITEMS = {\n`;
  for (const h of items) {
    s += `\t{ kind = ${q(h.kind)}, id = ${h.id}, name = ${q(h.name)}, skill = ${h.skill}, respawn = ${h.respawn}, per = ${h.per}`
      + (h.water ? ', water = true' : '') + `, extra = { ${h.extra.map(([id, n]) => `{ ${id}, ${n} }`).join(', ')} } },\n`;
  }
  s += '}\n\n-- up: 동시에 나와 있는 개수. pins: 모두 도는 짧은 동선 순서의 "번호 x y"(좌표는 1만분율)\nns.ZONES = {\n';
  const d = (a, b) => Math.hypot(a[1] - b[1], (a[2] - b[2]) * 2 / 3);
  let count = 0;
  for (const slug of new Set([...Object.keys(H.zones), ...Object.keys(O.zones)])) {
    const pins = [], up = [], zone = H.zones[slug] || O.zones[slug];
    for (const [tag, z] of [['h:', H.zones[slug]], ['o:', O.zones[slug]]]) {
      for (const [k, v] of Object.entries(z?.herbs || {})) {
        const i = at[tag + k];
        up.push(`[${i}] = ${v.up}`);
        for (const [x, y] of v.pins) pins.push([i, Math.round(x * 100), Math.round(y * 100)]);
      }
    }
    count += pins.length;
    s += `\t[${zone.img.match(/(\d+)\.webp/)[1]}] = { name = ${q(zone.name)}, up = { ${up.join(', ')} },\n\t\tpins = "${route(pins, d, 60).map((p) => p.join(' ')).join(';')}" },\n`;
  }
  fs.writeFileSync(path.join(OUT, 'Data.lua'), s + '}\n');
  console.log('자리', count);
}

async function prices() {
  const j = await (await fetch(PRICES)).json();
  const ids = [...new Set(items.flatMap((h) => [h.id, ...h.extra.map((e) => e[0])]))];
  const when = new Date(j.meta.updated ?? j.meta.generated ?? j.meta.scanned ?? j.meta.time ?? NaN);
  if (isNaN(when)) throw new Error('시세 시각을 읽지 못했습니다: ' + JSON.stringify(j.meta).slice(0, 300));
  const stamp = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(when);
  let s = `-- build_addon.js가 만든 파일입니다. 한국 경매장 최저가(동 단위), 출처 loodatools.com\nlocal _, ns = ...\n\nns.PRICE_DATE = ${q(stamp)}\nns.PRICES = {\n`;
  for (const [side, name] of [['alliance', 'Alliance'], ['horde', 'Horde']]) {
    const f = j.factions[side], have = ids.filter((id) => f[id]?.[0] > 0);
    s += `\t${name} = { ${have.map((id) => `[${id}] = ${f[id][0]}`).join(', ')} },\n`;
    console.log(name, have.length + '/' + ids.length, '시세 없음:', ids.filter((id) => !have.includes(id)).join(' ') || '-');
  }
  const ko = Object.fromEntries(ids.map((id) => [id, items.find((h) => h.id === id)?.name || NAMES[id] || H.ko?.[id]]).filter((e) => e[1]));
  s += `}\nns.NAMES = { ${Object.entries(ko).map(([id, n]) => `[${id}] = ${q(n)}`).join(', ')} }\n`;
  fs.writeFileSync(path.join(OUT, 'Prices.lua'), s);
  console.log('시세 시각', stamp);
}

// 32비트 TGA. inside(x, y)는 -1~1 좌표(위가 +)의 [밝기 0~1] 또는 null
function tga(file, size, inside) {
  const b = Buffer.alloc(18 + size * size * 4), N = 4;
  b[2] = 2; b.writeUInt16LE(size, 12); b.writeUInt16LE(size, 14); b[16] = 32; b[17] = 8;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let a = 0, v = 0;
    for (let i = 0; i < N * N; i++) {
      const c = inside((x + ((i % N) + 0.5) / N) / size * 2 - 1, (y + (Math.floor(i / N) + 0.5) / N) / size * 2 - 1);
      if (c !== null) { a++; v += c; }
    }
    const p = 18 + (y * size + x) * 4, l = a ? Math.round((v / a) * 255) : 0;
    b[p] = b[p + 1] = b[p + 2] = l; b[p + 3] = Math.round((a / (N * N)) * 255);
  }
  fs.writeFileSync(path.join(OUT, file), b);
}
function art() {
  // 위를 가리키는 화살표: 왼쪽 면은 밝고 오른쪽 면은 어둡게, 가장자리는 검은 테두리
  const half = (y, g) => { // 높이 y에서 화살표의 반너비. 꼬리는 안으로 파인다.
    const top = 0.86 + g * 1.6, w = (top - y) * 0.46;
    return y > top || y < -0.8 - g ? -1 : w;
  };
  const cut = (x, y, g) => y < -0.8 - g + (0.42 - g * 0.6) * (1 - Math.abs(x) / 0.76);
  const body = (x, y, g) => Math.abs(x) <= half(y, g) && !cut(x, y, g);
  tga('arrow.tga', 128, (x, y) => (body(x, y, 0) ? (x < 0 ? 1 : 0.72) : body(x, y, 0.06) ? 0 : null));
  tga('ring.tga', 64, (x, y) => { const r = Math.hypot(x, y); return r > 0.97 || r < 0.66 ? null : r > 0.9 || r < 0.73 ? 0 : 1; });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  if (process.argv[2] !== 'prices') { data(); art(); }
  await prices();
})();
