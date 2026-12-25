// 탭 전환과 채광, 던전, 무두질·사냥, 마법부여, 제작, 비교 화면. 시세와 공통 함수는 app.js의 window.App에서 가져온다.
(() => {
  const { house, market, regionName, $, API, M, COLORS, el, icon, item, items, label, num, money, price, spike, saleNow, options, get, state, store, mine, priceInput, showWay, copyWay } = window.App;
  const ORE = window.ORE_DATA, F = window.FARM_DATA, NAMES = window.ITEM_NAMES, BOOK = window.CRAFT_RECIPES;
  const G = 10000, KEEP = 1 - M.AH_CUT;
  const nameOf = (id, fallback) => NAMES[id] || fallback || `아이템 ${id}`;
  const gold = (g) => `${Math.round(g)}골드`;
  const span = (x) => (x.lo === x.hi ? gold(x.lo) : `${Math.round(x.lo)}~${gold(x.hi)}`);
  const td = (cls, ...kids) => el('td', { className: cls }, ...kids);
  const note = (text) => (text ? el('div', { className: 'how' }, text) : null);
  const links = (keys) => keys.flatMap((k, i) => [i ? ', ' : '', el('a', { href: F.sources[k][1], target: '_blank', rel: 'noopener', textContent: F.sources[k][0] })]);
  const fill = (id, rows, empty) => {
    const t = $(id), n = t.tHead.rows[0].cells.length;
    t.tBodies[0].replaceChildren(...(rows.length ? rows : [el('tr', {}, el('td', { colSpan: n, textContent: empty || '표시할 것이 없습니다.' }))]));
    label(t);
  };

  /* ---------- 탭 ---------- */
  const TABS = [...document.querySelectorAll('[data-tab]')].map((b) => b.dataset.tab);
  let tab = null;
  function show(name, push) {
    tab = TABS.includes(name) ? name : 'all';
    for (const b of document.querySelectorAll('[data-tab]')) {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1;
      $(`p-${b.dataset.tab}`).hidden = !on;
      if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    document.querySelector('.settings').hidden = tab !== 'herb' && tab !== 'ore';
    store.set('tab', tab);
    // '#all'처럼 쓰면 같은 id의 표로 화면이 내려가므로 빗금을 넣는다
    if (push && fromHash() !== tab) history.pushState(null, '', `#/${tab}`);
    draw();
  }
  for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => show(b.dataset.tab, true);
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
  const ore = { ranking: [], zone: store.get('ore-zone', null), run: 0, map: null };
  const oreSet = () => (num('ore-skill', 1, 400, 300) < RICH ? poor : ORE);
  const oreOptions = () => { const o = options(); return { ...o, gather: o.gather + 8, rare: false }; };
  async function rankOre() {
    const run = ++ore.run, skill = num('ore-skill', 1, 400, 300), level = num('level', 1, 60, 60), opt = oreOptions(), { herbs, zones } = oreSet();
    const list = []; let last = performance.now();
    for (const z of zones) {
      if (parseInt(z.level || '1', 10) > level) continue;
      const r = M.best(z, Object.keys(z.herbs).filter((h) => herbs[h].skill <= skill), herbs, price, opt);
      if (r && r.gold > 0) list.push({ z, r });
      if (performance.now() - last > 40) { await new Promise((f) => { setTimeout(f); }); if (run !== ore.run) return; last = performance.now(); }
    }
    ore.ranking = list.sort((a, b) => b.r.gold - a.r.gold);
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
      const b = el('button', { type: 'button', onclick: () => pickOre(z.slug) }, el('span', { className: 'no', textContent: i + 1 }), el('span', { className: 'zn' }, z.name + ' ', el('span', { textContent: z.level })),
        el('span', { className: 'gold', textContent: money(r.gold) }), el('span', { className: 'hb' }, ...items(r.rows.map((x) => [herbs[x.slug].id, herbs[x.slug].name]))));
      b.setAttribute('aria-current', z.slug === ore.zone); return el('li', {}, b);
    }));
    ore.map.places(ore.ranking.map(({ z, r }) => ({ z, label: `${z.name} 시간당 ${money(r.gold)}` })));
    if (!hit) {
      $('ore-h').textContent = state.asOf ? '표시할 지역이 없습니다' : '시세를 기다리는 중'; $('ore-gold').textContent = ''; ore.map.clear(); showWay(null, [], herbs, 'ore-');
      for (const id of ['ore-facts', 'ore-credit', 'ore-extra']) $(id).replaceChildren(); fill('ores', []); return;
    }
    const { z, r } = hit, slugs = Object.keys(ORE.herbs), color = (h) => COLORS[slugs.indexOf(h)];
    $('ore-h').textContent = z.name; $('ore-gold').textContent = `시간당 ${money(r.gold)}`;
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
    $('zf-gold').textContent = money(run * n * G); $('zf-run').textContent = `한 판 평균 ${money(run * G)}, 우두머리 ${zf.on.size}명`;
    fill('zf-routes', F.zf.routes.map(([name], i) => { const g = routeGold(i); return el('tr', {}, td('', name), td('n', money(g * G)), ...[5, 4, 3].map((k) => td('n gold', gold(g * k)))); }));
    const p = price(11178), shard = (p || 0) * KEEP;
    $('zf-shard').textContent = p ? `이 아이템들은 마력 추출하면 ${nameOf(11178)}이 나옵니다. 지금 ${regionName()} 시세로 수수료를 빼면 ${money(shard)}입니다. 상점가가 그보다 낮은 것만 추출하세요.` : '마력 추출 결정의 시세를 불러오면 비교해 드립니다.';
    fill('zf-items', F.zf.items.map(([name, boss, v]) => el('tr', {}, td('', name), td('dim', boss), td('n', money(v * G)), td('n', p ? money(shard) : '-'),
      td(p && shard > v * G ? 'up' : '', p ? (shard > v * G ? '마력 추출' : '상점') : '-'))));
  }
  const evidence = (x) => `${x.est ? '해외 어림' : '해외 기록'} ${x.date}`;
  function drawDungeons() {
    fill('dungeons', F.dungeons.map((d) => el('tr', {}, td('', d.name, note(d.note)), td('n gold', span(d)), td('', d.who), td('dim', `${evidence(d)}, `, ...links(d.src)))));
  }

  /* ---------- 무두질, 사냥, 낚시 ---------- */
  // 해외에서 잰 속도와 드롭률에 고른 국가의 시세를 넣은 시간당 골드
  const korean = (x) => { const p = x.main && price(x.main); return p ? (p * KEEP * x.per * x.rate) / G + x.other : null; };
  function drawHunt() {
    for (const kind of ['skin', 'mob', 'fish']) {
      const rank = (x) => korean(x) ?? x.mid ?? (x.lo + x.hi) / 2;
      fill(kind, F.farms.filter((x) => x.kind === kind).sort((a, b) => rank(b) - rank(a)).map((x) => {
        const k = korean(x), chance = x.per < 1 ? `${+(x.per * 100).toFixed(1)}%` : `${x.per}개`;
        return el('tr', {}, td('', x.name, note(`${x.where}${x.note ? `. ${x.note}` : ''}`)), td(k ? 'n gold' : 'n none', k ? `약 ${gold(k)}` : '-'), td('n', x.lo ? span(x) : '기록 없음'), td('', x.need),
          td('dim', ...(x.main ? [item(x.main, nameOf(x.main, x.mainName)), ` ${price(x.main) ? money(price(x.main)) : '시세 없음'}, 마리당 ${chance}, 시간당 ${x.rate}마리. `] : []), `${evidence(x)}, `, ...links(x.src)));
      }));
    }
  }

  /* ---------- 제작 ---------- */
  const crafts = {}; // 국가, 진영, 전문기술별 { at, recipes } 또는 { error }
  const recipesOf = (prof) => crafts[`${house()}/${prof}`];
  async function fetchCraft(prof) {
    const key = `${house()}/${prof}`, hit = crafts[key];
    if (hit?.busy || (hit?.recipes && Date.now() - hit.at < 15 * 60e3)) return;
    crafts[key] = { busy: true };
    try { crafts[key] = { at: Date.now(), recipes: (await get(`${API}/crafting/${market()}?profession=${encodeURIComponent(prof)}`, 'json')).recipes }; } catch (e) {
      crafts[key] = { error: e instanceof TypeError ? '인터넷 연결을 확인하세요' : e.message };
    }
    draw();
  }
  function craftRows(prof, table, stateId, liquid, limit, skill) {
    const hit = recipesOf(prof);
    if (!hit) { fetchCraft(prof); }
    const now = recipesOf(prof);
    $(stateId).replaceChildren(...(now.recipes ? [] : now.error ? [`제작 시세를 불러오지 못했습니다. ${now.error}. `, el('button', { type: 'button', textContent: '다시 시도', onclick() { delete crafts[`${house()}/${prof}`]; draw(); } })] : ['제작 시세를 불러오는 중']));
    if (!now.recipes) { fill(table, [], ' '); return 0; }
    const list = now.recipes.map((r) => {
      const [book, need] = BOOK[r.result.id] || [], cost = r.reagents.reduce((s, x) => s + x.qty * (mine()[x.id] ?? x.price ?? 0), 0);
      return { r, book, need, at: need ?? r.recipe.skillRequired ?? 0, cost, gain: r.netValue - cost };
    }).filter((x) => x.r.netValue != null && x.r.cost != null && !x.r.unpriced?.length && x.at <= skill && (!liquid || (x.r.resultListed || 0) >= 10)).sort((a, b) => b.gain - a.gain);
    fill(table, list.slice(0, limit).map(({ r, book, need, at, cost, gain }) => {
      const ah = book && state.prices[book]?.minBuyout, made = (r.result.qtyMin + r.result.qtyMax) / 2 || 1;
      return el('tr', {},
        td('', el('a', { className: 'it', href: `https://www.wowhead.com/forever/ko/item=${r.result.id}`, target: '_blank', rel: 'noopener' }, icon(r.result.id), nameOf(r.result.id, r.result.name)), made > 1 ? ` ${made}개` : '',
          el('div', { className: 'how' }, `숙련도 ${need ? '' : '약 '}${at}${book ? ' · 도안 필요' : ''}`, ah ? el('span', { className: 'gold', textContent: ` · 도안 경매장 ${money(ah)}` }) : null)),
        td('mat', ...items(r.reagents.map((x) => [x.id, `${nameOf(x.id, x.name)} ${x.qty}`]))),
        td('n', money(cost)), td('n', money(r.netValue)), td(`n ${gain > 0 ? 'up' : 'down'}`, money(gain)), td('n', cost ? `${Math.round((gain / cost) * 100)}%` : '-'), td('n', String(r.resultListed ?? '-')));
    }), '조건에 맞는 제작품이 없습니다.');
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

  /* ---------- 한눈에 비교 ---------- */
  const cooldown = (c) => {
    const sale = saleNow(c.make), cost = c.use.reduce((s, [id, n]) => { const p = price(id); return p == null ? NaN : s + n * p; }, 0);
    return sale == null || Number.isNaN(cost) ? null : sale * KEEP - cost;
  };
  function drawAll() {
    const best = (key) => state.ranking.reduce((a, b) => (a && key(a) >= key(b) ? a : b), null);
    const herb = best((x) => x.r.gold), potion = best((x) => x.mix?.total || 0), top = ore.ranking[0];
    const rows = [];
    if (herb) rows.push({ name: '약초 캐서 그대로 팔기', sub: herb.z.name, g: herb.r.gold / G, need: '약초채집', why: `${regionName()} 시세, 동선 계산`, tab: 'herb' });
    if (potion) rows.push({ name: '약초 캐서 물약으로 팔기', sub: potion.z.name, g: potion.mix.total / G, need: '약초채집, 연금술', why: `${regionName()} 시세, 동선 계산`, tab: 'herb' });
    if (top) rows.push({ name: '광석 캐기', sub: top.z.name, g: top.r.gold / G, need: '채광', why: `${regionName()} 시세, 동선 계산`, tab: 'ore' });
    const z = routeGold(0);
    rows.push({ name: '줄파락 솔로 네임드', sub: '우두머리 7명, 시간당 4~5판', lo: z * 4, hi: z * 5, need: '60레벨, 줄파락의 나무망치', why: '상점가(어느 서버나 같음)', tab: 'dungeon' });
    for (const d of F.dungeons.filter((x) => x.top)) rows.push({ name: `${d.name} 솔로`, lo: d.lo, hi: d.hi, need: `60레벨 ${d.who === '아무나' ? '아무 직업' : d.who}`, why: evidence(d), tab: 'dungeon' });
    for (const x of F.farms.filter((f) => f.top)) {
      const k = korean(x), base = { name: x.name, sub: x.where, need: x.need, tab: 'hunt' };
      rows.push(k ? { ...base, g: k, why: `${regionName()} 시세, ${evidence(x)} ${span(x)}` } : { ...base, lo: x.lo, hi: x.hi, mid: x.mid, why: evidence(x) });
    }
    const at = (x) => x.g ?? x.mid ?? (x.lo + x.hi) / 2;
    fill('all', rows.sort((a, b) => at(b) - at(a)).map((x) => el('tr', {}, td('', x.name, note(x.sub)), td('n gold', x.g != null ? `약 ${gold(x.g)}` : x.mid ? `평균 약 ${gold(x.mid)}` : span(x)), td('', x.need), td('dim', x.why), td('n', go(x.tab)))));
    fill('cd', F.cooldowns.map((c) => ({ c, v: cooldown(c) })).sort((a, b) => (b.v ?? 0) / b.c.hours - (a.v ?? 0) / a.c.hours).map(({ c, v }) => el('tr', {},
      td('', item(c.make, c.name), note(`${c.prof} · ${c.use.map(([id, n]) => `${nameOf(id)} ${n}`).join(', ')}`)), td(`n ${v > 0 ? 'up' : 'down'}`, v == null ? '시세 없음' : money(v)),
      td('n gold', v == null ? '-' : money((v * 168) / c.hours)), td('n', `${c.hours}시간`), td('n', String(state.prices[c.make]?.quantity ?? '-')))));
    const week = (prof) => { const c = F.cooldowns.find((x) => x.prof === prof), v = cooldown(c); return v > 0 ? `${c.name}만 꾸준히 만들어도 1주일에 약 ${gold((v * 168) / c.hours / G)}입니다.` : ''; };
    const skins = F.farms.filter((x) => x.kind === 'skin').map((x) => korean(x)).filter(Boolean), fish = F.farms.find((x) => x.kind === 'fish');
    const about = (x, f) => (x ? `시간당 약 ${gold(f(x) / G)}(${x.z.name}).` : '시세를 기다리는 중입니다.');
    $('prof').replaceChildren(...[
      ['약초채집', about(herb, (x) => x.r.gold), 'herb'], ['연금술', `캔 약초를 물약으로 만들면 ${about(potion, (x) => x.mix?.total || 0)} ${week('연금술')}`, 'herb'],
      ['채광', `${about(top, (x) => x.r.gold)} 신비한 수정이 나오느냐에 따라 크게 달라집니다.`, 'ore'],
      ['무두질', skins.length ? `${regionName()} 시세로 시간당 약 ${Math.round(Math.min(...skins))}~${gold(Math.max(...skins))}입니다. 해외 최고 기록은 63골드입니다.` : '해외 기록은 시간당 40~63골드입니다.', 'hunt'],
      ['낚시', `해외 기록은 시간당 ${span(fish)}입니다.`, 'hunt'],
      ['마법부여', '시간당 기록이 없습니다. 마력 추출한 재료를 팔거나 오일, 마법 걸린 가죽을 만들어 팝니다.', 'enchant'],
      ['재봉술', `${week('재봉술')} 나머지는 제작품마다 다릅니다.`, 'craft', 'Tailoring'], ['가죽세공', `${week('가죽세공')} 나머지는 제작품마다 다릅니다.`, 'craft', 'Leatherworking'],
      ...[['대장기술', 'Blacksmithing'], ['기계공학', 'Engineering'], ['요리', 'Cooking'], ['응급치료', 'First Aid']].map(([n, p]) => [n, '시간당 기록이 없습니다. 제작품별 이익을 확인하세요.', 'craft', p]),
    ].map(([n, text, to, prof]) => {
      const b = go(to, '보기'), open = b.onclick; b.ariaLabel = `${n} 보기`;
      if (prof) b.onclick = () => { $('craft-prof').value = prof; craftLimit = STEP; open(); };
      return el('div', {}, el('dt', { textContent: n }), el('dd', { textContent: text.trim() }), b);
    }));
    $('levels').replaceChildren(...F.levels.map(([lv, what, g]) => el('div', {}, el('dt', { textContent: `${lv}레벨` }), el('dd', {}, `${what} `, el('span', { className: 'gold', textContent: `시간당 ${g}골드` })))));
  }

  const DRAW = { all: drawAll, herb() {}, ore: drawOre, dungeon() { drawZf(); drawDungeons(); }, hunt: drawHunt, enchant: drawEnchant, craft: drawCraft };
  const draw = () => DRAW[tab]?.();
  $('ore-copy-way').onclick = () => copyWay('ore-');
  $('ore-skill').value = store.get('ore-skill', 300);
  $('ore-skill').onchange = () => { store.set('ore-skill', num('ore-skill', 1, 400, 300)); rankOre(); };
  window.App.onUpdate = () => { draw(); rankOre(); };
  $('refresh').addEventListener('click', () => { for (const k in crafts) if (!crafts[k].busy) delete crafts[k]; });
  show(fromHash() || store.get('tab', 'all'));
})();
