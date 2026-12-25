(() => {
  const { herbs: HERBS, zones: ZONES, ko: KO } = window.HERB_DATA;
  const M = window.HerbModel;
  const API = 'https://api.ahledger.com/v1';
  const $ = (id) => document.getElementById(id);
  const HYJAL = [[248823, '악몽풀'], [248821, '악마현자'], [248822, '죽음 연꽃']];
  const COLORS = ['#ff6b5e', '#ffd23f', '#4dd4ff', '#8cff66', '#d68bff', '#ff9d2e', '#ffffff', '#ff8fc7', '#5e8bff', '#2fe0b0'];
  const byId = Object.fromEntries(Object.entries(HERBS).map(([s, h]) => [h.id, s]));

  const store = {
    get(k, f) { try { return JSON.parse(localStorage.getItem('herbcalc.' + k)) ?? f; } catch { return f; } },
    set(k, v) { try { localStorage.setItem('herbcalc.' + k, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } },
  };
  const FIELDS = ['skill', 'alch-skill', 'level', 'mount', 'summon', 'gather', 'competition', 'detour', 'basis', 'kelp', 'rare'];
  const prop = (f) => ($(f).type === 'checkbox' ? 'checked' : 'value');
  const saved = store.get('settings', {});
  // 예전에는 채집당 시간에 탈것 소환이 들어 있었으므로 저장된 값에서 그만큼 뺀다.
  if ('gather' in saved && !('summon' in saved) && +saved.mount > 1) saved.gather = Math.max(3, saved.gather - 3);
  for (const f of FIELDS) if (f in saved) $(f)[prop(f)] = saved[f];

  // AHledger에 와우 포에버 PvP 시세가 있는 국가. 대만은 아직 올라온 시세가 없다(2026-12-25).
  const REGIONS = { kr: '한국', us: '북미', eu: '유럽', cn: '중국' };
  const FIRST = matchMedia('(max-width: 900px)').matches ? 10 : 20; // 연금술 표에 처음 보여줄 개수

  const state = {
    faction: store.get('side', 'alliance'), region: REGIONS[store.get('region', 'kr')] ? store.get('region', 'kr') : 'kr', prices: {}, recipes: [], asOf: null, loadedAt: {}, cache: {},
    mine: store.get('mine', { horde: {}, alliance: {} }), zone: store.get('zone', null), manual: null,
    ranking: [], limit: FIRST, hyjal: store.get('hyjal', {}), loadId: 0,
    sort: store.get('sort', 'herb'), bag: store.get('bag', {}), result: null, zoneName: '',
  };

  const slugOf = (n) => n.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const kor = (n) => KO[slugOf(n)] || n;
  // 금액만 적힌 글이면 단위 글자를 동전 그림으로 바꾼다. 글자는 남겨 두어 복사와 화면 낭독이 그대로 된다.
  const COIN = { 골드: 'g', 실버: 's', 코퍼: 'k' };
  const rich = (x) => {
    if (typeof x !== 'string' || !/^\s*\(?(?:(?:평균 )?약 |시간당 |개당 )*[-+]?\d[\d,.~]*(?:골드|실버|코퍼)(?: \d+(?:실버|코퍼)){0,2}\)?$/.test(x)) return [x];
    return x.split(/(골드|실버|코퍼)/).filter(Boolean).map((t) => {
      if (!COIN[t]) return t;
      const b = document.createElement('span'); b.className = `coin ${COIN[t]}`; b.textContent = t; return b;
    });
  };
  const put = (id, text) => $(id).replaceChildren(...rich(text));
  const ART = window.ART, QUALITY = Object.fromEntries(Object.entries(ART.quality).flatMap(([q, ids]) => ids.map((id) => [id, q])));
  const el = (tag, props = {}, ...kids) => {
    const { textContent: text, ...rest } = props, e = Object.assign(document.createElement(tag), rest);
    if (text != null) e.append(...rich(text));
    e.append(...kids.filter((k) => k != null).flatMap(rich));
    return e;
  };
  // 게임에서 쓰는 장식 그림. 설명 툴팁이 뜨는 아이템 아이콘(.ic)과 구분한다.
  const pic = (name, size = 40) => el('img', { className: 'pic', src: `https://render.worldofwarcraft.com/us/icons/56/${name}.jpg`, alt: '', width: size, height: size, loading: 'lazy', referrerPolicy: 'no-referrer', onerror() { this.remove(); } });
  const thumb = (z) => {
    const e = el('span', { className: 'thumb' }), i = ART.zones.indexOf(z.img.match(/(\d+)\.webp/)[1]);
    e.style.backgroundPosition = `${((i % 8) / 7) * 100}% ${(Math.floor(i / 8) / (Math.ceil(ART.zones.length / 8) - 1)) * 100}%`;
    return e;
  };
  const icon = (id) => {
    const name = window.HERB_ICONS[id];
    const img = name ? el('img', { className: 'ic', src: `https://render.worldofwarcraft.com/us/icons/56/${name}.jpg`, alt: '', width: 20, height: 20, loading: 'lazy', referrerPolicy: 'no-referrer', onerror() { this.remove(); } }) : null;
    if (img) { img.dataset.item = id; if (QUALITY[id]) img.dataset.q = QUALITY[id]; }
    return img;
  };
  // 좁은 화면에서는 표의 행이 카드가 되고 머리글이 숨으므로, 칸마다 머리글을 이름표로 달아 둔다.
  const label = (table) => {
    const heads = [...table.tHead.rows[0].cells].map((c) => c.textContent);
    for (const row of table.tBodies[0].rows) if (row.cells.length === heads.length) heads.forEach((h, i) => { if (i && h) row.cells[i].dataset.label = h; });
  };
  const effect = (id) => window.HERB_EFFECTS[id];
  const item = (id, text) => el('span', { className: 'it' }, icon(id), text);
  // 표의 제작품 칸: 이름(Wowhead 한국어 페이지로 연결)과 효과
  const product = (id, name) => [
    el('a', { className: 'it', href: `https://www.wowhead.com/forever/ko/item=${id}`, target: '_blank', rel: 'noopener' }, icon(id), name),
    el('div', { className: 'fx', textContent: effect(id) || '제작 재료' }),
  ];
  const items = (list) => list.flatMap(([id, text], i) => (i < list.length - 1 ? [item(id, `${text},`), ' '] : [item(id, text)]));
  const num = (id, lo, hi, dflt) => {
    const v = parseFloat($(id).value);
    return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt;
  };

  function money(c) {
    const neg = c < 0; c = Math.round(Math.abs(c));
    const g = Math.floor(c / 10000), s = Math.floor((c % 10000) / 100), k = c % 100;
    let t;
    if (g >= 100) t = `${g.toLocaleString()}골드`;
    else if (g) t = s ? `${g}골드 ${s}실버` : `${g}골드`;
    else if (s) t = k ? `${s}실버 ${k}코퍼` : `${s}실버`;
    else t = `${k}코퍼`;
    return (neg ? '-' : '') + t;
  }
  const clock = (h) => { const s = Math.round(h * 3600); return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분${s % 60 ? ` ${s % 60}초` : ''}`; };
  const silver = (c) => String(+(c / 100).toFixed(2));

  const map = window.WorldMap($('map'), { onPick: (slug) => pickZone(slug) });
  const pickZone = (slug) => { state.zone = slug; state.manual = null; store.set('zone', slug); drawRank(); drawZone(); map.focus(); };
  $('map-all').onclick = () => map.reset(); $('map-zone').onclick = () => map.focus();
  $('map-in').onclick = () => map.zoom(1.6); $('map-out').onclick = () => map.zoom(1 / 1.6);

  // 시세와 직접 고친 값은 국가와 진영마다 따로 둔다. 한국은 예전에 저장한 값과 이어지도록 진영 이름만 쓴다.
  const house = () => (state.region === 'kr' ? state.faction : `${state.faction}.${state.region}`);
  const market = () => `forever.pvp.${state.faction}.${state.region}`;
  const regionName = () => REGIONS[state.region];
  const mine = () => (state.mine[house()] ??= {});
  const price = (id) => {
    if (mine()[id] != null) return mine()[id];
    const p = state.prices[id];
    if (!p) return null;
    const basis = $('basis').value, v = p[basis] ?? p.median ?? p.minBuyout;
    // 7일 중간값이 지금 최저가보다 높으면 그 값에는 팔리지 않으므로 최저가로 본다.
    return basis === 'median7d' && p.minBuyout != null ? Math.min(v, p.minBuyout) : v;
  };
  // 지금 최저가가 7일 중간값보다 40% 넘게 비싸거나, 계산에 쓰는 값이 30일 중간값의 두 배를 넘으면 급등으로 본다.
  const spike = (id) => {
    const p = state.prices[id];
    if (!p || mine()[id] != null || !((p.median7d && p.minBuyout > p.median7d * 1.4) || (p.median30d && price(id) > p.median30d * 2))) return null;
    return `지금 최저가 ${money(p.minBuyout)}, 7일 중간값 ${p.median7d ? money(p.median7d) : '없음'}, 30일 중간값 ${p.median30d ? money(p.median30d) : '없음'}. 값이 곧 떨어질 수 있습니다.`;
  };
  // 캘 때마다 내렸다가 다시 타므로 탈것을 고르면 소환 시간을 채집마다 더한다.
  const options = () => ({
    mount: +$('mount').value, gather: num('gather', 1, 600, 12) + (+$('mount').value > 1 ? num('summon', 0, 60, 3) : 0), rare: $('rare').checked,
    competition: num('competition', 0, 90, 30) / 100, detour: 1 + num('detour', 0, 200, 20) / 100,
  });
  const eligible = (z) => {
    const skill = num('skill', 1, 400, 300);
    return Object.keys(z.herbs).filter((h) => HERBS[h].skill <= skill && (h !== 'stranglekelp' || $('kelp').checked));
  };

  function status(text, warn) {
    $('status').textContent = text; $('status').className = warn ? 'warn' : '';
  }

  // 한 줄에 한 아이템: id:중간값:최저가:수량:7일 중간값:30일 중간값:...
  function parseTable(text) {
    const lines = text.split('\n'), head = lines[0].split('|');
    if (head[0] !== 'AHL1') throw new Error('시세 형식이 바뀌어 읽을 수 없습니다');
    const prices = {};
    for (const line of lines.slice(1)) {
      const [id, median, minBuyout, quantity, median7d, median30d] = line.split(':').map((x) => (x === '' ? null : +x));
      if (id) prices[id] = { median, minBuyout, quantity, median7d, median30d };
    }
    return { prices, asOf: +head[2] * 1000 };
  }

  async function get(url, type) {
    const r = await fetch(url);
    if (r.status === 429) throw new Error(`요청 한도를 넘었습니다. ${r.headers.get('retry-after') || 60}초 뒤에 새로고침하세요`);
    if (!r.ok) throw new Error(`시세 서버가 ${r.status} 오류를 돌려줬습니다`);
    return r[type]();
  }

  // 한국은 1시간마다 갱신되는 loodatools 시세를 쓴다. 두 진영이 한 파일에 들어 있어 10분 동안은 다시 받지 않는다.
  const LIVE = 'https://loodatools.com/wow-ah/data/forever-kr.json';
  let live = null;
  function fetchLive() {
    if (!live || Date.now() - live.at > 10 * 60e3) {
      const mineNow = live = { at: Date.now(), data: get(LIVE, 'json') };
      mineNow.data.catch(() => { if (live === mineNow) live = null; });
    }
    return live.data;
  }

  // 한 진영의 시세. 7일과 30일 중간값은 AHledger에만 있어 함께 받고, 지금 가격은 더 최신인 쪽을 쓴다.
  // fresh는 지금 가격이 loodatools 것인지, missed는 받으려다 실패했는지를 뜻한다.
  async function fetchPrices(side, region) {
    const [base, now] = await Promise.allSettled([get(`${API}/pricetable/forever.pvp.${side}.${region}`, 'text').then(parseTable), region === 'kr' ? fetchLive() : null]);
    const list = now.value?.factions?.[side], at = Date.parse(now.value?.meta?.updated);
    if (list && at && !(base.value?.asOf > at)) {
      const old = base.value?.prices || {}, prices = {};
      for (const id of new Set([...Object.keys(old), ...Object.keys(list)])) {
        const [low, median, quantity] = list[id] || [null, null, 0]; // [최저가, 중간값, 수량, 등록 건수, 총액]
        prices[id] = { median, minBuyout: low, quantity, median7d: old[id]?.median7d ?? null, median30d: old[id]?.median30d ?? null };
      }
      return { prices, asOf: at, fresh: true };
    }
    if (base.status === 'rejected') throw base.reason;
    return { ...base.value, missed: region === 'kr' && !list };
  }

  // 제작법의 재료비와 판매가를 지금 시세로 다시 계산한다. 기준은 AHledger와 같다: 등록이 10개 이상이면 최저가, 그보다 적으면 중간값.
  // 지금 매물이 없는 재료는 AHledger가 마지막으로 본 값을 쓰고, 병은 상인에게도 살 수 있으므로 둘 중 싼 값을 쓴다.
  function reprice(recipes) {
    if (!state.fresh) return recipes;
    const now = (id) => { const p = state.prices[id]; return p?.quantity ? (p.quantity >= 10 ? p.minBuyout : p.median) : null; };
    return recipes.map((r) => {
      const reagents = r.reagents.map((x) => ({ ...x, price: VIALS.has(x.id) && x.price ? Math.min(now(x.id) ?? x.price, x.price) : now(x.id) ?? x.price }));
      const unpriced = reagents.filter((x) => x.price == null).map((x) => x.name), sale = now(r.result.id), made = (r.result.qtyMin + r.result.qtyMax) / 2 || 1;
      return { ...r, reagents, unpriced, cost: unpriced.length ? null : reagents.reduce((s, x) => s + x.qty * x.price, 0),
        resultPrice: sale, netValue: sale == null ? null : sale * made * (1 - M.AH_CUT), resultListed: state.prices[r.result.id]?.quantity ?? 0 };
    });
  }

  async function load(force) {
    const f = house(), id = ++state.loadId;
    const hit = state.cache[f];
    if (!force && hit && Date.now() - hit.at < 15 * 60e3) return apply(hit);
    status('시세를 불러오는 중');
    const [table, craft] = await Promise.allSettled([
      fetchPrices(state.faction, state.region), get(`${API}/crafting/${market()}?profession=Alchemy`, 'json'),
    ]);
    if (id !== state.loadId) return; // 그사이 진영이나 국가를 바꿨다
    if (table.status === 'rejected') {
      if (!await apply(hit || { prices: {}, recipes: [], asOf: null })) return;
      const why = table.reason instanceof TypeError ? '인터넷 연결을 확인하세요' : table.reason.message;
      return status(`시세를 불러오지 못했습니다. ${why}.`, true);
    }
    const { prices, asOf, fresh, missed } = table.value;
    const ok = craft.status === 'fulfilled';
    const entry = { at: Date.now(), prices, asOf, fresh, missed, recipes: ok ? craft.value.recipes : [], page: ok && craft.value.attribution?.url };
    if (ok) state.cache[f] = entry;
    if (await apply(entry) && !ok) status('약초 시세는 받았지만 연금술 시세를 불러오지 못했습니다. 새로고침하세요.', true);
  }

  // 동선은 한 번 짜면 모델이 기억한다. 처음에는 오래 걸리므로 조금씩 나눠 미리 짜서 화면이 멈추지 않게 한다.
  const warmed = new Set();
  async function warm(isCurrent) {
    const f = house();
    if (warmed.has(f)) return;
    let last = performance.now();
    for (let i = 0; i < ZONES.length && isCurrent(); i++) {
      M.best(ZONES[i], eligible(ZONES[i]), HERBS, price, options());
      if (performance.now() - last < 40) continue;
      status(`채집 동선을 계산하는 중 (${i + 1}/${ZONES.length})`);
      await new Promise((r) => { setTimeout(r); });
      last = performance.now();
    }
    if (isCurrent()) warmed.add(f);
  }

  // 화면까지 다 그렸으면 true, 그사이 다른 시세를 부르기 시작했으면 false
  async function apply(e) {
    const id = state.loadId, isCurrent = () => id === state.loadId;
    Object.assign(state, { prices: e.prices, asOf: e.asOf, fresh: !!e.fresh, manual: null });
    state.recipes = reprice(e.recipes);
    await warm(isCurrent);
    if (!isCurrent()) return false;
    if (e.page && /^https:\/\/ahledger\.com\//.test(e.page)) $('ahl').href = e.page;
    if (e.asOf && Object.keys(e.prices).length) {
      const h = (Date.now() - new Date(e.asOf)) / 36e5;
      const age = h < 1 ? `${Math.max(1, Math.round(h * 60))}분 전` : h < 48 ? `${Math.round(h)}시간 전` : `${Math.round(h / 24)}일 전`;
      status((e.missed ? '최신 시세를 받지 못해 예전 시세를 씁니다. ' : '') + `경매장 ${e.fresh ? '시세' : '스캔'}: ${age}` + (h > 48 ? '. 지금 가격과 다를 수 있습니다' : ''), h > 48 || e.missed);
    } else status('이 경매장의 시세가 없습니다', true);
    update();
    return true;
  }

  function update() {
    const opt = options(), level = num('level', 1, 60, 60);
    $('summon').disabled = opt.mount <= 1;
    state.ranking = ZONES
      .filter((z) => parseInt(z.level || '1', 10) <= level)
      .map((z) => ({ z, r: M.best(z, eligible(z), HERBS, price, opt) }))
      .filter((x) => x.r && x.r.gold > 0)
      .sort((a, b) => b.r.gold - a.r.gold);
    if (!state.ranking.some((x) => x.z.slug === state.zone)) { state.zone = state.ranking[0]?.z.slug || null; state.manual = null; }
    rankMix(); drawRank(); drawZone(); drawAlchemy(); drawHyjal();
    window.App.onUpdate?.();
  }

  // 최적 조합. hours가 있으면 채집과 제조를 합친 시간당 수익이, 0이면 총이익이 가장 큰 조합을 고른다.
  function bestMix(stock, base, hours) {
    const all = mixCandidates(stock), res = window.PotionPlanner.planRate(all, stock, base, hours);
    const picks = all.map((x, i) => ({ ...x, n: res.counts[i] })).filter((x) => x.n > 0).sort((a, b) => b.n * b.gain - a.n * a.gain);
    return { ...res, picks };
  }
  const potionIncome = (r) => {
    const m = bestMix(M.haul(r.rows, 1, HERBS, $('rare').checked), r.gold, 1);
    return { total: m.rate, made: m.picks.map((x) => [x.r.result.id, kor(x.r.result.name)]) };
  };
  const byPotion = () => state.sort === 'potion';
  function rankMix() {
    for (const x of state.ranking) x.mix = potionIncome(x.r);
    state.ranking.sort(byPotion() ? (a, b) => b.mix.total - a.mix.total : (a, b) => b.r.gold - a.r.gold);
    map.places(state.ranking.map(({ z, r, mix }) => ({ z, label: `${z.name} 시간당 약초 ${money(r.gold)}, 물약 ${money(mix.total)}` })));
  }
  const remix = () => { rankMix(); drawRank(); drawZone(); };

  function drawRank() {
    for (const b of document.querySelectorAll('[data-sort]')) b.setAttribute('aria-pressed', b.dataset.sort === state.sort);
    $('rank').replaceChildren(...state.ranking.map(({ z, r, mix }, i) => {
      const what = !byPotion() ? items(r.rows.map((x) => [HERBS[x.slug].id, HERBS[x.slug].name]))
        : [...(mix.made.length ? items(mix.made.slice(0, 2)) : ['물약보다 약초로 파는 편이 이득']), mix.made.length > 2 ? ` 외 ${mix.made.length - 2}종` : '', ` · 약초로만 ${money(r.gold)}`];
      const b = el('button', { type: 'button', onclick: () => pickZone(z.slug) },
        el('span', { className: 'pos' }, thumb(z), el('span', { className: 'no', textContent: i + 1 })),
        el('span', { className: 'zn' }, z.name + ' ', el('span', { textContent: z.level })),
        el('span', { className: 'gold', textContent: money(byPotion() ? mix.total : r.gold) }),
        el('span', { className: 'hb' }, ...what));
      b.setAttribute('aria-current', z.slug === state.zone);
      return el('li', {}, b);
    }));
    if (!state.ranking.length) $('rank').append(el('li', { className: 'note', textContent: '조건에 맞는 지역이 없습니다. 숙련도와 레벨을 확인하세요.' }));
  }

  function drawZone() {
    const hit = state.ranking.find((x) => x.z.slug === state.zone);
    const tb = $('herbs').tBodies[0];
    if (!hit) {
      $('zone-h').textContent = '표시할 지역이 없습니다'; $('zone-gold').textContent = '';
      map.clear(); for (const id of ['facts', 'map-credit']) $(id).replaceChildren();
      tb.replaceChildren(); showWay(null, []); state.result = null; state.zoneName = ''; drawMix(); return;
    }
    const { z } = hit, opt = options();
    let set = hit.r.herbs, r = hit.r;
    if (state.manual) { set = state.manual; r = M.simulate(z, set, HERBS, price, opt, M.shortest(z, set)); }
    const color = Object.fromEntries(Object.keys(z.herbs).map((h, i) => [h, COLORS[i % COLORS.length]]));

    $('zone-h').textContent = z.name;
    put('zone-gold', `시간당 ${money(r.gold)}`);
    $('facts').replaceChildren(...[
      ['지역 레벨', z.level || '-'], ['한 바퀴', set.size ? `${Math.round(r.lap / 60)}분` : '-'],
      ['동선', `${(r.metres / 1000).toFixed(1)}km`], ['시간당 채집', `${Math.round(r.nodes)}회`], ['물약으로 만들면', `시간당 ${money(potionIncome(r).total)}`],
      ...(opt.rare ? Object.entries(M.rareCount(r.rows)).map(([id, n]) => [item(id, `${MATS[id]}(추정)`), `시간당 ${n.toFixed(1)}개`]) : []),
    ].map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', { textContent: v }))));

    map.show(z, r.path.map(([x, y, h]) => ({ x, y, color: color[h], big: h === 'black-lotus', label: `${HERBS[h].name} ${x}, ${y}` })));
    $('map-credit').replaceChildren('좌표와 지도: ', el('a', { href: `https://metabot.gg/ko_KR/wow-forever/zones/${z.slug}`, textContent: `MetaBot.GG ${z.name}` }), '. 휠이나 두 손가락으로 확대하고 끌어서 옮깁니다. 점에 마우스를 올리면 좌표가 나옵니다.');

    showWay(z, r.path);
    const rows = Object.fromEntries(r.rows.map((x) => [x.slug, x]));
    tb.replaceChildren(...eligible(z).sort((a, b) => (rows[b]?.income ?? -1) - (rows[a]?.income ?? -1)).map((h) => {
      const id = HERBS[h].id, on = set.has(h), p = price(id);
      const box = el('input', { type: 'checkbox', checked: on, onchange() {
        const s = new Set(set); if (this.checked) s.add(h); else s.delete(h); state.manual = s; drawZone();
      } });
      const dot = el('span', { className: 'dot' }); dot.style.background = color[h];
      return el('tr', { className: on ? '' : 'off' },
        el('td', {}, el('label', {}, box, dot, icon(id), HERBS[h].name, spike(id) ? el('span', { className: 'spike', textContent: '급등', title: spike(id) }) : null)),
        el('td', { className: 'n dim', textContent: `${z.herbs[h].pins.length}곳 중 ${z.herbs[h].up}곳` }),
        el('td', { className: 'n' }, priceInput(id, HERBS[h].name, p), ' 실버'),
        el('td', { className: 'n', textContent: on ? `${rows[h].qty < 10 ? rows[h].qty.toFixed(1) : Math.round(rows[h].qty)}개` : '-' }),
        el('td', { className: 'n gold', textContent: on ? money(rows[h].income) : '-' }));
    }));
    label($('herbs'));
    state.result = r; state.zoneName = z.name; drawMix();
  }

  // 동선을 TomTom의 "/way #지도번호 x y 이름" 줄로 바꾼다. 지도 번호는 게임의 UiMapID이고 지도 그림 파일 이름과 같다.
  const wayLines = (z, path, names = HERBS) => {
    const id = z.img.match(/(\d+)\.webp$/)[1];
    return path.map(([x, y, h], i) => `/way #${id} ${x} ${y} ${names[h].name} (${i + 1}/${path.length})`).join('\n');
  };
  // pre: 채광 탭의 같은 버튼은 id 앞에 'ore-'가 붙는다
  function showWay(z, path, names, pre = '') {
    const text = path.length ? wayLines(z, path, names) : '', box = $(`${pre}way-text`), button = $(`${pre}copy-way`);
    button.disabled = !text;
    button.textContent = text ? `동선 좌표 복사 (${path.length}곳)` : '동선 좌표 복사';
    if (box.value !== text) { box.value = text; box.hidden = true; $(`${pre}copy-state`).textContent = ''; }
  }
  async function copyWay(pre = '') {
    const box = $(`${pre}way-text`), text = box.value, say = $(`${pre}copy-state`);
    try {
      await navigator.clipboard.writeText(text);
      if (box.value === text) say.textContent = '복사했습니다';
    } catch { // 브라우저가 막으면 직접 복사할 수 있게 보여준다
      box.hidden = false; box.focus(); box.select();
      say.textContent = '자동 복사가 막혔습니다. 아래 내용을 직접 복사하세요';
    }
  }

  function priceInput(id, name, p) {
    const i = el('input', { type: 'number', min: 0, step: 'any', className: 'price' + (mine()[id] != null ? ' mine' : ''), value: p == null ? '' : silver(p), onchange() {
      const v = parseFloat(this.value);
      if (Number.isFinite(v) && v >= 0) mine()[id] = Math.round(v * 100); else delete mine()[id];
      store.set('mine', state.mine);
      const keep = state.manual; update(); if (keep) { state.manual = keep; drawZone(); }
    } });
    i.setAttribute('aria-label', `${name} 개당 시세(실버)`);
    return i;
  }

  // 결과물 수령액 - 재료비. 직접 고친 약초 시세가 있으면 재료비에도 반영한다.
  function margin(r) {
    const cost = r.reagents.reduce((s, x) => s + x.qty * (mine()[x.id] ?? x.price), 0);
    return { cost, gain: r.netValue - cost };
  }
  const skillOf = (r) => window.HERB_RECIPES[slugOf(r.result.name)]?.skill ?? r.recipe.skillRequired ?? 0;
  // 시세가 있고 지금 연금술 숙련도로 만들 수 있는 제조법
  const priced = () => state.recipes.filter((r) => skillOf(r) <= num('alch-skill', 1, 400, 300) && r.netValue != null && r.cost != null && !r.unpriced?.length);

  // 물약 조합: 캔 약초를 어떤 물약 몇 개에 나눠 쓰고 무엇을 그냥 팔지 정한다.
  const VIALS = new Set([3371, 3372, 8925, 18256]); // 병은 API가 준 구매가를 그대로 쓴다
  const MATS = { ...Object.fromEntries(Object.values(HERBS).map((h) => [h.id, h.name])), 2452: '토끼엉겅퀴풀', 8153: '야생덩굴', 249399: '주름진 이끼', 249424: '장미갓', 249274: '가시덩굴', ...Object.fromEntries(HYJAL) };
  const skipped = new Set(store.get('skipped', []));
  const saveSkipped = () => { store.set('skipped', [...skipped]); remix(); };

  function ownStock() {
    return Object.fromEntries(Object.entries(state.bag).filter(([id, n]) => MATS[id] && n > 0));
  }

  // 물약은 지금 최저가보다 비싸게 팔 수 없고, 재료는 지금 사는 값보다 싸게 살 수 없다고 본다.
  // 7일 중간값만 쓰면 이미 값이 떨어진 물약이 이득인 것처럼 뽑힌다.
  const saleNow = (id) => {
    const p = price(id), low = state.prices[id]?.minBuyout;
    return mine()[id] != null || low == null ? p : Math.min(p, low);
  };
  const buyNow = (x) => mine()[x.id] ?? (VIALS.has(x.id) ? x.price : Math.max(price(x.id) ?? 0, x.price));

  // 도안 얻는 방법 한 줄. gain은 1회 만들 때 남는 돈으로, 도안 값을 몇 번 만에 뽑는지 보여준다.
  const FAVOR = { horde: '불모의 땅 크로스로드 근처 연금술사 두렐(49.8, 29.4)', alliance: '붉은마루 산맥 남서쪽 니나 슈어파이어(10.8, 72.4)' };
  function howTo(r, gain) {
    const x = window.HERB_RECIPES[slugOf(r.result.name)];
    if (!x) return null;
    const ah = x.id && state.prices[x.id]?.minBuyout, bits = [];
    if (x.favor) bits.push(`${FAVOR[state.faction]}에게 상인의 호의 ${x.favor}${x.rep ? `, 평판 ${x.rep}부터` : ''}`);
    else bits.push(x[state.faction] || x.how || '얻는 곳 미확인');
    if (x.old || x[`old_${state.faction}`]) bits.push('(클래식 자료)');
    const e = el('div', { className: 'how' }, `숙련도 ${x.skill} · ${bits.join(' ')}`);
    if (ah) e.append(' · ', el('span', { className: 'gold', textContent: `도안 경매장 ${money(ah)}` }), gain > 0 ? ` (${Math.ceil(ah / gain).toLocaleString()}번 만들면 본전)` : '');
    return e;
  }

  function mixCandidates(stock) {
    const share = num('mix-share', 1, 100, 10) / 100, buy = $('mix-buy').checked, keep = 1 - M.AH_CUT;
    return priced().map((r) => {
      const listed = r.resultListed || 0, sale = saleNow(r.result.id);
      if (listed < 10 || !sale || skipped.has(r.recipe.spellId)) return null;
      const use = {}, bought = []; let cost = 0;
      for (const x of r.reagents) {
        if (stock[x.id] > 0) { use[x.id] = x.qty; cost += x.qty * (price(x.id) || 0) * keep; continue; }
        if (MATS[x.id] && !buy) return null;
        const each = buyNow(x);
        bought.push({ id: x.id, name: kor(x.name), qty: x.qty, each }); cost += x.qty * each;
      }
      if (!Object.keys(use).length) return null;
      const made = (r.result.qtyMin + r.result.qtyMax) / 2 || 1;
      const time = (window.HERB_CAST[r.recipe.spellId] || 3) / 3600; // 1회 제조 시간(시간 단위)
      return { r, use, bought, listed, made, time, gain: sale * made * keep - cost, cap: Math.max(1, Math.floor((listed * share) / made)) };
    }).filter(Boolean);
  }

  function drawMix() {
    const own = $('mix-source').value === 'own';
    $('mix-hours-box').hidden = own; $('bag').hidden = !own;
    const hours = own ? 0 : num('mix-hours', 0.1, 24, 1);
    const stock = own ? ownStock() : state.result ? M.haul(state.result.rows, hours, HERBS, $('rare').checked) : {};
    const worth = (q) => Object.entries(q).reduce((s, [id, n]) => s + n * (price(id) || 0), 0) * (1 - M.AH_CUT);
    // 지역 채집분은 시간당 1개가 안 되는 덤(검은 연꽃)도 평균값으로 넣어 순위의 금액과 맞춘다.
    const raw = own ? worth(stock) : state.result ? state.result.gold * hours : 0;
    const res = bestMix(stock, raw, hours), { picks } = res;
    const left = { ...stock }, shop = {};
    for (const p of picks) {
      for (const id in p.use) left[id] -= p.n * p.use[id];
      for (const b of p.bought) { const e = (shop[b.id] ??= { name: b.name, qty: 0, cost: 0 }); e.qty += p.n * b.qty; e.cost += p.n * b.qty * b.each; }
    }
    $('mix-title').textContent = own ? '가진 약초로 만드는 최적 조합' : `${state.zoneName || '선택한 지역'}에서 캔 약초의 최적 조합`;
    $('mix-sum').replaceChildren(...[['약초로만 팔면', raw], ['조합대로 만들면', raw + res.gain], ['더 버는 금액', res.gain]].map(([k, v]) => [k, money(v)]).concat([['제조 시간', clock(res.craft)]], own ? [] : [['채집과 제조를 합친 시간당', money(res.rate)]]).map(([k, v]) =>
      el('div', {}, el('dt', { textContent: k }), el('dd', { className: 'gold', textContent: v }))));

    $('mix').tBodies[0].replaceChildren(...(picks.length ? picks.map((p) => el('tr', {},
      el('td', {}, ...product(p.r.result.id, kor(p.r.result.name)), howTo(p.r, p.gain)),
      el('td', { className: 'n', textContent: `${p.n * p.made}개` }),
      el('td', {}, ...items(Object.entries(p.use).map(([id, q]) => [id, `${MATS[id] || id} ${q * p.n}`]))),
      el('td', { className: 'n up', textContent: `+${money(p.n * p.gain)}` }),
      el('td', { className: 'n', textContent: p.listed }),
      el('td', { className: 'n' }, el('button', { type: 'button', textContent: '빼기', ariaLabel: `${kor(p.r.result.name)} 빼기`, onclick() { skipped.add(p.r.recipe.spellId); saveSkipped(); } })),
    )) : [el('tr', {}, el('td', { colSpan: 6, textContent: !Object.keys(stock).length ? '약초 수량을 입력하세요.' : '지금 시세로는 약초를 그냥 파는 편이 낫습니다.' }))]));
    label($('mix'));

    const rest = Object.entries(left).filter(([, n]) => n > 0).sort((a, b) => b[1] * (price(b[0]) || 0) - a[1] * (price(a[0]) || 0));
    const buys = Object.entries(shop);
    $('mix-rest').replaceChildren(
      el('p', {}, el('strong', { textContent: '그냥 팔 약초: ' }), ...(rest.length ? items(rest.map(([id, n]) => [id, `${MATS[id] || id} ${n}`])) : ['없음'])),
      el('p', {}, el('strong', { textContent: '살 재료: ' }), ...(buys.length ? [...items(buys.map(([id, e]) => [id, `${e.name} ${e.qty}`])), ` (${money(buys.reduce((s, [, e]) => s + e.cost, 0))})`] : ['없음'])));
    if (!res.exact) $('mix-rest').append(el('p', { className: 'note', textContent: '경우의 수가 많아 최적에 아주 가까운 조합을 보여줍니다.' }));
    const names = state.recipes.filter((r) => skipped.has(r.recipe.spellId)).map((r) => kor(r.result.name));
    $('mix-skipped').replaceChildren(...(names.length ? [`뺀 제조법: ${names.join(', ')} `, el('button', { type: 'button', textContent: '모두 되돌리기', onclick() { skipped.clear(); saveSkipped(); } })] : []));
  }

  function drawBag() {
    $('bag').replaceChildren(...Object.entries(MATS).sort((a, b) => (HERBS[byId[b[0]]]?.skill ?? 301) - (HERBS[byId[a[0]]]?.skill ?? 301)).map(([id, name]) =>
      el('label', {}, item(id, name), el('input', { type: 'number', min: 0, step: 1, value: state.bag[id] || '', placeholder: '0', oninput() {
        const n = Math.floor(parseFloat(this.value)); if (n > 0) state.bag[id] = n; else delete state.bag[id];
        store.set('bag', state.bag); drawMix();
      } }))));
  }

  function drawAlchemy() {
    const herbOnly = $('herb-only').checked, liquid = $('liquid').checked;
    const herbIds = new Set([...Object.values(HERBS).map((h) => h.id), ...HYJAL.map((x) => x[0])]);
    const list = priced()
      .filter((r) => (!herbOnly || r.reagents.some((x) => herbIds.has(x.id))) && (!liquid || (r.resultListed || 0) >= 10))
      .map((r) => ({ r, ...margin(r) })).sort((a, b) => b.gain - a.gain);
    const tb = $('alch').tBodies[0];
    tb.replaceChildren(...list.slice(0, state.limit).map(({ r, cost, gain }) => el('tr', {},
      el('td', {}, ...product(r.result.id, kor(r.result.name)), howTo(r, gain)),
      el('td', {}, ...items(r.reagents.map((x) => [x.id, `${kor(x.name)} ${x.qty}`]))),
      el('td', { className: 'n', textContent: money(cost) }), el('td', { className: 'n', textContent: money(r.netValue) }),
      el('td', { className: 'n ' + (gain > 0 ? 'up' : 'down'), textContent: money(gain) }),
      el('td', { className: 'n', textContent: cost ? `${Math.round((gain / cost) * 100)}%` : '-' }),
      el('td', { className: 'n', textContent: r.resultListed ?? '-' }))));
    if (!list.length) tb.append(el('tr', {}, el('td', { colSpan: 7, textContent: '표시할 제작법이 없습니다.' })));
    label($('alch'));
    $('more').hidden = list.length <= state.limit;
  }

  function drawHyjal() {
    $('hyjal').replaceChildren(...HYJAL.map(([id, name]) => {
      const p = price(id);
      return el('label', {}, item(id, name), ` (개당 ${p ? money(p) : '시세 없음'})`, el('span', {}, el('input', { type: 'number', min: 0, value: state.hyjal[id] ?? 0, oninput() {
        state.hyjal[id] = Math.max(0, parseFloat(this.value) || 0); store.set('hyjal', state.hyjal); sumHyjal();
      } }), ' 개'));
    }));
    sumHyjal();
  }
  const sumHyjal = () => {
    put('hyjal-gold', money(HYJAL.reduce((s, [id]) => s + (state.hyjal[id] || 0) * (price(id) || 0), 0) * (1 - M.AH_CUT)));
  };

  // money.js(채광, 던전, 제작 탭)가 함께 쓰는 것들
  window.App = { house, market, regionName, $, API, M, COLORS, el, pic, thumb, put, icon, item, items, label, num, money, price, spike, saleNow, options, get, fetchPrices, reprice, state, store, mine, priceInput, showWay, copyWay };

  function pickFaction(f) {
    state.faction = f;
    for (const b of document.querySelectorAll('[data-faction]')) b.setAttribute('aria-pressed', b.dataset.faction === f);
    document.documentElement.dataset.side = f;
    load();
  }

  $('region').append(...Object.entries(REGIONS).map(([k, v]) => el('option', { value: k, textContent: v, selected: k === state.region })));
  const nameRegion = () => {
    for (const e of document.querySelectorAll('[data-region]')) e.textContent = regionName();
    document.title = `와우 포에버 수익 계산기 - ${regionName()} PvP 서버`;
  };
  $('region').onchange = () => { state.region = $('region').value; store.set('region', state.region); nameRegion(); load(); };
  nameRegion();
  for (const b of document.querySelectorAll('[data-faction]')) b.onclick = () => { store.set('side', b.dataset.faction); pickFaction(b.dataset.faction); };
  for (const f of FIELDS) $(f).addEventListener('change', () => {
    store.set('settings', Object.fromEntries(FIELDS.map((k) => [k, $(k)[prop(k)]])));
    showAdv(); state.manual = null; update();
  });
  // 좁은 화면에서 접히는 상세 설정. 접어 둔 채로도 기본값과 다른 것이 있는지 알 수 있게 한다.
  function showAdv() {
    const n = [...$('adv').querySelectorAll('input, select')].filter((e) => (e.type === 'checkbox' ? e.checked !== e.defaultChecked
      : e.options ? !e.selectedOptions[0]?.defaultSelected : e.value !== e.defaultValue)).length;
    $('adv-state').textContent = n ? `${n}개 변경됨` : '기본값';
  }
  $('adv-toggle').onclick = () => $('adv-toggle').setAttribute('aria-expanded', $('adv').classList.toggle('open'));
  showAdv();
  const MIX = ['mix-source', 'mix-hours', 'mix-share', 'mix-buy'], mixSaved = store.get('mix', {});
  for (const f of MIX) {
    const k = f === 'mix-buy' ? 'checked' : 'value';
    if (f in mixSaved) $(f)[k] = mixSaved[f];
    $(f).addEventListener('change', () => { store.set('mix', { ...store.get('mix', {}), [f]: $(f)[k] }); remix(); });
  }
  // 아이콘 툴팁. 마우스는 올리면, 터치는 아이콘을 누르면, 키보드는 제작품 이름에 초점이 가면 뜬다.
  const tip = el('div', { id: 'tip', role: 'tooltip', hidden: true });
  document.body.append(tip);
  const hideTip = () => { tip.hidden = true; tip.at = null; };
  function showTip(img) {
    const id = +img.dataset.item, herb = HERBS[byId[id]], p = price(id);
    const recipe = state.recipes.find((r) => r.result.id === id), used = recipe ? null : state.recipes.flatMap((r) => r.reagents).find((x) => x.id === id);
    const kind = herb ? `약초 · 약초채집 숙련도 ${herb.skill}` : MATS[id] ? '약초를 캘 때 나오는 재료' : recipe ? `연금술 숙련도 ${skillOf(recipe)}` : '제작 재료';
    tip.replaceChildren(
      el('img', { src: img.src, alt: '', width: 40, height: 40, referrerPolicy: 'no-referrer' }),
      el('div', {}, el('strong', { textContent: MATS[id] || (recipe || used ? kor((recipe?.result || used).name) : window.ITEM_NAMES[id] || '') }), el('div', { className: 'dim', textContent: kind }),
        recipe ? el('div', { className: 'fx', textContent: effect(id) || '다른 제작에 쓰는 재료' }) : null,
        p ? el('div', { className: 'gold', textContent: `개당 ${money(p)}` }) : null));
    tip.hidden = false; tip.at = img;
    const a = img.getBoundingClientRect(), b = tip.getBoundingClientRect(), W = document.documentElement.clientWidth;
    tip.style.left = `${Math.max(8, Math.min(a.left, W - b.width - 8))}px`;
    tip.style.top = `${a.bottom + 8 + b.height > innerHeight && a.top > b.height + 8 ? a.top - b.height - 8 : a.bottom + 8}px`;
  }
  const iconAt = (e) => e.target.closest?.('.ic');
  let touch = false;
  document.addEventListener('pointerdown', (e) => { touch = e.pointerType !== 'mouse'; }, true);
  document.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') { const i = iconAt(e); if (i) showTip(i); else if (tip.at) hideTip(); } });
  document.addEventListener('click', (e) => {
    const i = touch && iconAt(e);
    if (!i) { hideTip(); return; }
    if (!i.closest('button')) e.preventDefault(); // 링크나 체크박스 대신 설명만 띄운다. 지역 목록은 선택도 함께 된다.
    if (tip.at === i) hideTip(); else showTip(i);
  }, true);
  document.addEventListener('focusin', (e) => { const i = !touch && e.target.matches?.('a.it:focus-visible') && e.target.querySelector('.ic'); if (i) showTip(i); else if (!touch) hideTip(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });
  document.addEventListener('scroll', hideTip, true);

  drawBag();
  for (const b of document.querySelectorAll('[data-sort]')) b.onclick = () => { state.sort = b.dataset.sort; store.set('sort', state.sort); rankMix(); drawRank(); $('rank').scrollTop = 0; };
  $('copy-way').onclick = () => copyWay();
  $('refresh').onclick = () => load(true);
  $('auto').onclick = () => { state.manual = null; drawZone(); };
  $('herb-only').onchange = $('liquid').onchange = () => { state.limit = FIRST; drawAlchemy(); };
  $('more').onclick = () => { state.limit += 40; drawAlchemy(); };
  pickFaction(state.faction === 'horde' ? 'horde' : 'alliance');
})();
