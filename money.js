// 탭 전환과 채광, 던전, 무두질·사냥, 마법부여, 제작, 비교 화면. 시세와 공통 함수는 app.js의 window.App에서 가져온다.
(() => {
  const { house, market, regionName, $, API, M, COLORS, el, pic, thumb, put, icon, item, items, label, num, money, price, spike, saleNow, options, get, fetchPrices, reprice, state, store, mine, priceInput, showWay, copyWay, alchPlans, plansOf, hourPlan, drawHour, planRow, vendor, clock, attachWeek, weekBasis } = window.App;
  const ORE = window.ORE_DATA, F = window.FARM_DATA, T = window.TRADE_DATA, NAMES = window.ITEM_NAMES, BOOK = window.CRAFT_RECIPES;
  const G = 10000, KEEP = 1 - M.AH_CUT;
  const nameOf = (id, fallback) => NAMES[id] || fallback || `아이템 ${id}`;
  const gold = (g) => `${Math.round(g)}골드`;
  const span = (x) => (x.lo === x.hi ? gold(x.lo) : `${Math.round(x.lo)}~${gold(x.hi)}`);
  const td = (cls, ...kids) => el('td', { className: cls }, ...kids);
  const shot = (art) => el('img', { className: 'shot', src: `img/dg-${art}.webp`, alt: '', width: 640, height: 244, loading: 'lazy' });
  // 시간당 골드의 범위를 막대로 그린다. top은 표에서 가장 큰 값.
  const bar = (lo, hi, top) => {
    const e = el('span', { className: 'bar' }, el('i')), a = Math.max(0, (lo / top) * 100), b = Math.min(100, (hi / top) * 100);
    e.firstChild.style.cssText = `left:${lo === hi ? 0 : a}%;width:${lo === hi ? b : b - a}%`; e.ariaHidden = 'true'; return e;
  };
  const note = (text) => (text ? el('div', { className: 'how' }, text) : null);
  const links = (keys) => keys.flatMap((k, i) => [i ? ', ' : '', el('a', { href: F.sources[k][1], target: '_blank', rel: 'noopener', textContent: F.sources[k][0] })]);
  const fill = (id, rows, empty) => {
    const t = $(id), n = t.tHead.rows[0].cells.length;
    t.tBodies[0].replaceChildren(...(rows.length ? rows : [el('tr', {}, el('td', { colSpan: n, textContent: empty || '표시할 것이 없습니다.' }))]));
    label(t);
  };

  // data-pic이 달린 제목과 탭에 그림을 붙인다. 제목 글자는 나중에 바뀌기도 하므로 배경 그림으로 넣는다.
  for (const e of document.querySelectorAll('[data-pic]')) e.style.setProperty('--pic', `url("https://render.worldofwarcraft.com/us/icons/56/${e.dataset.pic}.jpg")`);

  /* ---------- 탭 ---------- */
  // 배경 그림을 고르려고 <html>에도 data-tab을 붙이므로 탭 단추만 고른다
  const BUTTONS = [...document.querySelectorAll('.tabs [data-tab]')], TABS = BUTTONS.map((b) => b.dataset.tab);
  let tab = null;
  function show(name, push) {
    tab = TABS.includes(name) ? name : 'all';
    for (const b of BUTTONS) {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1;
      $(`p-${b.dataset.tab}`).hidden = !on;
      if (on) { // 좁은 화면에서 탭 줄만 옆으로 민다. 페이지는 움직이지 않는다
        const bar = b.parentElement, left = b.offsetLeft - bar.offsetLeft;
        if (left < bar.scrollLeft) bar.scrollLeft = left - 8; else if (left + b.offsetWidth > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = left + b.offsetWidth - bar.clientWidth + 8;
      }
    }
    document.querySelector('.settings').hidden = tab !== 'herb' && tab !== 'ore';
    document.documentElement.dataset.tab = tab;
    store.set('tab', tab);
    // '#all'처럼 쓰면 같은 id의 표로 화면이 내려가므로 빗금을 넣는다
    if (push && fromHash() !== tab) history.pushState(null, '', `#/${tab}`);
    draw();
  }
  for (const b of BUTTONS) b.onclick = () => show(b.dataset.tab, true);
  document.querySelector('.tabs').addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!step) return;
    e.preventDefault(); show(TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length], true); $(`t-${tab}`).focus();
  });
  const fromHash = () => location.hash.replace(/^#\/?/, '');
  window.addEventListener('popstate', () => show(fromHash() || 'all'));
  const go = (name, text = '자세히') => el('button', { type: 'button', textContent: text, onclick() { show(name, true); scrollTo(0, 0); } });

  /* ---------- 채광 ---------- */
  const RICH = 275, CRYSTAL = 12363;
  // 숙련도가 275보다 낮으면 풍부한 토륨 광맥을 못 캐므로 토륨 광맥을 절반만 세고 신비한 수정을 뺀다.
  const poor = {
    herbs: { ...ORE.herbs, thorium: { ...ORE.herbs.thorium, extra: ORE.herbs.thorium.extra.filter(([id]) => id !== CRYSTAL) } },
    zones: ORE.zones.map((z) => (z.herbs.thorium ? { ...z, herbs: { ...z.herbs, thorium: { ...z.herbs.thorium, up: z.herbs.thorium.up / 2 } } } : z)),
  };
  const ore = { ranking: [], zone: store.get('ore-zone', null), run: 0, map: null, old: true }; // old면 탭을 열 때 다시 계산한다
  const oreSet = () => (num('ore-skill', 1, 400, 300) < RICH ? poor : ORE);
  const oreOptions = () => { const o = options(); return { ...o, gather: o.gather + 8, rare: false }; };
  async function rankOre() {
    const run = ++ore.run, skill = num('ore-skill', 1, 400, 300), level = num('level', 1, 60, 60), opt = oreOptions(), { herbs, zones } = oreSet();
    const list = []; let last = performance.now();
    for (const z of zones) {
      if (parseInt(z.level || '1', 10) > level) continue;
      const r = M.best(z, Object.keys(z.herbs).filter((h) => herbs[h].skill <= skill), herbs, price, opt);
      if (r && r.gold > 0) list.push({ z, r });
      if (performance.now() - last > 40) { await pause(); if (run !== ore.run || tab !== 'ore') return; last = performance.now(); }
    }
    ore.old = false; ore.ranking = list.sort((a, b) => b.r.gold - a.r.gold); saveBest('ore', list, (x) => x.r.gold); keepRoutes();
    if (!list.some((x) => x.z.slug === ore.zone)) ore.zone = list[0]?.z.slug || null;
    draw();
  }
  const pickOre = (slug) => { ore.zone = slug; store.set('ore-zone', slug); drawOre(); ore.map.focus(); };
  function drawOre() {
    if (!ore.map) { // 지도 그림은 탭을 처음 열 때 받는다
      ore.map = window.WorldMap($('ore-map'), { onPick: pickOre });
      $('ore-in').onclick = () => ore.map.zoom(1.6); $('ore-out').onclick = () => ore.map.zoom(1 / 1.6);
      $('ore-all').onclick = () => ore.map.reset(); $('ore-zone').onclick = () => ore.map.focus();
    }
    const { herbs } = oreSet(), hit = ore.ranking.find((x) => x.z.slug === ore.zone);
    $('ore-rank').replaceChildren(...ore.ranking.map(({ z, r }, i) => {
      const b = el('button', { type: 'button', onclick: () => pickOre(z.slug) }, el('span', { className: 'pos' }, thumb(z), el('span', { className: 'no', textContent: i + 1 })), el('span', { className: 'zn' }, z.name + ' ', el('span', { textContent: z.level })),
        el('span', { className: 'gold', textContent: money(r.gold) }), el('span', { className: 'hb' }, ...items(r.rows.map((x) => [herbs[x.slug].id, herbs[x.slug].name]))));
      b.setAttribute('aria-current', z.slug === ore.zone); return el('li', {}, b);
    }));
    ore.map.places(ore.ranking.map(({ z, r }) => ({ z, label: `${z.name} 시간당 ${money(r.gold)}` })));
    if (!hit) {
      $('ore-h').textContent = !state.asOf ? '시세를 기다리는 중' : ore.old ? '채광 동선을 계산하는 중' : '표시할 지역이 없습니다'; $('ore-gold').textContent = ''; ore.map.clear(); showWay(null, [], herbs, 'ore-');
      for (const id of ['ore-facts', 'ore-credit', 'ore-extra']) $(id).replaceChildren(); fill('ores', []); return;
    }
    const { z, r } = hit, slugs = Object.keys(ORE.herbs), color = (h) => COLORS[slugs.indexOf(h)];
    $('ore-h').textContent = z.name; put('ore-gold', `시간당 ${money(r.gold)}`);
    $('ore-facts').replaceChildren(...[['지역 레벨', z.level || '-'], ['한 바퀴', `${Math.round(r.lap / 60)}분`], ['동선', `${(r.metres / 1000).toFixed(1)}km`], ['시간당 광맥', `${Math.round(r.nodes)}개`]]
      .map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));
    ore.map.show(z, r.path.map(([x, y, h]) => ({ x, y, color: color(h), label: `${herbs[h].name} ${x}, ${y}` })));
    $('ore-credit').textContent = '휠이나 두 손가락으로 확대하고 끌어서 옮깁니다. 점에 마우스를 올리면 좌표가 나옵니다.';
    showWay(z, r.path, herbs, 'ore-');
    fill('ores', r.rows.map((x) => {
      const o = herbs[x.slug], dot = el('span', { className: 'dot' }); dot.style.background = color(x.slug);
      return el('tr', {}, td('', el('span', { className: 'ore-name' }, dot, icon(o.id), o.name, spike(o.id) ? el('span', { className: 'spike', textContent: '급등', title: spike(o.id) }) : null)),
        td('n dim', `${z.herbs[x.slug].pins.length}곳 중 ${Math.round(z.herbs[x.slug].up)}곳`), td('n', priceInput(o.id, o.name, price(o.id)), ' 실버'),
        td('n', `${Math.round(x.qty)}개`), td('n gold', money(x.income)));
    }));
    const more = {};
    for (const x of r.rows) for (const [id, q] of herbs[x.slug].extra) more[id] = (more[id] || 0) + q * x.nodes;
    const worth = Object.entries(more).map(([id, n]) => ({ id: +id, n, v: n * (price(id) || 0) * KEEP })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
    $('ore-extra').replaceChildren(...items(worth.map((x) => [x.id, `${nameOf(x.id)} ${x.n < 10 ? x.n.toFixed(1) : Math.round(x.n)}개(${money(x.v)})`])), ' 수익 칸에 이미 들어 있습니다.');
  }

  /* ---------- 줄파락과 던전 ---------- */
  const zf = { on: new Set(store.get('zf-boss', F.zf.bosses.filter((b) => !b.event).map((b) => b.name))) };
  const runGold = (list) => list.reduce((s, b) => s + b.avg + F.zf.coin, 0);
  const routeGold = (i) => runGold(F.zf.bosses.filter(F.zf.routes[i][1]));
  $('zf-runs').value = store.get('zf-runs', 5);
  $('zf-runs').onchange = () => { store.set('zf-runs', +$('zf-runs').value); drawZf(); };
  $('zf-boss').replaceChildren(...F.zf.bosses.map((b) => el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: zf.on.has(b.name), onchange() {
    if (this.checked) zf.on.add(b.name); else zf.on.delete(b.name); store.set('zf-boss', [...zf.on]); drawZf();
  } }), `${b.name} `, el('span', { className: 'gold', textContent: money(b.avg * G) }))));
  function drawZf() {
    const run = runGold(F.zf.bosses.filter((b) => zf.on.has(b.name))), n = +$('zf-runs').value;
    put('zf-gold', money(run * n * G)); $('zf-run').textContent = `한 판 평균 ${money(run * G)}, 우두머리 ${zf.on.size}명`;
    fill('zf-routes', F.zf.routes.map(([name], i) => { const g = routeGold(i); return el('tr', {}, td('', name), td('n', money(g * G)), ...[5, 4, 3].map((k) => td('n gold', gold(g * k)))); }));
    const p = price(11178), shard = (p || 0) * KEEP;
    $('zf-shard').textContent = p ? `이 아이템들은 마력 추출하면 ${nameOf(11178)}이 나옵니다. 지금 ${regionName()} 시세로 수수료를 빼면 ${money(shard)}입니다. 상점가가 그보다 낮은 것만 추출하세요.` : '마력 추출 결정의 시세를 불러오면 비교해 드립니다.';
    fill('zf-items', F.zf.items.map(([name, boss, v, art]) => el('tr', {}, td('', pic(art, 32), el('div', {}, name)), td('dim', boss), td('n', money(v * G)), td('n', p ? money(shard) : '-'),
      td(p && shard > v * G ? 'up' : '', p ? (shard > v * G ? '마력 추출' : '상점') : '-'))));
  }
  const evidence = (x) => `${x.est ? '해외 어림' : '해외 기록'} ${x.date}`;
  function drawDungeons() {
    fill('dungeons', F.dungeons.map((d) => el('tr', {}, td('', shot(d.art), d.name, note(d.note)), td('n gold', span(d)), td('', d.who), td('dim', `${evidence(d)}, `, ...links(d.src)))));
  }

  /* ---------- 무두질, 사냥, 낚시 ---------- */
  // 해외에서 잰 속도와 드롭률에 고른 국가의 시세를 넣은 시간당 골드
  const korean = (x) => { const p = x.main && price(x.main); return p ? (p * KEEP * x.per * x.rate) / G + x.other : null; };
  function drawFarms(kinds) {
    for (const kind of kinds) {
      const rank = (x) => korean(x) ?? x.mid ?? (x.lo + x.hi) / 2;
      fill(kind, F.farms.filter((x) => x.kind === kind).sort((a, b) => rank(b) - rank(a)).map((x) => {
        const k = korean(x), chance = x.per < 1 ? `${+(x.per * 100).toFixed(1)}%` : `${x.per}개`;
        return el('tr', {}, td('', pic(x.ic), el('div', {}, x.name, note(`${x.where}${x.note ? `. ${x.note}` : ''}`))), td(k ? 'n gold' : 'n none', k ? `약 ${gold(k)}` : '-'), td('n', x.lo ? span(x) : '기록 없음'), td('', x.need),
          td('dim', ...(x.main ? [item(x.main, nameOf(x.main, x.mainName)), ` ${price(x.main) ? money(price(x.main)) : '시세 없음'}, 마리당 ${chance}, 시간당 ${x.rate}마리. `] : []), `${evidence(x)}, `, ...links(x.src)));
      }));
    }
  }

  /* ---------- 낚시 ---------- */
  const FISH = window.FISH_DATA, casts = () => num('fish-casts', 1, 400, 180);
  // 1개를 팔아 남는 쿠퍼. 상자와 조개는 열어서 나온 것을 파는 값이고, 요리는 상인 양념값을 뺀다.
  const netOf = (id) => (FISH.open[id] ? Object.entries(FISH.open[id].items).reduce((s, [k, pct]) => s + (saleNow(+k) || 0) * KEEP * pct / 100, 0) : (saleNow(+id) || 0) * KEEP);
  const cookedOf = (id) => {
    const [dish, extra] = FISH.cook[id] || [], sale = dish && saleNow(dish);
    return sale ? sale * KEEP - extra.reduce((s, x) => s + Math.min(state.prices[x]?.minBuyout ?? Infinity, vendor(x)), 0) : null;
  };
  // 지역마다 시간당 쿠퍼와, 많이 버는 순으로 늘어놓은 낚이는 것
  const fishZones = () => FISH.zones.map((z) => {
    const list = Object.entries(z.items).map(([id, pct]) => { const n = casts() * pct / 100; return { id: +id, n, v: n * netOf(id) }; }).sort((a, b) => b.v - a.v);
    return { z, list, total: list.reduce((s, x) => s + x.v, 0) };
  }).sort((a, b) => b.total - a.total);
  function drawFish() {
    if (!Object.keys(state.prices).length) return;
    const skill = num('fish-skill', 1, 450, 400), all = fishZones(), open = all.filter(({ z }) => !z.need || z.need <= skill);
    fill('fish-zones', open.map(({ z, list, total }) => el('tr', {}, td('', z.name, note(`${z.where}${z.part ? ' · 일부만 확인' : ` · 기록 ${z.n.toLocaleString()}마리`}`)), td('n gold', `약 ${money(total)}`, bar(total, total, all[0].total)),
      td('dim', ...items(list.filter((x) => x.v >= total * 0.05).slice(0, 4).map((x) => [x.id, `${nameOf(x.id)} ${x.n < 10 ? x.n.toFixed(1) : Math.round(x.n)}개(${money(x.v)})`]))),
      td('n', z.need == null ? '미확인' : z.need, z.need ? el('div', { className: 'aux' }, skill < z.need + 95 ? `놓치지 않으려면 ${z.need + 95}` : '놓치지 않음') : null))));
    const hidden = all.length - open.length;
    $('fish-hidden').textContent = hidden ? `숙련도가 모자라 ${hidden}곳을 숨겼습니다.` : '';
    const where = {};
    for (const z of FISH.zones) for (const [id, pct] of Object.entries(z.items)) (where[id] ||= []).push([z.name, pct]);
    const each = Object.keys(where).map((id) => ({ id: +id, raw: netOf(id), dish: cookedOf(id) })).sort((a, b) => Math.max(b.raw, b.dish ?? 0) - Math.max(a.raw, a.dish ?? 0));
    fill('fish-list', each.map(({ id, raw, dish }) => {
      const [made] = FISH.cook[id] || [], skillNeed = BOOK[made]?.[1], boxed = FISH.open[id];
      return el('tr', {}, td('', item(id, nameOf(id)), boxed ? note('열어서 나온 것을 파는 값') : null, !boxed && spike(id) ? el('span', { className: 'spike', textContent: '급등', title: spike(id) }) : null),
        td(`n ${dish == null || raw >= dish ? 'up' : ''}`, raw ? money(raw) : '시세 없음'), td(`n ${dish > raw ? 'up' : ''}`, dish == null ? '-' : money(dish)),
        td('', ...(made ? [item(made, nameOf(made)), note(`${skillNeed ? `요리 숙련도 ${skillNeed} · ` : ''}등록 ${(state.prices[made]?.quantity ?? 0).toLocaleString()}개`)] : ['-'])),
        td('n', boxed ? '-' : (state.prices[id]?.quantity ?? 0).toLocaleString()), td('dim', where[id].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, pct]) => `${n} ${pct}%`).join(', ')));
    }));
  }

  /* ---------- 응급치료 ---------- */
  const AID = window.AID;
  // 응급치료 제작 시세를 받아 둔 것이 있으면 지금 시세로 다시 계산한다. 툴팁도 이 목록을 쓴다.
  function aidPlans() {
    fetchCraft('First Aid');
    const now = recipesOf('First Aid');
    state.aid = now.recipes ? reprice(now.recipes) : [];
    const skill = num('aid-skill', 1, 400, 300);
    return plansOf(state.aid.filter((r) => (AID[r.result.id]?.skill ?? r.recipe.skillRequired ?? 0) <= skill && r.netValue != null && r.cost != null && !r.unpriced?.length), 'aid');
  }
  const thick = (p) => (p.r.resultListed || 0) >= 10;
  function drawAid() {
    const list = aidPlans().filter((p) => (!$('aid-liquid').checked || thick(p)) && (!$('aid-gain').checked || p.gain > 0)).sort((a, b) => (b.n > 0) - (a.n > 0) || (b.hourly ?? -1e15) - (a.hourly ?? -1e15) || b.gain - a.gain);
    craftState('First Aid', 'aid-state');
    drawHour('aid-hour', hourPlan(list));
    const how = (r) => {
      const x = AID[r.result.id]; if (!x) return null;
      const ah = x.book && state.prices[x.book]?.quantity !== 0 && state.prices[x.book]?.minBuyout;
      return el('div', { className: 'how' }, `숙련도 ${x.about ? '약 ' : ''}${x.skill} · ${x[state.faction] || x.how}`, ah ? el('span', { className: 'gold', textContent: ` · 도안 경매장 ${money(ah)}` }) : null);
    };
    fill('aid-list', list.map((p) => planRow(p, how(p.r))), recipesOf('First Aid').recipes ? '조건에 맞는 제작품이 없습니다. 위의 조건을 바꿔 보세요.' : ' ');
  }

  /* ---------- 요리 ---------- */
  // 요리마다 경매장에 파는 계산과 상인에게 파는 계산을 따로 하고, 고른 곳(기본은 1회 이익이 큰 곳)을 남긴다.
  function cookPlans() {
    fetchCraft('Cooking');
    const where = $('cook-where').value, skill = num('cook-skill', 1, 400, 300), liquid = $('cook-liquid').checked;
    const all = reprice(recipesOf('Cooking').recipes || []).filter((r) => r.cost != null && !r.unpriced?.length && skillAt(r) <= skill);
    const ah = new Map(plansOf(all.filter((r) => r.netValue != null && (!liquid || (r.resultListed || 0) >= 10)), 'cook').map((p) => [p.r, p]));
    const shop = new Map(plansOf(all, 'cook', window.SHOP_SELL).map((p) => [p.r, p]));
    return all.map((r) => {
      const a = ah.get(r), s = shop.get(r), p = where === 'ah' ? a : where === 'shop' ? s : a && s ? (a.gain > s.gain ? a : s) : a || s;
      if (!p) return null;
      const o = p === a ? s : a;
      return { ...p, where: p === a ? '경매장에 팔기' : '상인에게 팔기', other: o ? `${p === a ? '상인' : '경매장'}은 ${money(o.income)}` : null };
    }).filter(Boolean);
  }
  function drawCook() {
    const list = cookPlans().filter((p) => !$('cook-gain').checked || p.gain > 0).sort((a, b) => (b.n > 0) - (a.n > 0) || (b.hourly ?? -1e15) - (a.hourly ?? -1e15) || b.gain - a.gain);
    craftState('Cooking', 'cook-state');
    drawHour('cook-hour', hourPlan(list));
    fill('cook-list', list.map((p) => planRow(p, learnOf(p.r))), recipesOf('Cooking').recipes ? '조건에 맞는 요리가 없습니다. 위의 조건을 바꿔 보세요.' : ' ');
  }
  const AID_FIELDS = ['cook-skill', 'cook-where', 'cook-budget', 'cook-share', 'cook-setup', 'cook-gain', 'cook-liquid', 'fish-casts', 'fish-skill', 'aid-skill', 'aid-budget', 'aid-share', 'aid-setup', 'aid-gain', 'aid-liquid'], aidSaved = store.get('aid', {});
  for (const f of AID_FIELDS) {
    const k = $(f).type === 'checkbox' ? 'checked' : 'value';
    if (f in aidSaved) $(f)[k] = aidSaved[f];
    $(f).onchange = () => { store.set('aid', Object.fromEntries(AID_FIELDS.map((x) => [x, $(x)[$(x).type === 'checkbox' ? 'checked' : 'value']]))); draw(); };
  }

  /* ---------- 제작 ---------- */
  const crafts = {}; // 국가, 진영, 전문기술별 { at, recipes } 또는 { error }
  const recipesOf = (prof) => crafts[`${house()}/${prof}`];
  async function fetchCraft(prof) {
    const key = `${house()}/${prof}`, hit = crafts[key];
    // 실패한 것은 '다시 시도'나 새로고침을 눌러야 다시 받는다. 여기서 또 받으면 실패가 이어질 때 끝없이 요청한다.
    if (hit && (!hit.recipes || Date.now() - hit.at < 15 * 60e3)) return;
    crafts[key] = { busy: true };
    try { crafts[key] = { at: Date.now(), recipes: (await get(`${API}/crafting/${market()}?profession=${encodeURIComponent(prof)}`, 'json')).recipes }; } catch (e) {
      crafts[key] = { error: e instanceof TypeError ? '인터넷 연결을 확인하세요' : e.message };
    }
    draw();
  }
  // 제작 시세를 받는 중인지, 실패했는지 알려 준다
  function craftState(prof, stateId) {
    const now = recipesOf(prof);
    $(stateId).replaceChildren(...(now.recipes ? [] : now.error ? [`제작 시세를 불러오지 못했습니다. ${now.error}. `, el('button', { type: 'button', textContent: '다시 시도', onclick() { delete crafts[`${house()}/${prof}`]; draw(); } })] : ['제작 시세를 불러오는 중']));
  }
  const skillAt = (r) => BOOK[r.result.id]?.[1] ?? r.recipe.skillRequired ?? 0;
  const learnOf = (r) => {
    const [book, need] = BOOK[r.result.id] || [], ah = book && state.prices[book]?.quantity !== 0 && state.prices[book]?.minBuyout;
    return el('div', { className: 'how' }, `숙련도 ${need ? '' : '약 '}${skillAt(r)}${book ? ' · 도안 필요' : ''}`, ah ? el('span', { className: 'gold', textContent: ` · 도안 경매장 ${money(ah)}` }) : null);
  };
  function craftRows(prof, table, stateId, liquid, limit, skill) {
    const hit = recipesOf(prof);
    if (!hit) { fetchCraft(prof); }
    const now = recipesOf(prof);
    craftState(prof, stateId);
    if (!now.recipes) { fill(table, [], ' '); return 0; }
    // 연금술 탭과 같은 계산. 대기시간이 있어 한 번만 만드는 것은 시간당 이익 대신 1회 이익으로 줄을 세운다.
    const list = plansOf(reprice(now.recipes).filter((r) => r.netValue != null && r.cost != null && !r.unpriced?.length && skillAt(r) <= skill && (!liquid || (r.resultListed || 0) >= 10)))
      .sort((a, b) => (b.n > 0) - (a.n > 0) || (b.hourly ?? b.total) - (a.hourly ?? a.total) || b.gain - a.gain);
    fill(table, list.slice(0, limit).map((p) => planRow(p, learnOf(p.r))), '조건에 맞는 제작품이 없습니다.');
    return list.length;
  }
  const STEP = 20; let craftLimit = STEP;
  $('craft-prof').append(...F.crafts.map((p) => el('option', { value: p, textContent: F.profNames[p] })));
  const saved = store.get('craft', {});
  if (F.crafts.includes(saved.prof)) $('craft-prof').value = saved.prof;
  if (saved.skill) $('craft-skill').value = saved.skill;
  const drawCraft = () => { $('craft-more').hidden = craftRows($('craft-prof').value, 'craft', 'craft-state', $('craft-liquid').checked, craftLimit, num('craft-skill', 1, 400, 300)) <= craftLimit; };
  for (const id of ['craft-prof', 'craft-skill', 'craft-liquid']) $(id).onchange = () => { craftLimit = STEP; store.set('craft', { prof: $('craft-prof').value, skill: $('craft-skill').value }); drawCraft(); };
  $('craft-more').onclick = () => { craftLimit += 40; drawCraft(); };
  $('enchant-liquid').onchange = () => drawEnchant();
  function drawEnchant() {
    fill('mats', F.enchantMats.filter((id) => state.prices[id]).map((id) => {
      const p = state.prices[id], m = (v) => (v == null ? '-' : money(v));
      return el('tr', {}, td('', item(id, nameOf(id)), spike(id) ? el('span', { className: 'spike', textContent: '급등', title: spike(id) }) : null), td('n gold', m(p.minBuyout)), td('n', m(p.median7d)), td('n', m(p.median30d)), td('n', String(p.quantity ?? '-')));
    }), '시세를 기다리는 중입니다.');
    $('enchant-tip').replaceChildren('줄파락 우두머리 아이템은 대부분 상점에 파는 편이 낫습니다. ', go('dungeon', '아이템별 비교 보기'));
    craftRows('Enchanting', 'enchant', 'enchant-state', $('enchant-liquid').checked, 40, 400);
  }

  /* ---------- 거래·퀘스트 ---------- */
  const NEUTRAL = 0.85, MIN_LISTED = 20; // 중립 경매장은 수수료가 15%다
  const ask = (id) => mine()[id] ?? state.prices[id]?.minBuyout ?? null;
  const listed = (id) => String(state.prices[id]?.quantity ?? 0);
  // 계약서와 낼 물건을 모두 지금 최저가로 살 때. 둘 중 하나라도 매물이 없으면 뺀다.
  const writRows = () => T.writs.map(([id, tier, need, qty]) => {
    const a = ask(id), b = ask(need);
    if (a == null || b == null) return null;
    const cost = a + b * qty, [, , avg, max] = T.tiers[tier];
    return { id, tier, need, qty, a, b: b * qty, avg: avg - cost, max: max - cost };
  }).filter(Boolean).sort((x, y) => y.avg - x.avg);
  let writLimit = 10;
  const signed = (v) => td(`n ${v > 0 ? 'up' : 'down'}`, money(v));
  function drawWrits() {
    const all = writRows(), tier = $('writ-tier').value, win = all.filter((x) => x.avg > 0), sum = (k) => all.reduce((s, x) => s + Math.max(0, x[k]), 0) / G;
    $('writ-sum').textContent = all.length ? `지금 살 수 있는 계약서 ${all.length}종 중 ${win.length}종이 평균 보상으로도 남습니다. 모두 하면 평균 약 ${gold(sum('avg'))}, 보상이 늘 상한으로 나오면 ${gold(sum('max'))}입니다.` : '';
    const rows = all.filter((x) => (tier === '' || x.tier === +tier) && x.max > 0);
    fill('writs', rows.slice(0, writLimit).map((x) => el('tr', {},
      td('', item(x.need, `${nameOf(x.need)}${x.qty > 1 ? ` ${x.qty}개` : ''}`), note(`${T.tiers[x.tier][0]} · ${T.tiers[x.tier][1]}레벨부터`)),
      td('n', money(x.a)), td('n', money(x.b)), signed(x.avg), signed(x.max), td('n', `${listed(x.id)} / ${listed(x.need)}`))), Object.keys(state.prices).length ? '남는 계약서가 없습니다.' : '시세를 기다리는 중입니다.');
    $('writ-more').hidden = rows.length <= writLimit;
  }
  function drawFlips() {
    const horde = state.faction === 'horde';
    const rows = T.flips.filter((f) => horde || !f[5]).map((f) => ({ f, sale: saleNow(f[0]) })).filter((x) => x.sale != null).map((x) => ({ ...x, gain: x.sale * KEEP - x.f[1] })).filter((x) => x.gain > 0).sort((a, b) => b.gain - a.gain);
    fill('flips', rows.map(({ f: [id, cost, npc, where, stock, , cond], sale, gain }) => el('tr', {},
      td('', item(id, nameOf(id)), note(cond)), td('', where, note(`${npc} · ${stock ? `한 번에 ${stock}개만 팝니다` : '수량 제한 없음'}`)),
      td('n', money(cost)), td('n', money(sale * KEEP)), signed(gain), td('n', listed(id)))), Object.keys(state.prices).length ? '지금 남는 물건이 없습니다.' : '시세를 기다리는 중입니다.');
  }
  function drawFavor() {
    // 한 묶음을 채울 만큼 매물이 있는 재료 중 가장 싼 것으로 채운다
    const cost = T.crates.map(([id, favor, bundles]) => {
      const box = ask(id), best = bundles.map(([m, n]) => ({ m, n, c: (state.prices[m]?.quantity || 0) >= n ? ask(m) * n : Infinity })).sort((a, b) => a.c - b.c)[0];
      return { id, favor, box, ...best, per: box == null ? Infinity : (box + best.c) / favor };
    }).filter((x) => x.per < Infinity).sort((a, b) => a.per - b.per);
    fill('crates', cost.slice(0, 5).map((x) => el('tr', {}, td('', item(x.id, nameOf(x.id))), td('mat', ...items([[x.m, `${nameOf(x.m)} ${x.n}`]])), td('n', money(x.box + x.c)), td('n', String(x.favor)), td('n gold', money(x.per)), td('n', listed(x.id)))), '시세를 기다리는 중입니다.');
    if (!cost.length) { fill('favors', [], '시세를 기다리는 중입니다.'); return; }
    const rows = T.favors.map(([id, n]) => ({ id, n, sale: saleNow(id) })).filter((x) => x.sale != null && state.prices[x.id].quantity).map((x) => ({ ...x, gain: x.sale * KEEP - x.n * cost[0].per })).sort((a, b) => b.gain - a.gain);
    fill('favors', rows.map((x) => el('tr', {}, td('', item(x.id, nameOf(x.id))), td('n', String(x.n)), td('n', money(x.n * cost[0].per)), td('n', money(x.sale * KEEP)), signed(x.gain), td('n', listed(x.id)))),
      `${regionName()} 이 진영에는 지금 올라온 설계도가 없어 얼마에 팔릴지 알 수 없습니다. 호의 45짜리 하나를 얻는 데 약 ${money(45 * cost[0].per)}가 듭니다.`);
  }
  const others = {}; // 상대 진영 시세 { at, prices } 또는 { error }
  async function fetchOther(side) {
    const key = `${side}.${state.region}`;
    others[key] = { busy: true };
    try { others[key] = { at: Date.now(), ...await fetchPrices(side, state.region) }; } catch (e) {
      others[key] = { error: e instanceof TypeError ? '인터넷 연결을 확인하세요' : e.message };
    }
    draw();
  }
  function drawCross() {
    const side = state.faction === 'horde' ? 'alliance' : 'horde', key = `${side}.${state.region}`, us = state.faction === 'horde' ? '호드' : '얼라이언스', them = side === 'horde' ? '호드' : '얼라이언스';
    if (!others[key] || (others[key].at && Date.now() - others[key].at > 15 * 60e3)) fetchOther(side);
    const o = others[key];
    $('cross-h').textContent = `${us}에서 사서 ${them}에 팔기`;
    $('cross-state').replaceChildren(...(o.prices ? [] : o.error ? [`${them} 시세를 불러오지 못했습니다. ${o.error}. `, el('button', { type: 'button', textContent: '다시 시도', onclick() { delete others[key]; draw(); } })] : [`${them} 시세를 불러오는 중`]));
    if (!o.prices) { fill('cross', [], ' '); return; }
    attachWeek(o.prices, side);
    const rows = Object.keys(NAMES).map((id) => {
      const a = state.prices[id], b = o.prices[id];
      if (!a?.minBuyout || !b?.minBuyout || a.quantity < MIN_LISTED || b.quantity < MIN_LISTED) return null;
      const sale = Math.min(b.minBuyout, b[weekBasis()] ?? b.median7d ?? b.minBuyout) * NEUTRAL;
      return { id, buy: a.minBuyout, sale, gain: sale - a.minBuyout, a: a.quantity, b: b.quantity };
    }).filter((x) => x && x.gain >= 2000 && x.gain >= x.buy * 0.15).sort((x, y) => y.gain - x.gain);
    fill('cross', rows.slice(0, 10).map((x) => el('tr', {}, td('', item(x.id, nameOf(x.id))), td('n', money(x.buy)), td('n', money(x.sale)), signed(x.gain), td('n', `${x.a} / ${x.b}`))), Object.keys(state.prices).length ? '지금은 눈에 띄는 차이가 없습니다.' : '시세를 기다리는 중입니다.');
  }
  $('writ-tier').append(el('option', { value: '', textContent: '전체' }), ...T.tiers.map(([n, lv], i) => el('option', { value: i, textContent: `${n} (${lv}레벨부터)` })));
  $('writ-tier').onchange = () => { writLimit = 10; drawWrits(); };
  $('writ-more').onclick = () => { writLimit += 30; drawWrits(); };
  for (const p of document.querySelectorAll('[data-src]')) p.append('출처: ', ...links(p.dataset.src.split(' ')));

  /* ---------- 한눈에 비교 ---------- */
  const cooldown = (c) => {
    const sale = saleNow(c.make), cost = c.use.reduce((s, [id, n]) => { const p = price(id); return p == null ? NaN : s + n * p; }, 0);
    return sale == null || Number.isNaN(cost) ? null : sale * KEEP - cost;
  };
  function drawAll() {
    const { herb, potion, ore: top } = lastBest(), rows = [];
    const dug = (x, row) => { if (x) rows.push({ ...row, sub: x.zone, g: x.gold / G, why: `${regionName()} ${ago(x.at)} 시세, 동선 계산${x.rough ? '. 7일 시세를 받기 전이라 급등한 값이 섞였을 수 있습니다' : ''}` }); };
    dug(herb, { ic: 'trade_herbalism', art: 'hero-herb', name: '약초 캐서 그대로 팔기', need: '약초채집', tab: 'herb' });
    dug(potion, { ic: 'trade_alchemy', art: 'hero-herb', name: '약초 캐서 물약으로 팔기', need: '약초채집, 연금술', tab: 'herb' });
    dug(top, { ic: 'inv_pick_02', art: 'hero-ore', name: '광석 캐기', need: '채광', tab: 'ore' });
    const none = [!herb && go('herb', '약초채집 열기'), !top && go('ore', '채광 열기')].filter(Boolean);
    $('all-wait').hidden = !none.length;
    $('all-wait').replaceChildren(`${herb ? '광석 캐기는' : top ? '약초 캐기는' : '약초와 광석 캐기는'} 동선을 계산해야 금액이 나옵니다. 탭을 한 번 열면 계산해서 여기에도 넣습니다. `, ...none.flatMap((b) => [b, ' ']));
    const z = routeGold(0);
    rows.push({ art: 'dg-zulfarrak', name: '줄파락 솔로 네임드', sub: '우두머리 7명, 시간당 4~5판', lo: z * 4, hi: z * 5, need: '60레벨, 줄파락의 나무망치', why: '상점가(어느 서버나 같음)', tab: 'dungeon' });
    for (const d of F.dungeons.filter((x) => x.top)) rows.push({ art: `dg-${d.art}`, name: `${d.name} 솔로`, lo: d.lo, hi: d.hi, need: `60레벨 ${d.who === '아무나' ? '아무 직업' : d.who}`, why: evidence(d), tab: 'dungeon' });
    for (const x of F.farms.filter((f) => f.top)) {
      const k = korean(x), base = { ic: x.ic, art: x.art || 'dg-blackmaw', name: x.name, sub: x.where, need: x.need, tab: x.kind === 'fish' ? 'fish' : 'hunt' };
      rows.push(k ? { ...base, g: k, why: `${regionName()} 시세, ${evidence(x)} ${span(x)}` } : { ...base, lo: x.lo, hi: x.hi, mid: x.mid, why: evidence(x) });
    }
    const sea = Object.keys(state.prices).length ? fishZones()[0] : null;
    if (sea?.total) rows.push({ ic: 'inv_misc_fish_20', art: 'hero-fish', name: '물고기 낚아서 팔기', sub: sea.z.name, g: sea.total / G, need: '낚시', why: `${regionName()} 시세, 해외 어획 비율, 시간당 ${casts()}번 가정`, tab: 'fish' });
    const at = (x) => x.g ?? x.mid ?? (x.lo + x.hi) / 2;
    rows.sort((a, b) => at(b) - at(a));
    const top3 = rows.slice(0, 3), peak = Math.max(...rows.map((x) => x.hi ?? x.g)), much = (x) => (x.g != null ? `약 ${gold(x.g)}` : x.mid ? `평균 약 ${gold(x.mid)}` : span(x));
    $('podium').replaceChildren(...top3.map((x, i) => {
      const b = el('button', { type: 'button', onclick() { show(x.tab, true); scrollTo(0, 0); } }, el('img', { src: `img/${x.art}.webp`, alt: '' }), el('span', { className: 'medal', textContent: String(i + 1) }),
        el('span', { className: 'pt' }, el('strong', { textContent: x.name }), el('span', { textContent: x.sub || x.need }), el('span', { className: 'gold-big', textContent: much(x) })));
      return el('li', {}, b);
    }));
    fill('all', rows.map((x) => el('tr', {}, td('', x.ic ? pic(x.ic) : el('img', { className: 'pic', src: `img/${x.art}.webp`, alt: '', width: 40, height: 40 }), el('div', {}, x.name, note(x.sub))), td('n gold', much(x), bar(x.g ?? x.lo, x.g ?? x.hi, peak)), td('', x.need), td('dim', x.why), td('n', go(x.tab)))));
    fill('cd', F.cooldowns.map((c) => ({ c, v: cooldown(c) })).sort((a, b) => (b.v ?? 0) / b.c.hours - (a.v ?? 0) / a.c.hours).map(({ c, v }) => el('tr', {},
      td('', item(c.make, c.name), note(`${c.prof} · ${c.use.map(([id, n]) => `${nameOf(id)} ${n}`).join(', ')}`), note(c.note)), td(`n ${v > 0 ? 'up' : 'down'}`, v == null ? '시세 없음' : money(v)),
      td('n gold', v == null ? '-' : money((v * 168) / c.hours)), td('n', `${c.hours}시간`), td('n', String(state.prices[c.make]?.quantity ?? '-')))));
    const week = (prof) => { const [c, v] = F.cooldowns.filter((x) => x.prof === prof).map((x) => [x, cooldown(x)]).sort((a, b) => b[1] / b[0].hours - a[1] / a[0].hours)[0]; return v > 0 ? `${c.name}만 꾸준히 만들어도 1주일에 약 ${gold((v * 168) / c.hours / G)}입니다.` : ''; };
    const skins = F.farms.filter((x) => x.kind === 'skin').map((x) => korean(x)).filter(Boolean), firstAid = hourPlan(aidPlans().filter(thick)), dishes = hourPlan(cookPlans());
    const about = (x) => (x ? `시간당 약 ${gold(x.gold / G)}(${x.zone}).` : '탭을 열면 동선을 계산해 금액이 나옵니다.');
    $('prof').replaceChildren(...[
      ['약초채집', about(herb), 'herb'], ['연금술', `${potion ? `캔 약초를 물약으로 만들면 ${about(potion)} ` : ''}${week('연금술')}`, 'alch'],
      ['채광', `${about(top)} 신비한 수정이 나오느냐에 따라 크게 달라집니다.`, 'ore'],
      ['무두질', skins.length ? `${regionName()} 시세로 시간당 약 ${Math.round(Math.min(...skins))}~${gold(Math.max(...skins))}입니다. 해외 최고 기록은 63골드입니다.` : '해외 기록은 시간당 40~63골드입니다.', 'hunt'],
      ['낚시', sea?.total ? `아무 물가에서나 던지면 시간당 최고 약 ${gold(sea.total / G)}(${sea.z.name})로 추정합니다.` : '시세를 기다리는 중입니다.', 'fish'],
      ['응급치료', firstAid.steps.length ? `재료를 사서 만들면 첫 한 시간에 약 ${gold(firstAid.gain / G)}입니다. 매시간 되풀이할 수는 없습니다.` : recipesOf('First Aid').recipes ? '지금은 이익이 나는 제작품이 없습니다.' : '시세를 기다리는 중입니다.', 'aid'],
      ['요리', dishes.steps.length ? `재료를 사서 만들어 경매장이나 상인에게 팔면 첫 한 시간에 약 ${gold(dishes.gain / G)}입니다. 매시간 되풀이할 수는 없습니다.` : recipesOf('Cooking').recipes ? '지금은 이익이 나는 요리가 없습니다.' : '시세를 기다리는 중입니다.', 'cook'],
      ['마법부여', '시간당 기록이 없습니다. 마력 추출한 재료를 팔거나 오일, 마법 걸린 가죽을 만들어 팝니다.', 'enchant'],
      ['재봉술', `${week('재봉술')} 나머지는 제작품마다 다릅니다.`, 'craft', 'Tailoring'], ['가죽세공', `${week('가죽세공')} 나머지는 제작품마다 다릅니다.`, 'craft', 'Leatherworking'],
      ...[['대장기술', 'Blacksmithing'], ['기계공학', 'Engineering']].map(([n, p]) => [n, '제작품마다 다릅니다. 제작품별 시간당 이익과 추천 제작량을 확인하세요.', 'craft', p]),
    ].map(([n, text, to, prof]) => {
      const b = go(to, '보기'), open = b.onclick; b.ariaLabel = `${n} 보기`; const art = { 약초채집: 'trade_herbalism', 연금술: 'trade_alchemy', 채광: 'inv_pick_02', 무두질: 'inv_misc_pelt_wolf_01', 낚시: 'trade_fishing', 마법부여: 'trade_engraving', 재봉술: 'trade_tailoring', 가죽세공: 'trade_leatherworking', 대장기술: 'trade_blacksmithing', 기계공학: 'trade_engineering', 요리: 'inv_misc_food_15', 응급치료: 'spell_holy_sealofsacrifice' }[n];
      if (prof) b.onclick = () => { $('craft-prof').value = prof; craftLimit = STEP; open(); };
      return el('div', {}, pic(art), el('dt', { textContent: n }), el('dd', { textContent: text.trim() }), b);
    }));
    const brew = hourPlan(alchPlans().filter((p) => p.r.resultListed >= 10));
    const w = writRows().filter((x) => x.avg > 0);
    $('once').replaceChildren(...[
      ['inv_scroll_11', '장인의 계약서', w.length ? `지금 이득인 ${w.length}종을 모두 하면 약 ${gold(w.reduce((s, x) => s + x.avg, 0) / G)}로 추정합니다. 캐릭터마다 한 번뿐입니다.` : '시세를 기다리는 중입니다.'],
      ['inv_misc_bag_10', '주간 던전 퀘스트', '1주일에 한 번, 평균 20~31골드로 추정합니다.'],
      ['trade_alchemy', '재료 사서 연금술', brew.steps.length ? `첫 한 시간에 약 ${gold(brew.gain / G)}, 재료비는 약 ${gold(brew.cost / G)}입니다. 다 팔렸을 때 기준이고 매시간 되풀이할 수는 없습니다.` : '시세를 기다리는 중입니다.', 'alch'],
      ['inv_misc_coin_01', '상인 물건 되팔기', '팔릴 때마다 몇 골드씩 남습니다. 하루에 팔리는 양이 적습니다.'],
    ].map(([art, n, text, to = 'trade']) => { const b = go(to, '보기'); b.ariaLabel = `${n} 보기`; return el('div', {}, pic(art), el('dt', { textContent: n }), el('dd', { textContent: text }), b); }));
    $('levels').replaceChildren(...F.levels.map(([lv, what, g], i) => el('div', {}, pic(['inv_misc_head_murloc_01', 'ability_hunter_pet_wolf', 'ability_hunter_pet_turtle', 'spell_nature_earthbind'][i]), el('dt', { textContent: `${lv}레벨` }), el('dd', {}, `${what} `, el('span', { className: 'gold', textContent: `시간당 ${g}골드` })))));
  }

  /* ---------- 채집 지도 ---------- */
  let nodeMap = null; // 지형 그림은 탭을 처음 열 때 받는다
  function drawNodes() { nodeMap ??= window.NodeMap(); }

  /* ---------- 약초 시세 ---------- */
  const { weekOf, spark, big, DEMAND, HERBS, MATS, byId, HYJAL, zonesOf, pickHerb, plain, lastBest, saveBest, keepRoutes, ago, pause, drawHerb } = window.App, atHyjal = new Set(HYJAL.map((x) => x[0]));
  const PRICE_SORT = { now: (x) => x.now, low7: (x) => x.low7, low30: (x) => x.low30, mid: (x) => x.mid, sold: (x) => x.w?.demand && x.w.sold, cheap: (x) => x.gap != null && -x.gap };
  let priceSort = store.get('price-sort', 'now');
  if (!PRICE_SORT[priceSort]) priceSort = 'now';
  function drawPrice() {
    for (const b of document.querySelectorAll('[data-price-sort]')) b.setAttribute('aria-pressed', b.dataset.priceSort === priceSort);
    const find = plain($('price-find').value), key = PRICE_SORT[priceSort];
    const all = Object.keys(MATS).map(Number).map((id) => {
      const p = state.prices[id], now = p?.quantity && p.minBuyout ? p.minBuyout : null, mid = p?.median7d || null;
      return { id, now, mid, low7: p?.low7 || null, low30: p?.low30 || null, listed: p?.quantity || 0, gap: now && mid ? Math.round((now / mid - 1) * 100) : null, w: weekOf(id), zones: byId[id] ? zonesOf(byId[id]) : [] };
    }).filter((x) => x.now || x.mid);
    // 값이 없는 것은 어느 기준에서든 맨 뒤로 보낸다. 순위는 검색으로 거르기 전에 매긴다.
    const rate = (x) => { const v = key(x); return v == null || v === false ? -Infinity : v; };
    all.sort((a, b) => { const x = rate(a), y = rate(b); return x === y ? (b.now || 0) - (a.now || 0) : y > x ? 1 : -1; }).forEach((x, i) => { x.rank = i + 1; });
    const rows = all.filter((x) => !find || plain(MATS[x.id]).includes(find) || x.zones.some((z) => plain(z[0]).includes(find)));
    put('month-say', window.App.monthSince() ? ` 한 달 최저가는 기록이 남아 있는 ${window.App.monthSince()}부터의 최저가입니다.` : '');
    put('price-count', all.length ? (find ? `${all.length}가지 가운데 ${rows.length}가지` : `모두 ${all.length}가지`) : '');
    fill('prices', rows.map(({ id, rank, now, low7, low30, mid, gap, listed, w, zones }) => {
      const herb = byId[id], name = item(id, MATS[id]); name.dataset.big = id;
      return el('tr', {}, td('n rank-n', String(rank)),
        td('', name, el('div', { className: 'how', textContent: herb ? `약초채집 ${HERBS[herb].skill}` : atHyjal.has(id) ? '하이잘 산 약초' : '함께 나오는 재료' })),
        td('n gold', now ? money(now) : '매물 없음'), td('n', low7 ? money(low7) : '-'), td('n', low30 ? money(low30) : '-'), td('n', mid ? money(mid) : '-'),
        td(`n ${gap == null || Math.abs(gap) < 10 ? '' : gap > 0 ? 'up' : 'down'}`, gap == null ? '-' : `${gap > 0 ? '+' : ''}${gap.toLocaleString()}%`),
        td('', w ? big(id, 'span', { className: 'flow' }, spark(w, 110, 28)) : '-'), td('n', `${listed.toLocaleString()}개`),
        td('', w?.demand ? el('span', { className: 'dm' }, el('b', { className: DEMAND[w.demand], textContent: w.demand }), ` 약 ${w.sold.toLocaleString()}개`) : '-'),
        td('', zones.length ? el('div', { className: 'spots' }, ...zones.slice(0, 3).map(([z, n, slug]) => el('button', { type: 'button', textContent: z, title: `${z}에서 ${MATS[id]}만 캐는 동선 보기 (자리 ${n}곳)`, onclick() { show('herb', true); pickHerb(slug, herb).then(() => document.querySelector('.detail').scrollIntoView()); } }))) : atHyjal.has(id) ? '하이잘 산' : '-'));
    }), find ? '찾는 약초가 없습니다. 이름이나 지역의 일부만 넣어 보세요.' : '시세를 기다리는 중입니다.');
  }
  $('price-find').oninput = drawPrice;
  for (const b of document.querySelectorAll('[data-price-sort]')) b.onclick = () => { priceSort = b.dataset.priceSort; store.set('price-sort', priceSort); drawPrice(); };

  /* ---------- 물약 판매량 순위 ---------- */
  const { margin, howTo, madeName, seeking, seek, doing, sayFound } = window.App;
  const PLACED = new Set([279970, 279956, 279990]); // 발효조, 마나 우물, 연금술 실험실: 효과는 있지만 마시는 것이 아니다
  const POTION_SORT = { sold: (x) => x.sold, worth: (x) => x.worth, now: (x) => x.at, gain: (x) => x.gain, share: (x) => (x.share == null ? null : -x.share) };
  const POTION_IN = ['potion-min', 'potion-max', 'potion-sold', 'potion-cost'], POTION_FIRST = 30;
  const potion = { sort: 'sold', other: false, ...store.get('potion', {}) };
  if (!POTION_SORT[potion.sort]) potion.sort = 'sold';
  let potionAll = false;
  for (const f of POTION_IN) $(f).value = potion[f] ?? '';
  $('potion-other').checked = potion.other;
  function potionRows() {
    const best = new Map(); // 만드는 법이 여럿이면 재료비가 가장 싼 것
    for (const r of state.recipes) {
      const id = r.result.id, made = (r.result.qtyMin + r.result.qtyMax) / 2 || 1, cost = r.cost == null || r.unpriced?.length ? null : margin(r).cost / made, other = !window.HERB_EFFECTS[id] || PLACED.has(id);
      if (!best.has(id) || (cost ?? Infinity) < (best.get(id).cost ?? Infinity)) best.set(id, { id, r, made, cost, other });
    }
    return [...best.values()].map((x) => {
      const p = state.prices[x.id], w = weekOf(x.id), now = p?.quantity && p.minBuyout ? p.minBuyout : null, mid = p?.median7d || null, sale = saleNow(x.id) || null;
      const sold = w?.demand ? w.sold : state.region !== 'kr' && x.r.resultSalesPerDay > 0 ? Math.round(x.r.resultSalesPerDay) : null;
      const gain = sale && x.cost != null ? sale * (1 - M.AH_CUT) - x.cost : null;
      return { ...x, now, mid, at: now ?? mid, listed: p?.quantity || 0, w, sold, gain, share: sale && x.cost != null ? x.cost / sale : null, worth: gain != null && sold != null ? gain * sold : null };
    }).filter((x) => x.at);
  }
  function drawPotions() {
    const val = (f) => { const v = parseFloat($(f).value); return Number.isFinite(v) && v >= 0 ? v : null; };
    let lo = val('potion-min'), hi = val('potion-max');
    if (lo != null && hi != null && lo > hi) [lo, hi] = [hi, lo];
    const least = val('potion-sold') || 0, most = val('potion-cost') || Infinity, band = `${lo ?? ''}-${hi ?? ''}`;
    for (const b of document.querySelectorAll('[data-potion-sort]')) b.setAttribute('aria-pressed', b.dataset.potionSort === potion.sort);
    for (const b of document.querySelectorAll('[data-band]')) b.setAttribute('aria-pressed', (b.dataset.band || '-') === band);
    const all = potionRows(), known = all.some((x) => x.sold != null), key = POTION_SORT[potion.sort], q = seeking();
    const rate = (x) => key(x) ?? -Infinity, shown = (x) => potion.other || !x.other;
    const fits = (x) => shown(x) && (lo == null || x.at >= lo * 100) && (hi == null || x.at <= hi * 100) && (!least || x.sold >= least) && (most === Infinity || (x.share != null && x.share * 100 <= most));
    const ranked = all.filter(fits).sort((a, b) => { const x = rate(a), y = rate(b); return x === y ? (b.sold || 0) - (a.sold || 0) || b.at - a.at : y > x ? 1 : -1; });
    // 순위는 찾기로 거르기 전에 매긴다. 이름이 맞는 것을 효과나 재료만 맞는 것보다 앞에 둔다
    ranked.forEach((x, i) => { x.rank = i + 1; });
    for (const x of all) x.hit = seek(x.r, q);
    const rows = ranked.filter((x) => x.hit).sort((a, b) => b.hit - a.hit), off = q ? all.filter((x) => x.hit && !fits(x)) : [];
    const wait = state.region === 'kr' && all.length && !known ? ' 판매량은 7일 시세를 다 받으면 나옵니다.' : '';
    sayFound('potion-count', !all.length ? '' : q ? `찾은 것 ${rows.length}가지` : `${all.filter(shown).length}가지 가운데 ${rows.length}가지${wait}`, off.length, () => {
      for (const f of POTION_IN) $(f).value = '';
      $('potion-other').checked ||= off.some((x) => x.other); keepPotion();
    });
    // 이름이 아니라 효과나 재료로 찾은 것은 어디가 맞았는지 보여준다
    const why = (x) => (x.hit > 1 ? null : el('div', { className: 'how', textContent: doing(x.id, q) ? window.HERB_EFFECTS[x.id] : `재료: ${x.r.reagents.map((m) => `${madeName(m)} ${m.qty}`).join(', ')}` }));
    const sub = (cls, text) => el('div', { className: `aux ${cls}`, textContent: text });
    fill('potions', rows.slice(0, potionAll ? Infinity : POTION_FIRST).map((x) => {
      const name = item(x.id, madeName(x.r.result)), hot = spike(x.id); name.dataset.big = x.id;
      return el('tr', {}, td('n rank-n', String(x.rank)),
        td('', name, hot ? el('span', { className: 'spike', textContent: '급등', title: hot }) : null, why(x), howTo(x.r, (x.gain || 0) * x.made)),
        td('n gold', x.now ? money(x.now) : '매물 없음'), td('n', x.mid ? money(x.mid) : '-'),
        td('n', x.sold == null ? '-' : `${x.sold.toLocaleString()}개`, x.w?.demand ? el('div', { className: 'aux dm' }, el('b', { className: DEMAND[x.w.demand], textContent: `수요 ${x.w.demand}` })) : null),
        td('n', x.cost == null ? '-' : money(x.cost), x.share == null ? null : sub(x.share <= 0.5 ? 'up' : x.share > 0.95 ? 'down' : '', `판매가의 ${Math.round(x.share * 100).toLocaleString()}%`)),
        td(`n ${x.gain == null ? '' : x.gain > 0 ? 'up' : 'down'}`, x.gain == null ? '-' : money(x.gain)),
        td(`n ${x.worth > 0 ? 'gold' : ''}`, x.worth == null ? '-' : x.worth > 0 ? money(x.worth) : '손해'), td('n', `${x.listed.toLocaleString()}개`));
    }), !all.length ? '연금술 시세를 기다리는 중입니다.' : least && !known ? '판매량을 받는 중입니다. 잠시 뒤에 나옵니다.' : q && !off.length ? '찾는 물약이 없습니다. 이름, 효과, 재료의 일부만 넣어 보세요.' : '조건에 맞는 물약이 없습니다. 가격대를 넓혀 보세요.');
    $('potion-more').hidden = potionAll || rows.length <= POTION_FIRST;
    $('potion-more').textContent = `나머지 ${(rows.length - POTION_FIRST).toLocaleString()}가지 모두 보기`;
  }
  const keepPotion = () => { for (const f of POTION_IN) potion[f] = $(f).value; potion.other = $('potion-other').checked; store.set('potion', potion); potionAll = false; drawPotions(); };
  for (const f of POTION_IN) $(f).oninput = keepPotion;
  $('potion-other').onchange = keepPotion;
  // 찾기 칸은 판매량 순위와 만들어 팔기 양쪽에 있고, 어느 쪽에 넣어도 두 표가 함께 걸러진다
  for (const [a, b] of [['potion-find', 'alch-find'], ['alch-find', 'potion-find']]) $(a).oninput = () => { $(b).value = $(a).value; potionAll = false; state.limit = window.App.FIRST; drawPotions(); window.App.drawAlchemy(); };
  $('potion-more').onclick = () => { potionAll = true; drawPotions(); };
  for (const b of document.querySelectorAll('[data-band]')) b.onclick = () => { [$('potion-min').value, $('potion-max').value] = b.dataset.band ? b.dataset.band.split('-') : ['', '']; keepPotion(); };
  for (const b of document.querySelectorAll('[data-potion-sort]')) b.onclick = () => { potion.sort = b.dataset.potionSort; keepPotion(); };

  const DRAW = { all: drawAll, herb: drawHerb, price: drawPrice, nodes: drawNodes, alch: drawPotions, ore() { drawOre(); if (ore.old && state.ready && state.asOf) rankOre(); }, dungeon() { drawZf(); drawDungeons(); }, hunt() { drawFarms(['skin', 'mob']); }, fish() { drawFish(); drawFarms(['fish']); }, cook: drawCook, aid: drawAid, enchant: drawEnchant, craft: drawCraft, trade() { drawWrits(); drawFlips(); drawFavor(); drawCross(); } };
  const draw = () => DRAW[tab]?.();
  $('ore-copy-way').onclick = () => copyWay('ore-');
  $('ore-skill').value = store.get('ore-skill', 300);
  $('ore-skill').onchange = () => { store.set('ore-skill', num('ore-skill', 1, 400, 300)); rankOre(); };
  window.App.onUpdate = () => { ore.old = true; draw(); };
  $('refresh').addEventListener('click', () => { for (const k in crafts) if (!crafts[k].busy) delete crafts[k]; for (const k in others) if (!others[k].busy) delete others[k]; });
  show(fromHash() || store.get('tab', 'all'));
})();
