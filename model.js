// 약초 채집 수익 모델. 브라우저와 Node 양쪽에서 쓴다.
(function (root) {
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
  // 채집 1회에 함께 나오는 재료 [id, 기대 수량]
  const extras = (slug, rare) => {
    const x = rare && rareOf(slug);
    return [...(EXTRAS[slug] || []), ...(x ? [[x.id, x.rate]] : [])];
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

  function twoOpt(p) {
    const n = p.length;
    if (n < 4) return p;
    p = p.slice();
    for (let round = 0, better = true; better && round < 8; round++) {
      better = false;
      for (let i = 0; i < n - 1; i++) {
        for (let j = i + 2; j < n - (i === 0 ? 1 : 0); j++) {
          const a = p[i], b = p[i + 1], c = p[j], e = p[(j + 1) % n];
          if (d(a, c) + d(b, e) < d(a, b) + d(c, e) - 1e-9) {
            for (let l = i + 1, r = j; l < r; l++, r--) { const t = p[l]; p[l] = p[r]; p[r] = t; }
            better = true;
          }
        }
      }
    }
    return p;
  }

  // 채집 1회의 경매장 수령액(코퍼, 수수료 5% 제외 후)
  function nodeValue(slug, herb, price, rare) {
    const own = price(herb.id) || 0;
    let v = own * (slug === 'black-lotus' ? 1 : PER_NODE);
    if (herb.bonusLotus) v += BONUS_LOTUS * (price(LOTUS_ID) || 0);
    for (const [id, q] of extras(slug, rare)) v += q * (price(id) || 0);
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
      return { slug: h, nodes: perHour, qty: perHour * (h === 'black-lotus' ? 1 : PER_NODE), income };
    }).sort((a, b) => b.income - a.income);
    return { gold, nodes, lap: T, metres, rows, path };
  }

  // 전부 캐는 것에서 시작해, 빼면 시간당 수익이 오르는 약초를 하나씩 뺀다.
  function best(zone, eligible, HERBS, price, opt) {
    let set = new Set(eligible);
    if (!set.size) return null;
    let cur = simulate(zone, set, HERBS, price, opt);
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
    return { herbs: set, ...simulate(zone, set, HERBS, price, opt, twoOpt(cur.path)) };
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

  function rareCount(rows) {
    const q = {};
    for (const r of rows) { const x = rareOf(r.slug); if (x) q[x.id] = (q[x.id] || 0) + r.nodes * x.rate; }
    return q;
  }

  const api = { haul, rareCount, simulate, best, subset, twoOpt, tourLength, nodeValue, AH_CUT, PER_NODE };
  if (typeof module !== 'undefined') module.exports = api; else root.HerbModel = api;
})(typeof window === 'undefined' ? globalThis : window);
