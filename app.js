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
  const FIELDS = ['skill', 'level', 'mount', 'gather', 'competition', 'detour', 'basis', 'kelp'];
  const saved = store.get('settings', {});
  for (const f of FIELDS) if (f in saved) { if (f === 'kelp') $(f).checked = saved[f]; else $(f).value = saved[f]; }

  const state = {
    faction: store.get('side', 'alliance'), prices: {}, recipes: [], asOf: null, loadedAt: {}, cache: {},
    mine: store.get('mine', { horde: {}, alliance: {} }), zone: store.get('zone', null), manual: null,
    ranking: [], limit: 20, hyjal: store.get('hyjal', {}), loadId: 0,
    sort: store.get('sort', 'herb'), bag: store.get('bag', {}), result: null, zoneName: '',
  };

  const slugOf = (n) => n.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const kor = (n) => KO[slugOf(n)] || n;
  const el = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids.filter((k) => k != null));
    return e;
  };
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
  const silver = (c) => String(+(c / 100).toFixed(2));

  const map = window.WorldMap($('map'), { onPick: (slug) => pickZone(slug) });
  const pickZone = (slug) => { state.zone = slug; state.manual = null; store.set('zone', slug); drawRank(); drawZone(); map.focus(); };
  $('map-all').onclick = () => map.reset(); $('map-zone').onclick = () => map.focus();
  $('map-in').onclick = () => map.zoom(1.6); $('map-out').onclick = () => map.zoom(1 / 1.6);

  const mine = () => state.mine[state.faction];
  const price = (id) => {
    if (mine()[id] != null) return mine()[id];
    const p = state.prices[id];
    return p ? p[$('basis').value] ?? p.median ?? p.minBuyout : null;
  };
  // 지금 최저가가 7일 중간값보다 40% 넘게 비싸면 일시적 급등으로 본다.
  const spike = (id) => { const p = state.prices[id]; return !!(p && p.median7d && p.minBuyout > p.median7d * 1.4); };
  const options = () => ({
    mount: +$('mount').value, gather: num('gather', 1, 600, 15),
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
      const [id, median, minBuyout, quantity, median7d] = line.split(':').map((x) => (x === '' ? null : +x));
      if (id) prices[id] = { median, minBuyout, quantity, median7d };
    }
    return { prices, asOf: +head[2] * 1000 };
  }

  async function get(url, type) {
    const r = await fetch(url);
    if (r.status === 429) throw new Error(`요청 한도를 넘었습니다. ${r.headers.get('retry-after') || 60}초 뒤에 새로고침하세요`);
    if (!r.ok) throw new Error(`시세 서버가 ${r.status} 오류를 돌려줬습니다`);
    return r[type]();
  }

  async function load(force) {
    const f = state.faction, id = ++state.loadId;
    const hit = state.cache[f];
    if (!force && hit && Date.now() - hit.at < 15 * 60e3) return apply(hit);
    status('시세를 불러오는 중');
    const market = `forever.pvp.${f}.kr`;
    const [table, craft] = await Promise.allSettled([
      get(`${API}/pricetable/${market}`, 'text').then(parseTable), get(`${API}/crafting/${market}?profession=Alchemy`, 'json'),
    ]);
    if (id !== state.loadId) return; // 그사이 진영을 바꿨다
    if (table.status === 'rejected') {
      if (hit) apply(hit); else apply({ prices: {}, recipes: [], asOf: null });
      const why = table.reason instanceof TypeError ? '인터넷 연결을 확인하세요' : table.reason.message;
      return status(`시세를 불러오지 못했습니다. ${why}.`, true);
    }
    const { prices, asOf } = table.value;
    const ok = craft.status === 'fulfilled';
    const entry = { at: Date.now(), prices, asOf, recipes: ok ? craft.value.recipes : [], page: ok && craft.value.attribution?.url };
    if (ok) state.cache[f] = entry;
    apply(entry);
    if (!ok) status('약초 시세는 받았지만 연금술 시세를 불러오지 못했습니다. 새로고침하세요.', true);
  }

  function apply(e) {
    Object.assign(state, { prices: e.prices, recipes: e.recipes, asOf: e.asOf, manual: null });
    if (e.page && /^https:\/\/ahledger\.com\//.test(e.page)) $('ahl').href = e.page;
    if (e.asOf) {
      const h = (Date.now() - new Date(e.asOf)) / 36e5;
      const age = h < 1 ? '1시간 이내' : h < 48 ? `${Math.round(h)}시간 전` : `${Math.round(h / 24)}일 전`;
      status(`경매장 스캔: ${age}` + (h > 48 ? '. 지금 가격과 다를 수 있습니다' : ''), h > 48);
    } else status('이 경매장의 시세가 없습니다', true);
    update();
  }

  function update() {
    const opt = options(), level = num('level', 1, 60, 60);
    state.ranking = ZONES
      .filter((z) => parseInt(z.level || '1', 10) <= level)
      .map((z) => ({ z, r: M.best(z, eligible(z), HERBS, price, opt) }))
      .filter((x) => x.r && x.r.gold > 0)
      .sort((a, b) => b.r.gold - a.r.gold);
    if (!state.ranking.some((x) => x.z.slug === state.zone)) { state.zone = state.ranking[0]?.z.slug || null; state.manual = null; }
    rankMix(); drawRank(); drawZone(); drawAlchemy(); drawHyjal();
  }

  // 한 시간 채집분으로 최적 조합을 만들어 팔 때의 수익. 약초 수익에 물약으로 더 버는 금액을 더한다.
  function potionIncome(r) {
    const stock = M.haul(r.rows, 1, HERBS), items = mixCandidates(stock), plan = window.PotionPlanner.plan(items, stock);
    const names = items.map((x, i) => ({ name: kor(x.r.result.name), v: plan.counts[i] * x.gain })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).map((x) => x.name);
    return { total: r.gold + plan.gain, names };
  }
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
      const herbs = r.rows.map((x) => HERBS[x.slug].name).join(', ');
      const made = mix.names.length ? mix.names.slice(0, 2).join(', ') + (mix.names.length > 2 ? ` 외 ${mix.names.length - 2}종` : '') : '물약보다 약초로 파는 편이 이득';
      const b = el('button', { type: 'button', onclick: () => pickZone(z.slug) },
        el('span', { className: 'no', textContent: i + 1 }),
        el('span', { className: 'zn' }, z.name + ' ', el('span', { textContent: z.level })),
        el('span', { className: 'gold', textContent: money(byPotion() ? mix.total : r.gold) }),
        el('span', { className: 'hb', textContent: byPotion() ? `${made} · 약초로만 ${money(r.gold)}` : herbs }));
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
      tb.replaceChildren(); state.result = null; state.zoneName = ''; drawMix(); return;
    }
    const { z } = hit, opt = options();
    let set = hit.r.herbs, r = hit.r;
    if (state.manual) { set = state.manual; r = M.simulate(z, set, HERBS, price, opt, M.twoOpt(M.subset(z, set))); }
    const color = Object.fromEntries(Object.keys(z.herbs).map((h, i) => [h, COLORS[i % COLORS.length]]));

    $('zone-h').textContent = z.name;
    $('zone-gold').textContent = `시간당 ${money(r.gold)}`;
    $('facts').replaceChildren(...[
      ['지역 레벨', z.level || '-'], ['한 바퀴', set.size ? `${Math.round(r.lap / 60)}분` : '-'],
      ['동선', `${(r.metres / 1000).toFixed(1)}km`], ['시간당 채집', `${Math.round(r.nodes)}회`], ['물약으로 만들면', `시간당 ${money(potionIncome(r).total)}`],
    ].map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));

    map.show(z, r.path.map(([x, y, h]) => ({ x, y, color: color[h], big: h === 'black-lotus', label: `${HERBS[h].name} ${x}, ${y}` })));
    $('map-credit').replaceChildren('좌표와 지도: ', el('a', { href: `https://metabot.gg/ko_KR/wow-forever/zones/${z.slug}`, textContent: `MetaBot.GG ${z.name}` }), '. 휠이나 두 손가락으로 확대하고 끌어서 옮깁니다. 점에 마우스를 올리면 좌표가 나옵니다.');

    const rows = Object.fromEntries(r.rows.map((x) => [x.slug, x]));
    tb.replaceChildren(...eligible(z).sort((a, b) => (rows[b]?.income ?? -1) - (rows[a]?.income ?? -1)).map((h) => {
      const id = HERBS[h].id, on = set.has(h), p = price(id);
      const box = el('input', { type: 'checkbox', checked: on, onchange() {
        const s = new Set(set); if (this.checked) s.add(h); else s.delete(h); state.manual = s; drawZone();
      } });
      const dot = el('span', { className: 'dot' }); dot.style.background = color[h];
      return el('tr', { className: on ? '' : 'off' },
        el('td', {}, el('label', {}, box, dot, HERBS[h].name, spike(id) ? el('span', { className: 'spike', textContent: '급등', title: `지금 최저가 ${money(state.prices[id].minBuyout)}, 7일 중간값 ${money(state.prices[id].median7d)}` }) : null)),
        el('td', { className: 'n dim', textContent: `${z.herbs[h].pins.length}곳 중 ${z.herbs[h].up}곳` }),
        el('td', { className: 'n' }, priceInput(id, HERBS[h].name, p), ' 실버'),
        el('td', { className: 'n', textContent: on ? `${rows[h].qty < 10 ? rows[h].qty.toFixed(1) : Math.round(rows[h].qty)}개` : '-' }),
        el('td', { className: 'n gold', textContent: on ? money(rows[h].income) : '-' }));
    }));
    state.result = r; state.zoneName = z.name; drawMix();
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
  const priced = () => state.recipes.filter((r) => r.netValue != null && r.cost != null && !r.unpriced?.length);

  // 물약 조합: 캔 약초를 어떤 물약 몇 개에 나눠 쓰고 무엇을 그냥 팔지 정한다.
  const VIALS = new Set([3371, 3372, 8925, 18256]); // 병은 API가 준 구매가를 그대로 쓴다
  const MATS = { ...Object.fromEntries(Object.values(HERBS).map((h) => [h.id, h.name])), 2452: '토끼엉겅퀴풀', 8153: '야생덩굴', ...Object.fromEntries(HYJAL) };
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
        bought.push({ name: kor(x.name), qty: x.qty, each }); cost += x.qty * each;
      }
      if (!Object.keys(use).length) return null;
      const made = (r.result.qtyMin + r.result.qtyMax) / 2 || 1;
      return { r, use, bought, listed, made, gain: sale * made * keep - cost, cap: Math.max(1, Math.floor((listed * share) / made)) };
    }).filter(Boolean);
  }

  function drawMix() {
    const own = $('mix-source').value === 'own';
    $('mix-hours-box').hidden = own; $('bag').hidden = !own;
    const stock = own ? ownStock() : state.result ? M.haul(state.result.rows, num('mix-hours', 0.1, 24, 1), HERBS) : {};
    const items = mixCandidates(stock), res = window.PotionPlanner.plan(items, stock);
    const picks = items.map((x, i) => ({ ...x, n: res.counts[i] })).filter((x) => x.n > 0).sort((a, b) => b.n * b.gain - a.n * a.gain);
    const worth = (q) => Object.entries(q).reduce((s, [id, n]) => s + n * (price(id) || 0), 0) * (1 - M.AH_CUT);
    const left = { ...stock }, shop = {};
    for (const p of picks) {
      for (const id in p.use) left[id] -= p.n * p.use[id];
      for (const b of p.bought) { const e = (shop[b.name] ??= { qty: 0, cost: 0 }); e.qty += p.n * b.qty; e.cost += p.n * b.qty * b.each; }
    }
    // 지역 채집분은 시간당 1개가 안 되는 덤(검은 연꽃)도 평균값으로 넣어 순위의 금액과 맞춘다.
    const raw = own ? worth(stock) : state.result ? state.result.gold * num('mix-hours', 0.1, 24, 1) : 0;
    $('mix-title').textContent = own ? '가진 약초로 만드는 최적 조합' : `${state.zoneName || '선택한 지역'}에서 캔 약초의 최적 조합`;
    $('mix-sum').replaceChildren(...[['약초로만 팔면', raw], ['조합대로 만들면', raw + res.gain], ['더 버는 금액', res.gain]].map(([k, v]) =>
      el('div', {}, el('dt', { textContent: k }), el('dd', { className: 'gold', textContent: money(v) }))));

    $('mix').tBodies[0].replaceChildren(...(picks.length ? picks.map((p) => el('tr', {},
      el('td', {}, kor(p.r.result.name), howTo(p.r, p.gain)),
      el('td', { className: 'n', textContent: `${p.n * p.made}개` }),
      el('td', { textContent: Object.entries(p.use).map(([id, q]) => `${MATS[id] || id} ${q * p.n}`).join(', ') }),
      el('td', { className: 'n up', textContent: `+${money(p.n * p.gain)}` }),
      el('td', { className: 'n', textContent: p.listed }),
      el('td', { className: 'n' }, el('button', { type: 'button', textContent: '빼기', ariaLabel: `${kor(p.r.result.name)} 빼기`, onclick() { skipped.add(p.r.recipe.spellId); saveSkipped(); } })),
    )) : [el('tr', {}, el('td', { colSpan: 6, textContent: !Object.keys(stock).length ? '약초 수량을 입력하세요.' : '지금 시세로는 약초를 그냥 파는 편이 낫습니다.' }))]));

    const rest = Object.entries(left).filter(([, n]) => n > 0).sort((a, b) => b[1] * (price(b[0]) || 0) - a[1] * (price(a[0]) || 0));
    const buys = Object.entries(shop);
    $('mix-rest').replaceChildren(
      el('p', {}, el('strong', { textContent: '그냥 팔 약초: ' }), rest.map(([id, n]) => `${MATS[id] || id} ${n}`).join(', ') || '없음'),
      el('p', {}, el('strong', { textContent: '살 재료: ' }), buys.length ? `${buys.map(([n, e]) => `${n} ${e.qty}`).join(', ')} (${money(buys.reduce((s, [, e]) => s + e.cost, 0))})` : '없음'));
    if (!res.exact) $('mix-rest').append(el('p', { className: 'note', textContent: '경우의 수가 많아 최적에 아주 가까운 조합을 보여줍니다.' }));
    const names = state.recipes.filter((r) => skipped.has(r.recipe.spellId)).map((r) => kor(r.result.name));
    $('mix-skipped').replaceChildren(...(names.length ? [`뺀 제조법: ${names.join(', ')} `, el('button', { type: 'button', textContent: '모두 되돌리기', onclick() { skipped.clear(); saveSkipped(); } })] : []));
  }

  function drawBag() {
    $('bag').replaceChildren(...Object.entries(MATS).sort((a, b) => (HERBS[byId[b[0]]]?.skill ?? 301) - (HERBS[byId[a[0]]]?.skill ?? 301)).map(([id, name]) =>
      el('label', {}, name, el('input', { type: 'number', min: 0, step: 1, value: state.bag[id] || '', placeholder: '0', oninput() {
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
      el('td', {}, kor(r.result.name), howTo(r, gain)),
      el('td', { textContent: r.reagents.map((x) => `${kor(x.name)} ${x.qty}`).join(', ') }),
      el('td', { className: 'n', textContent: money(cost) }), el('td', { className: 'n', textContent: money(r.netValue) }),
      el('td', { className: 'n ' + (gain > 0 ? 'up' : 'down'), textContent: money(gain) }),
      el('td', { className: 'n', textContent: cost ? `${Math.round((gain / cost) * 100)}%` : '-' }),
      el('td', { className: 'n', textContent: r.resultListed ?? '-' }))));
    if (!list.length) tb.append(el('tr', {}, el('td', { colSpan: 7, textContent: '표시할 제작법이 없습니다.' })));
    $('more').hidden = list.length <= state.limit;
  }

  function drawHyjal() {
    $('hyjal').replaceChildren(...HYJAL.map(([id, name]) => {
      const p = price(id);
      return el('label', {}, `${name} (개당 ${p ? money(p) : '시세 없음'})`, el('span', {}, el('input', { type: 'number', min: 0, value: state.hyjal[id] ?? 0, oninput() {
        state.hyjal[id] = Math.max(0, parseFloat(this.value) || 0); store.set('hyjal', state.hyjal); sumHyjal();
      } }), ' 개'));
    }));
    sumHyjal();
  }
  const sumHyjal = () => {
    $('hyjal-gold').textContent = money(HYJAL.reduce((s, [id]) => s + (state.hyjal[id] || 0) * (price(id) || 0), 0) * (1 - M.AH_CUT));
  };

  function pickFaction(f) {
    state.faction = f;
    for (const b of document.querySelectorAll('[data-faction]')) b.setAttribute('aria-pressed', b.dataset.faction === f);
    load();
  }

  for (const b of document.querySelectorAll('[data-faction]')) b.onclick = () => { store.set('side', b.dataset.faction); pickFaction(b.dataset.faction); };
  for (const f of FIELDS) $(f).addEventListener('change', () => {
    store.set('settings', Object.fromEntries(FIELDS.map((k) => [k, k === 'kelp' ? $(k).checked : $(k).value])));
    state.manual = null; update();
  });
  const MIX = ['mix-source', 'mix-hours', 'mix-share', 'mix-buy'], mixSaved = store.get('mix', {});
  for (const f of MIX) {
    const k = f === 'mix-buy' ? 'checked' : 'value';
    if (f in mixSaved) $(f)[k] = mixSaved[f];
    $(f).addEventListener('change', () => { store.set('mix', { ...store.get('mix', {}), [f]: $(f)[k] }); remix(); });
  }
  drawBag();
  for (const b of document.querySelectorAll('[data-sort]')) b.onclick = () => { state.sort = b.dataset.sort; store.set('sort', state.sort); rankMix(); drawRank(); $('rank').scrollTop = 0; };
  $('refresh').onclick = () => load(true);
  $('auto').onclick = () => { state.manual = null; drawZone(); };
  $('herb-only').onchange = $('liquid').onchange = () => { state.limit = 20; drawAlchemy(); };
  $('more').onclick = () => { state.limit += 40; drawAlchemy(); };
  pickFaction(state.faction === 'horde' ? 'horde' : 'alliance');
})();
