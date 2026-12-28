// 약초 채집 수익 모델. 브라우저와 Node 양쪽에서 쓴다.
(function (root) {
  const { route } = typeof module !== 'undefined' ? require('./route.js') : root.HerbRoute;
  const ASPECT = 2 / 3; // 지역 지도 높이/너비
  const BASE_SPEED = 7; // 도보 이동 속도(미터/초)
  const AH_CUT = 0.05;
  const PER_NODE = 4; // 12/17 핫픽스 이후 채집 1회당 2~6개의 중간값
  const BONUS_LOTUS = 0.02; // 1~3%의 중간값
  // 함께 나오는 재료: [아이템 id, 채집 1회당 기대 수량]
  const EXTRAS = {
    mageroyal: [[2452, 0.2 * 2]],
    briarthorn: [[2452, 0.4 * 2]],
    'purple-lotus': [[8153, 0.096 * 2]],
  };
  const LOTUS_ID = 13468;
  /* 희귀 재료: 공식 확률은 없고, Booty Bay Broker가 플레이어 기록으로 집계한 시간당 개수를 채집 1회당으로 바꾼 추정치다.
     이끼: 불모의 땅 59회에 3.8개. 장미갓: 화염초 100개에 4.3개. 가시덩굴: 악령의 숲 약초 약 85개에 6.8개, 아즈샤라 약 93개에 5.9개.
     집계 시점은 채집량이 두 배가 되기 전이라 약초 2개를 채집 1회로 본다. */
  const RARE = [
    { id: 249399, rate: 0.06, herbs: ['earthroot', 'mageroyal', 'briarthorn', 'stranglekelp', 'bruiseweed', 'wild-steelbloom', 'kingsblood'] },
    { id: 249424, rate: 0.08, herbs: ['liferoot', 'fadeleaf', 'goldthorn', 'khadgars-whisker', 'wintersbite', 'firebloom', 'purple-lotus'] },
    { id: 249274, rate: 0.13, herbs: ['arthas-tears', 'sungrass', 'blindweed', 'ghost-mushroom', 'gromsblood', 'golden-sansam', 'dreamfoil', 'mountain-silversage', 'plaguebloom', 'icecap'] },
  ];
  const rareOf = (slug) => RARE.find((x) => x.herbs.includes(slug));
  // 한 자리에서 나오는 개수. 광맥은 자료(ore.js)에 적힌 값을 쓴다.
  const perNode = (slug, herb) => herb.per ?? (slug === 'black-lotus' ? 1 : PER_NODE);
  // 채집 1회에 함께 나오는 재료 [id, 기대 수량]. rare는 희귀 재료 확률에 곱하는 배수(0이면 빼고, 낭만 점수가 없으면 1, 5점이면 2)
  const extras = (slug, rare, herb) => {
    if (herb?.extra) return herb.extra;
    const x = rare && rareOf(slug);
    return [...(EXTRAS[slug] || []), ...(x ? [[x.id, x.rate * rare]] : [])];
  };

  const d = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * ASPECT);

  function tourLength(p) {
    let s = 0;
    for (let i = 0; i < p.length; i++) s += d(p[i], p[(i + 1) % p.length]);
    return s;
  }

  // 전체 약초로 미리 구한 동선에서 고른 약초의 지점만 남긴다.
  function subset(zone, herbs) {
    return zone.tour.filter(([h]) => herbs.has(h)).map(([h, k]) => {
      const p = zone.herbs[h].pins[k];
      return [p[0], p[1], h];
    });
  }

  // 고른 약초의 지점을 모두 도는 짧은 동선. 가격이나 속도와는 상관없으므로 지역과 약초 조합별로 기억해 둔다.
  const routes = new WeakMap();
  function shortest(zone, herbs) {
    if (!routes.has(zone)) routes.set(zone, new Map());
    const seen = routes.get(zone), key = [...herbs].sort().join();
    if (!seen.has(key)) {
      const pins = subset(zone, herbs), name = `${zone.slug} ${key}`, path = memo.read(name, pins) || route(pins, d, 150);
      memo.write(name, pins, path); seen.set(key, path);
    }
    return seen.get(key);
  }
  // 짠 동선을 지점 번호(36진수 두 자리)로 줄여 적어 둔다. 브라우저가 저장했다가 다음에 열 때 돌려주면 다시 짜지 않는다.
  const memo = {
    old: {}, used: {},
    read(name, pins) {
      const path = this.old[name]?.match(/../g)?.map((x) => pins[parseInt(x, 36)]);
      return path?.length === pins.length && !path.includes(undefined) && new Set(path).size === path.length ? path : null;
    },
    write(name, pins, path) { const at = new Map(pins.map((p, i) => [p, i])); this.used[name] = path.map((p) => at.get(p).toString(36).padStart(2, '0')).join(''); },
    load(saved) { this.old = saved || {}; },
    save() { const all = { ...this.old, ...this.used }; return Object.keys(all).length > 2000 ? this.used : all; }, // 너무 쌓이면 이번에 쓴 것만 남긴다
  };

  // 채집 1회의 경매장 수령액(쿠퍼, 수수료 5% 제외 후)
  function nodeValue(slug, herb, price, rare) {
    const own = price(herb.id) || 0;
    let v = own * perNode(slug, herb);
    if (herb.bonusLotus) v += BONUS_LOTUS * (price(LOTUS_ID) || 0);
    for (const [id, q] of extras(slug, rare, herb)) v += q * (price(id) || 0);
    return v * (1 - AH_CUT);
  }

  /* 자리마다 "채집 -> 재생성 대기 R -> 무작위 위치에 등장 -> 다음 방문까지 평균 반 바퀴"가 반복된다.
     한 바퀴 시간 T에는 채집 시간이 들어가고 채집 횟수는 다시 T에 달려 있으므로 반복해서 수렴시킨다. */
  function simulate(zone, herbs, HERBS, price, opt, path) {
    path = path || subset(zone, herbs);
    const metres = (tourLength(path) / 100) * zone.width * opt.detour;
    const travel = metres / (BASE_SPEED * opt.mount);
    const keep = 1 - opt.competition;
    const list = [...herbs].filter((h) => zone.herbs[h]);
    let T = travel;
    for (let i = 0; i < 500; i++) {
      let picks = 0;
      for (const h of list) picks += (zone.herbs[h].up * T) / (HERBS[h].respawn + T / 2);
      const next = travel + picks * keep * opt.gather;
      if (Math.abs(next - T) < 0.01) { T = next; break; }
      T = next;
    }
    let gold = 0, nodes = 0;
    const rows = list.map((h) => {
      const perHour = ((zone.herbs[h].up * 3600) / (HERBS[h].respawn + T / 2)) * keep;
      const income = perHour * nodeValue(h, HERBS[h], price, opt.rare);
      gold += income; nodes += perHour;
      return { slug: h, nodes: perHour, qty: perHour * perNode(h, HERBS[h]), income };
    }).sort((a, b) => b.income - a.income);
    return { gold, nodes, lap: T, metres, rows, path };
  }

  // 전부 캐는 것에서 시작해, 빼면 시간당 수익이 오르는 약초를 하나씩 뺀다. 동선을 다듬지 않은 빠른 어림이다.
  function trim(zone, eligible, HERBS, price, opt) {
    let set = new Set(eligible), cur = simulate(zone, set, HERBS, price, opt);
    while (set.size > 1) {
      let top = null;
      for (const h of set) {
        const s = new Set(set); s.delete(h);
        const r = simulate(zone, s, HERBS, price, opt);
        if (r.gold > cur.gold + 1e-6 && (!top || r.gold > top.r.gold)) top = { s, r };
      }
      if (!top) break;
      set = top.s; cur = top.r;
    }
    return set;
  }

  // 동선 path에 지점들을 하나씩, 가장 덜 돌아가는 자리에 끼운다.
  function insert(path, pins) {
    const p = path.slice();
    for (const q of pins) {
      let at = p.length, least = Infinity;
      for (let i = 0; i < p.length; i++) {
        const b = p[(i + 1) % p.length], more = d(p[i], q) + d(q, b) - d(p[i], b);
        if (more < least) { least = more; at = i + 1; }
      }
      p.splice(at, 0, q);
    }
    return p;
  }

  /* 캘 약초를 고른다. 어림으로 고른 조합과 가장 값나가는 약초 하나, 두 곳에서 시작해 약초를 하나씩 빼거나 더해 본다.
     후보는 지금 동선을 고쳐 어림한 수익으로 추리고, 동선을 새로 짜서 정말 오를 때만 받아들인다.
     worth(결과)를 주면 약초로 판 돈 대신 그 값이 가장 큰 조합을 고른다. from은 함께 시작해 볼 조합이다. */
  function best(zone, eligible, HERBS, price, opt, worth = (r) => r.gold, from = null) {
    if (!eligible.length) return null;
    const rate = (r) => ({ ...r, score: worth(r) });
    const run = (set) => rate({ herbs: set, ...simulate(zone, set, HERBS, price, opt, shortest(zone, set)) });
    const value = (h) => nodeValue(h, HERBS[h], price, opt.rare);
    const only = (h) => worth(simulate(zone, new Set([h]), HERBS, price, opt));
    const key = from ? Object.fromEntries(eligible.map((h) => [h, only(h)])) : null, most = from ? (h) => key[h] : value;
    const richest = eligible.reduce((a, b) => (most(b) > most(a) ? b : a));
    let top = null;
    for (const start of [from || trim(zone, eligible, HERBS, price, opt), new Set([richest])]) {
      let cur = run(start);
      for (let turn = 0; turn < 12; turn++) {
        const tries = eligible.filter((h) => cur.herbs.size > 1 || !cur.herbs.has(h)).map((h) => {
          const set = new Set(cur.herbs), had = set.delete(h);
          if (!had) set.add(h);
          const path = had ? cur.path.filter((p) => p[2] !== h) : insert(cur.path, zone.herbs[h].pins.map(([x, y]) => [x, y, h]));
          return { set, score: worth(simulate(zone, set, HERBS, price, opt, path)) };
        }).sort((a, b) => b.score - a.score).slice(0, 2);
        const up = tries.filter((t) => t.score > cur.score * 0.97).map((t) => run(t.set)).find((r) => r.score > cur.score + 1e-6);
        if (!up) break;
        cur = up;
      }
      if (!top || cur.score > top.score) top = cur;
    }
    return top;
  }

  // 채집 결과를 아이템 id별 수량으로 바꾼다(함께 나오는 재료와 덤 검은 연꽃 포함).
  function haul(rows, hours, HERBS, rare) {
    const q = {};
    const add = (id, n) => { q[id] = (q[id] || 0) + n * hours; };
    for (const r of rows) {
      add(HERBS[r.slug].id, r.qty);
      if (HERBS[r.slug].bonusLotus) add(LOTUS_ID, r.nodes * BONUS_LOTUS);
      for (const [id, n] of extras(r.slug, rare)) add(id, r.nodes * n);
    }
    for (const id in q) q[id] = Math.floor(q[id] + 1e-9);
    return q;
  }

  function rareCount(rows, rare = 1) {
    const q = {};
    for (const r of rows) { const x = rareOf(r.slug); if (x) q[x.id] = (q[x.id] || 0) + r.nodes * x.rate * rare; }
    return q;
  }

  const api = { haul, rareCount, simulate, best, shortest, memo, tourLength, nodeValue, AH_CUT, PER_NODE };
  if (typeof module !== 'undefined') module.exports = api; else root.HerbModel = api;
})(typeof window === 'undefined' ? globalThis : window);
