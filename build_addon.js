// 게임 애드온(addon/ForeverHerb)의 자료 파일을 만든다.
//   node build_addon.js          좌표(Data.lua)와 그림까지 모두
//   node build_addon.js prices   시세(Prices.lua)만 새로
const fs = require('fs');
const os = require('os');
const path = require('path');
global.window = {};
require('./data.js'); require('./ore.js'); require('./mats.js'); require('./items.js'); require('./recipes.js');
const { route } = require('./route.js');
const { split } = require('./split.js');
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
  // 약초와 광석 자료는 지역 순서가 다르므로 주소 이름(slug)으로 짝을 맞춘다
  const herbs = new Map(split(H.zones).map((z) => [z.slug, z])), ores = new Map(split(O.zones).map((z) => [z.slug, z])), parts = {};
  for (const slug of new Set([...herbs.keys(), ...ores.keys()])) {
    const pins = [], up = [], zone = herbs.get(slug) || ores.get(slug), map = zone.img.match(/(\d+)\.webp/)[1];
    for (const [tag, z] of [['h:', herbs.get(slug)], ['o:', ores.get(slug)]]) {
      for (const [k, v] of Object.entries(z?.herbs || {})) {
        const i = at[tag + k];
        up.push(`[${i}] = ${v.up}`);
        for (const [x, y] of v.pins) pins.push([i, Math.round(x * 100), Math.round(y * 100)]);
      }
    }
    count += pins.length;
    // 나뉜 구역은 지도 번호 뒤에 1, 2를 붙인 열쇠를 쓴다
    const key = zone.part ? map + ((parts[map] ||= []).length + 1) : map;
    if (zone.part) parts[map].push(key);
    s += `\t[${key}] = { name = ${q(zone.name)}, ${zone.part ? `map = ${map}, part = ${q(zone.part)}, x = ${zone.center[0] / 100}, y = ${zone.center[1] / 100}, ` : ''}up = { ${up.join(', ')} },\n\t\tpins = "${route(pins, d, 60).map((p) => p.join(' ')).join(';')}" },\n`;
  }
  for (const [map, keys] of Object.entries(parts)) s += `\t[${map}] = { parts = { ${keys.join(', ')} } },\n`;
  fs.writeFileSync(path.join(OUT, 'Data.lua'), s + '}\n');
  console.log('자리', count);
}

// AHledger의 시세표: 7일 중간값을 읽는다(app.js의 parseTable과 같은 형식)
async function week(side) {
  const lines = (await (await fetch(`https://api.ahledger.com/v1/pricetable/forever.pvp.${side}.kr`)).text()).split('\n');
  if (!lines[0].startsWith('AHL1')) throw new Error('AHledger 시세 형식이 바뀌었습니다');
  return Object.fromEntries(lines.slice(1).map((l) => l.split(':')).filter((x) => x[4]).map((x) => [x[0], +x[4]]));
}
const slugOf = (n) => n.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/* 캘 수 있는 약초가 하나라도 들어가는 연금술 도안과, 진영별 판매가와 재료값.
   규칙은 사이트(app.js의 reprice, saleNow, buyNow)와 같다. */
async function recipes(factions, names) {
  const API = 'https://api.ahledger.com/v1/crafting/forever.pvp.';
  const dug = new Set(items.filter((h) => h.kind === 'herb').flatMap((h) => [h.id, ...h.extra.map((e) => e[0])])), list = new Map();
  let shop = '', sell = '';
  for (const [side, name] of [['alliance', 'Alliance'], ['horde', 'Horde']]) {
    const f = factions[side], old = await week(side), craft = (await (await fetch(`${API}${side}.kr?profession=Alchemy`)).json()).recipes, sale = {}, buy = {};
    for (const r of craft) {
      if (!r.reagents.some((x) => dug.has(x.id))) continue;
      const id = r.result.id, slug = slugOf(r.result.name), [low, , listed] = f[id] || [];
      list.set(r.recipe.spellId, { id, slug, spell: r.recipe.spellId, name: H.ko[slug] || r.result.name, skill: window.HERB_RECIPES[slug]?.skill ?? r.recipe.skillRequired ?? 0,
        made: (r.result.qtyMin + r.result.qtyMax) / 2 || 1, time: window.HERB_CAST[r.recipe.spellId] || 3, use: r.reagents.map((x) => [x.id, x.qty]) });
      if (low > 0 && listed >= 10) sale[id] = [Math.round(Math.min(low, old[id] || low)), low, listed];
      for (const x of r.reagents) {
        const [min, median, n = 0] = f[x.id] || [], shopAt = window.HERB_MATS[x.id]?.vendor;
        // 최저가가 중간값의 절반도 안 되면 한두 개뿐인 헐값 매물로 보고 중간값을 쓴다
        const now = n >= 10 ? (median && min < median / 2 ? median : min) : n ? median : null;
        if (shopAt) buy[x.id] = [n >= 200 && now ? Math.min(now, shopAt) : shopAt];
        else if (now) buy[x.id] = [Math.round(now), n];
        names[x.id] ||= H.ko[slugOf(x.name)] || window.ITEM_NAMES?.[x.id] || x.name;
      }
    }
    const lua = (o) => Object.entries(o).map(([id, v]) => `[${id}] = { ${v.join(', ')} }`).join(', ');
    sell += `\t${name} = { ${lua(sale)} },\n`; shop += `\t${name} = { ${lua(buy)} },\n`;
    console.log(name, '물약 시세', Object.keys(sale).length, '재료', Object.keys(buy).length);
  }
  return `\n-- 연금술 도안: made는 한 번에 나오는 개수, time은 만드는 시간(초), 그 뒤는 { 재료, 개수 }\nns.RECIPES = {\n${[...list.values()].map((r) =>
    `\t{ id = ${r.id}, spell = ${r.spell}, name = ${q(r.name)}, skill = ${r.skill}, made = ${r.made}, time = ${r.time}, ${r.use.map((u) => `{ ${u.join(', ')} }`).join(', ')} },\n`).join('')}}`
    + `\n-- 물약: { 계산에 쓰는 값(7일 중간값과 최저가 중 낮은 쪽), 지금 최저가, 등록 수 }. 등록이 10개 미만이면 뺀다\nns.SALE = {\n${sell}}`
    + `\n-- 재료 사는 값: { 값, 살 수 있는 개수 }. 개수가 없으면 상인이 판다\nns.BUY = {\n${shop}}\n`;
}

/* 모든 아이템의 7일 가격 범위(1시간마다 읽은 최저가 중 가장 싼 값과 비싼 값)와 지금 값(최저가, 중간값).
   기록은 사이트(week.js)처럼 최근 하루는 1시간, 그 전은 4시간 간격으로 받고, 받은 것은 임시 폴더에 남겨 다시 받지 않는다. */
async function market(now) {
  const REPO = 'looda0608-art/looda0608-art.github.io', FILE = 'wow-ah/data/forever-kr.json', HOUR = 36e5, WEEK = 7 * 24 * HOUR;
  const block = (t) => Math.floor(t / (4 * HOUR)), dir = path.join(os.tmpdir(), 'herbcalc-week'), list = [];
  fs.mkdirSync(dir, { recursive: true });
  const get = async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(30e3) }); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); };
  for (let page = 1; page <= 4; page++) {
    const l = await get(`https://api.github.com/repos/${REPO}/commits?path=${FILE}&since=${new Date(Date.now() - WEEK).toISOString()}&per_page=100&page=${page}`);
    list.push(...l.map((c) => ({ sha: c.sha, at: Date.parse(c.commit.committer.date) })));
    if (l.length < 100) break;
  }
  list.sort((a, b) => b.at - a.at);
  const day = list[0].at - 25 * HOUR, first = new Map();
  for (const c of list) if (c.at < day) first.set(block(c.at), c);
  const need = list.filter((c) => c.at >= day || first.get(block(c.at)) === c), snaps = [now];
  let next = 0, failed = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < need.length) {
      const { sha } = need[next++], file = path.join(dir, `${sha}.json`);
      try {
        if (!fs.existsSync(file)) {
          const d = await get(`https://cdn.jsdelivr.net/gh/${REPO}@${sha}/${FILE}`).catch(() => get(`https://raw.githubusercontent.com/${REPO}/${sha}/${FILE}`));
          fs.writeFileSync(file, JSON.stringify(Object.fromEntries(['alliance', 'horde'].map((s) => [s, Object.fromEntries(Object.entries(d.factions[s]).map(([id, x]) => [id, [x[0]]]))]))));
        }
        snaps.push(JSON.parse(fs.readFileSync(file, 'utf8')));
      } catch { failed++; }
    }
  }));
  const days = (list[0].at - list.at(-1).at) / 24 / HOUR;
  if (failed > need.length * 0.15 || days < 6) throw new Error(`7일 기록을 다 받지 못했습니다(실패 ${failed}/${need.length}, ${days.toFixed(1)}일치)`);
  let s = '\n-- 모든 아이템: 한 줄에 "아이템 7일최저 7일최고 지금최저 지금중간". 지금 매물이 없으면 뒤의 둘이 없다\nns.MARKET = {\n';
  for (const [side, name] of [['alliance', 'Alliance'], ['horde', 'Horde']]) {
    const by = new Map();
    for (const x of snaps) for (const [id, [v]] of Object.entries(x[side])) {
      if (!(v > 0)) continue;
      const e = by.get(id);
      if (e) { e[0] = Math.min(e[0], v); e[1] = Math.max(e[1], v); } else by.set(id, [v, v]);
    }
    s += `\t${name} = [[\n\n${[...by].map(([id, e]) => { const [min, mid] = now[side][id] || []; return [id, ...e, ...(min > 0 ? [min, Math.max(min, Math.round(mid || min))] : [])].join(' '); }).join('\n')}\n]],\n`;
    console.log(name, '모든 아이템', by.size, '지금 매물', Object.keys(now[side]).length, '기록', snaps.length);
  }
  return s + '}\n';
}

async function prices() {
  const j = await (await fetch(PRICES)).json();
  const ids = [...new Set(items.flatMap((h) => [h.id, ...h.extra.map((e) => e[0])]))];
  const when = new Date(j.meta.updated ?? j.meta.generated ?? j.meta.scanned ?? j.meta.time ?? NaN);
  if (isNaN(when)) throw new Error('시세 시각을 읽지 못했습니다: ' + JSON.stringify(j.meta).slice(0, 300));
  const stamp = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(when);
  let s = `-- build_addon.js가 만든 파일입니다. 한국 경매장 최저가(동 단위), 출처 loodatools.com\nlocal _, ns = ...\n\nns.PRICE_DATE = ${q(stamp)}\nns.PRICE_TIME = ${Math.floor(when / 1000)}\nns.PRICES = {\n`;
  for (const [side, name] of [['alliance', 'Alliance'], ['horde', 'Horde']]) {
    const f = j.factions[side], have = ids.filter((id) => f[id]?.[0] > 0);
    s += `\t${name} = { ${have.map((id) => `[${id}] = ${f[id][0]}`).join(', ')} },\n`;
    console.log(name, have.length + '/' + ids.length, '시세 없음:', ids.filter((id) => !have.includes(id)).join(' ') || '-');
  }
  const ko = Object.fromEntries(ids.map((id) => [id, items.find((h) => h.id === id)?.name || NAMES[id] || H.ko?.[id]]).filter((e) => e[1]));
  const craft = await recipes(j.factions, ko);
  s += `}\nns.NAMES = { ${Object.entries(ko).map(([id, n]) => `[${id}] = ${q(n)}`).join(', ')} }\n` + craft + await market(j.factions);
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
  tga('ring.tga', 64, (x, y) => { const r = Math.hypot(x, y); return r > 0.97 || r < 0.66 ? null : r > 0.9 || r < 0.73 ? 0 : 1; });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  if (process.argv[2] !== 'prices') { data(); art(); }
  await prices();
})();
