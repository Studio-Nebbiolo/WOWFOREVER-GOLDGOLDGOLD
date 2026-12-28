(() => {
  const { herbs: HERBS, zones: ZONES, ko: KO } = window.HERB_DATA;
  const M = window.HerbModel;
  const API = 'https://api.ahledger.com/v1';
  const $ = (id) => document.getElementById(id);
  const HYJAL = [[248823, '악몽풀'], [248821, '악마현자'], [248822, '죽음 연꽃']];
  const COLORS = ['#ff6b5e', '#ffd23f', '#4dd4ff', '#8cff66', '#d68bff', '#ff9d2e', '#ffffff', '#ff8fc7', '#5e8bff', '#2fe0b0'];
  // 희귀 재료 배수: 유산 특전 '풍족한 수확'이 1점마다 20%씩 늘린다
  const rareRate = () => ($('rare').checked ? 1 + num('harvest', 0, 5, 0) * 0.2 : 0);
  const byId = Object.fromEntries(Object.entries(HERBS).map(([s, h]) => [h.id, s]));

  const store = {
    get(k, f) { try { return JSON.parse(localStorage.getItem('herbcalc.' + k)) ?? f; } catch { return f; } },
    set(k, v) { try { localStorage.setItem('herbcalc.' + k, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } },
  };
  const FIELDS = ['skill', 'alch-skill', 'level', 'mount', 'summon', 'gather', 'competition', 'detour', 'craft-setup', 'basis', 'kelp', 'rare', 'harvest'];
  const prop = (f) => ($(f).type === 'checkbox' ? 'checked' : 'value');
  const saved = store.get('settings', {});
  // 예전에는 채집당 시간에 탈것 소환이 들어 있었으므로 저장된 값에서 그만큼 뺀다.
  if ('gather' in saved && !('summon' in saved) && +saved.mount > 1) saved.gather = Math.max(3, saved.gather - 3);
  for (const f of FIELDS) if (f in saved) $(f)[prop(f)] = saved[f];

  // AHledger에 와우 포에버 PvP 시세가 있는 국가. 대만은 아직 올라온 시세가 없다(2026-12-25).
  const REGIONS = { kr: '한국', us: '북미', eu: '유럽', cn: '중국' };
  const FIRST = matchMedia('(max-width: 900px)').matches ? 10 : 20; // 연금술 표에 처음 보여줄 개수

  const state = {
    faction: store.get('side', 'alliance'), region: REGIONS[store.get('region', 'kr')] ? store.get('region', 'kr') : 'kr', prices: {}, recipes: [], aid: [], asOf: null, loadedAt: {}, cache: {},
    mine: store.get('mine', { horde: {}, alliance: {} }), zone: store.get('zone', null), manual: null,
    ranking: [], limit: FIRST, hyjal: store.get('hyjal', {}), loadId: 0,
    sort: store.get('sort', 'potion'), alchSort: store.get('alch-sort', 'hourly'), bag: store.get('bag', {}), result: null, zoneName: '',
  };

  const slugOf = (n) => n.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const kor = (n) => KO[slugOf(n)] || n;
  const vendor = (id) => window.HERB_MATS[id]?.vendor;
  // 금액만 적힌 글이면 단위 글자를 동전 그림으로 바꾼다. 글자는 남겨 두어 복사와 화면 낭독이 그대로 된다.
  const COIN = { 골드: 'g', 실버: 's', 쿠퍼: 'k' };
  const rich = (x) => {
    if (typeof x !== 'string' || !/^\s*\(?(?:(?:평균 )?약 |시간당 |개당 )*[-+]?\d[\d,.~]*(?:골드|실버|쿠퍼)(?: \d+(?:실버|쿠퍼)){0,2}\)?$/.test(x)) return [x];
    return x.split(/(골드|실버|쿠퍼)/).filter(Boolean).map((t) => {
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
  const REAGENTS = new Set(Object.values(window.MADE).flatMap((rows) => rows.flatMap((r) => r[2].map((x) => x[0])))); // 다른 제작에 쓰이는 것
  // 기록이 한 달이 안 되면 언제부터의 최저가인지 함께 적는다
  const monthSince = () => { const t = week.state.since, d = t && kst(t); return d ? `${d.getUTCMonth() + 1}. ${d.getUTCDate()}.` : ''; };
  const monthName = () => `한 달 최저${monthSince() ? `(${monthSince()}부터)` : ''}`;
  // 1개당 값. 지금 최저가를 크게, 7일과 한 달 최저가와 중간값을 옆에 적는다. 계산에 쓰는 판매가 기준과 상관없이 늘 같은 값이다.
  const unitPrice = (id, mode) => {
    const p = state.prices[id], w = weekOf(id), tag = (k, v) => el('span', { className: 'dim' }, `${k} `, el('b', { textContent: money(v) }));
    return el('div', { className: 'px' }, el('span', {}, '1개당 지금 ', p?.quantity && p.minBuyout ? el('span', { className: 'gold', textContent: money(p.minBuyout) }) : '매물 없음'),
      p?.low7 ? tag('7일 최저', p.low7) : null, p?.low30 ? tag(mode === 'tip' ? monthName() : '한 달 최저', p.low30) : null, p?.median7d ? tag('평소', p.median7d) : null, w ? spark(w) : null, w?.demand ? demand(id, w, mode) : null);
  };
  // 지난 24시간에 빠진 매물로 어림한 판매량과 수요
  const DEMAND = { 많음: 'hi', 보통: 'mid', 적음: 'lo' };
  // mode: 'tip'이면 한 줄만, 'open'이면 가격대별 판매를 펼쳐서, 아니면 접어서 보여준다
  function demand(id, w, mode) {
    const list = bands(id, w), top = list.reduce((a, b) => (b.n > (a?.n || 0) ? b : a), null);
    const text = [el('b', { className: DEMAND[w.demand], textContent: `수요 ${w.demand}` }), ` 24시간 판매 약 ${w.sold.toLocaleString()}개(추정)${top ? `, 주로 ${top.name}` : ''}`];
    return mode === 'tip' ? el('span', { className: 'dm' }, ...text) : el('details', { className: 'dm', open: mode === 'open' }, el('summary', {}, ...text), bandBox(list));
  }
  // 판매 추정을 가격대로 나눈다. 가격대는 1, 1.2, 1.5, 2...처럼 끊고 위쪽 끝을 포함한다. 20실버와 1쿠퍼 깎은 값이 갈라지지 않게 하려는 것이다.
  const STEPS = [[1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10], [1, 2, 5, 10]];
  const range = (a, b) => { const [u, name] = b > 10000 ? [10000, '골드'] : b > 100 ? [100, '실버'] : [1, '쿠퍼']; return `${+(a / u).toFixed(2)}~${+(b / u).toFixed(2)}${name}`; };
  function bands(id, w) {
    const p = state.prices[id], now = p?.quantity ? p.minBuyout : 0;
    for (const steps of STEPS) {
      const out = new Map(), at = (v) => {
        const unit = 10 ** Math.floor(Math.log10(v)), i = v === unit ? steps.length - 1 : steps.findIndex((s) => v <= s * unit), u = v === unit ? unit / 10 : unit;
        const lo = Math.round(steps[i - 1] * u), hi = Math.round(steps[i] * u);
        if (!out.has(hi)) out.set(hi, { lo, hi, name: hi - lo < 1 ? money(hi) : range(lo, hi), n: 0, hours: 0, now: false });
        return out.get(hi);
      };
      for (const [v, n] of w.sales) at(v).n += n;
      for (const v of w.lows) at(v).hours++;
      if (now) at(now).now = true;
      if (out.size <= 6 || steps === STEPS.at(-1)) return [...out.values()].sort((a, b) => a.hi - b.hi);
    }
  }
  const bandBox = (list) => {
    const most = Math.max(1, ...list.map((b) => b.n));
    return el('div', { className: 'bands' }, el('div', { className: 'bands-h' }, el('span', { textContent: '가격대' }), el('span', { textContent: '24시간 판매(추정)' }), el('span', { textContent: '머문 시간', title: '24시간 가운데 경매장 최저가가 이 가격대였던 시간' })), ...list.map((b) => {
      const bar = el('i'); bar.style.width = `${(b.n / most) * 100}%`;
      return el('div', { className: b.now ? 'now' : '' }, el('span', {}, b.name, b.now ? el('em', { textContent: '지금' }) : null), el('span', { className: 'bn' }, el('span', { className: 'bb' }, bar), `${b.n.toLocaleString()}개`), el('span', { textContent: b.hours ? `${b.hours}시간` : '-' }));
    }));
  };
  // 7일 동안의 최저가를 기록한 때마다 한 점으로 이은 선. 바닥은 0이고, 매물이 없던 때는 선을 끊는다.
  function line({ series, high }, W, H) {
    const from = series[0][0], span = series.at(-1)[0] - from || 1, x = (i) => +(2 + ((series[i][0] - from) / span) * (W - 4)).toFixed(1), y = (v) => +(H - 2 - (v / high) * (H - 5)).toFixed(1);
    let d = '', on = false;
    series.forEach(([, v], i) => { if (v != null) d += `${on ? 'L' : 'M'}${x(i)} ${y(v)}${on ? '' : 'h.1'}`; on = v != null; });
    const last = series.findLastIndex(([, v]) => v != null);
    return { x, y, d, dot: [x(last), y(series[last][1])] };
  }
  const spark = (w, W = 84, H = 22) => {
    const g = line(w, W, H), e = el('span', { className: 'spark', title: '최근 7일 최저가 흐름' });
    e.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="최근 7일 최저가 흐름. 가장 쌀 때 ${money(w.low)}, 가장 비쌀 때 ${money(w.high)}"><path d="${g.d}"/><circle cx="${g.dot[0]}" cy="${g.dot[1]}" r="2.5"/></svg>`;
    return e;
  };
  const kst = (t) => new Date(t + 9 * 36e5), dayOf = (t) => `${kst(t).getUTCMonth() + 1}/${kst(t).getUTCDate()}`;
  // 날짜 → { i: 그날 첫 기록의 자리, v: 그날의 최저가 }
  function daysOf(w) {
    const days = new Map();
    w.series.forEach(([t, v], i) => { const k = dayOf(t), was = days.get(k) || { i, v: null }; if (v != null) was.v = Math.min(was.v ?? Infinity, v); days.set(k, was); });
    return days;
  }
  const dayGrid = (days) => el('div', { className: 'wk-days' }, ...[...days].slice(-7).map(([k, { v }]) => el('span', {}, el('small', { textContent: k }), el('b', { textContent: v == null ? '-' : money(v) }))));
  // 툴팁 안의 7일 시세: 흐름, 날마다의 최저가, 매물 변화
  const when = (t) => { const d = kst(t); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${d.getUTCHours()}시`; };
  function weekBox(id) {
    const w = weekOf(id);
    if (!w) return null;
    const W = 300, H = 64, g = line(w, W, H), days = daysOf(w);
    const chart = el('div', { className: 'wk-line' }), at = kst(w.lowAt);
    chart.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="최근 7일 최저가 흐름">${[...days.values()].slice(1).map(({ i }) => `<line x1="${g.x(i)}" x2="${g.x(i)}" y1="0" y2="${H}"/>`).join('')}<path d="${g.d}"/><circle cx="${g.dot[0]}" cy="${g.dot[1]}" r="4"/></svg>`;
    const p = state.prices[id];
    return el('div', { className: 'wk' }, el('div', { className: 'src-h', textContent: '최근 7일 최저가' }), chart,
      dayGrid(days),
      el('div', { className: 'dim' }, `가장 쌌던 때 ${money(w.low)} (${at.getUTCMonth() + 1}/${at.getUTCDate()} ${at.getUTCHours()}시), 가장 비쌌던 때 ${money(w.high)}`),
      p?.low30At ? el('div', { className: 'dim' }, `${monthName()} ${money(p.low30)} (${when(p.low30At)})`) : null,
      w.demand ? el('div', { className: 'dim' }, `매물은 하루 전 ${w.was.toLocaleString()}개, 지금 ${(p?.quantity ?? 0).toLocaleString()}개`) : null);
  }
  // 큰 툴팁의 7일 그래프. 왼쪽에 값, 아래에 날짜를 적고 가장 쌌던 때와 비쌌던 때를 짚어 준다.
  function weekChart(w, days, W) {
    const L = 62, T = 20, w1 = W - L - 10, h1 = 118, g = line(w, w1, h1), rough = w.high / 3, unit = 10 ** Math.floor(Math.log10(rough)), step = Math.max(1, [1, 2, 5, 10].find((s) => s * unit >= rough) * unit);
    const ticks = []; for (let v = 0; v <= w.high; v += step) ticks.push(v);
    const mark = (v, name, cls) => {
      const i = w.series.findLastIndex((x) => x[1] === v), x = g.x(i), end = x < 70 ? 'start' : x > w1 - 70 ? 'end' : 'middle';
      return `<circle class="${cls}" cx="${x}" cy="${g.y(v)}" r="4"/><text class="mk" x="${x}" y="${cls === 'low' && g.y(v) < h1 - 18 ? g.y(v) + 18 : g.y(v) - 8}" text-anchor="${end}">${name} ${money(v)}</text>`;
    };
    const e = el('div', { className: 'wk-line big-line' }), starts = [...days].map(([k, { i }], n) => [k, n ? g.x(i) : 0]);
    e.innerHTML = `<svg viewBox="0 0 ${W} ${T + h1 + 20}" width="${W}" height="${T + h1 + 20}" role="img" aria-label="최근 7일 최저가 그래프. 가장 쌀 때 ${money(w.low)}, 가장 비쌀 때 ${money(w.high)}"><g transform="translate(${L} ${T})">`
      + ticks.map((v) => `<line x1="0" x2="${w1}" y1="${g.y(v)}" y2="${g.y(v)}"/><text x="-8" y="${g.y(v) + 4}" text-anchor="end">${v ? money(v) : 0}</text>`).join('')
      + starts.map(([k, x], n) => ((starts[n + 1]?.[1] ?? w1) - x > 34 ? `<text x="${x}" y="${h1 + 16}">${k}</text>` : '')).join('')
      + `<path d="${g.d}"/><circle cx="${g.dot[0]}" cy="${g.dot[1]}" r="4"/>${w.high > w.low ? mark(w.high, '최고', 'top') : ''}${mark(w.low, '최저', 'low')}</g></svg>`;
    return e;
  }
  // 지금 값이 평소와 견줘 어떤지, 어느 가격대에서 팔렸는지 한두 문장으로 적는다
  function verdict(id, w) {
    const p = state.prices[id], now = p?.quantity ? p.minBuyout : null, out = [];
    if (now && w.mid) { const d = Math.round((now / w.mid - 1) * 100); out.push(Math.abs(d) < 10 ? '지금 값은 평소와 비슷합니다.' : `지금 값은 평소보다 ${Math.abs(d).toLocaleString()}% ${d > 0 ? '비쌉니다' : '쌉니다'}.`); }
    if (w.demand) {
      const list = bands(id, w), top = list.reduce((a, b) => (b.n > (a?.n || 0) ? b : a), null), here = list.find((b) => b.now);
      if (top) out.push(`24시간 동안 ${top.name}에서 가장 많이 팔렸습니다(추정).`);
      if (here && !here.n && here.hours >= 3) out.push('지금 가격대에서는 팔린 흔적이 없습니다.');
    }
    return out.join(' ');
  }
  const product = (id, name) => [    el('a', { className: 'it', href: `https://www.wowhead.com/forever/ko/item=${id}`, target: '_blank', rel: 'noopener' }, icon(id), name),
    unitPrice(id),
    effect(id) || REAGENTS.has(id) ? el('div', { className: 'fx', textContent: effect(id) || '제작 재료' }) : null,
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
    else if (s) t = k ? `${s}실버 ${k}쿠퍼` : `${s}실버`;
    else t = `${k}쿠퍼`;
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
  // 최근 7일 기록(한국만). 다 받으면 7일 최저가를 붙이고, 7일 중간값도 스캔이 드문 AHledger 값 대신 이 기록으로 바꾼다.
  const week = window.WeekHistory(Object.keys(window.HERB_ICONS), () => {
    drawWeek();
    if (week.state.version === weekSeen || state.region !== 'kr' || !state.asOf) return;
    weekSeen = week.state.version; attachWeek(state.prices, state.faction); update(true);
  });
  let weekSeen = 0;
  const weekOf = (id, side = state.faction) => (state.region === 'kr' ? week.stat(side, id) : undefined);
  function attachWeek(prices, side) {
    if (state.region !== 'kr' || !week.state.version) return;
    for (const id in prices) {
      const w = weekOf(id, side), p = prices[id];
      const m = week.low(side, id), live = p.quantity && p.minBuyout || Infinity;
      if (m) { p.low30 = Math.min(m.low, live); p.low30At = m.low < live ? m.at : null; }
      if (w) { p.low7 = Math.min(w.low, p.quantity && p.minBuyout || Infinity); p.median7d = w.mid; }
    }
  }
  const PLAN = { week: 'median7d', low: 'low7', now: 'minBuyout' }; // 전략 단추마다 쓰는 판매가 기준
  const weekBasis = () => ($('basis').value === 'low7' ? 'low7' : 'median7d');
  const SAY = {
    median7d: '최근 7일의 중간값과 지금 최저가 중 낮은 값에 판다고 봅니다.',
    low7: '최근 7일에 가장 쌌던 값에 판다고 봅니다. 값이 다시 떨어져도 남는지 확인할 때 고르세요. 재료는 지금 값으로 삽니다.',
    minBuyout: '지금 최저가에 판다고 봅니다. 급등했을 때는 실제보다 많이 버는 것처럼 나옵니다.',
    median: '지금 올라온 매물의 중간값에 판다고 봅니다. 최저가보다 비싸 바로 팔리지 않을 수 있습니다.',
  };
  function drawWeek() {
    const kr = state.region === 'kr', { phase, done, total } = week.state, box = $('week-state');
    $('basis-say').textContent = !kr && $('basis').value === 'low7' ? '7일 최저가 기록은 한국만 있어 7일 중간값으로 계산합니다.' : SAY[$('basis').value];
    for (const e of [$('basis').querySelector('[value=low7]'), document.querySelector('[data-plan=low]')]) e.disabled = !kr;
    const again = (text) => el('button', { type: 'button', textContent: text, onclick() { week.load(); } });
    box.replaceChildren(...(!kr || phase === 'ready' ? [] : phase === 'error' ? [`${week.state.limited ? '요청이 많아 7일 시세가 잠시 막혔습니다. 한 시간 안에 풀립니다.' : '7일 시세를 받지 못했습니다.'} ${week.state.version ? '지난번에 받은 기록으로 보여줍니다.' : '7일 중간값은 예전 스캔 값입니다.'} `, again('다시 시도')]
      : phase === 'idle' && thrifty ? ['데이터 절약 모드라 지난 시세(약 15~30MB)를 받지 않았습니다. ', again('받기')] : [`7일 시세를 받는 중${total ? ` (${done}/${total})` : ''}. 다 받으면 금액이 한 번 바뀝니다.`]));
  }
  const thrifty = !!navigator.connection?.saveData;

  let basisAs = null; // 전략을 지금 시세로 계산하는 동안만 판매가 기준을 바꾼다
  const withBasis = (b, run) => { const was = basisAs; basisAs = b; try { return run(); } finally { basisAs = was; } };
  const price = (id) => {
    if (mine()[id] != null) return mine()[id];
    const p = state.prices[id];
    if (!p) return null;
    let basis = basisAs || $('basis').value;
    if (basis === 'low7' && p.low7 == null) basis = 'median7d'; // 7일 기록은 한국에만 있다
    const v = p[basis] ?? p.median ?? p.minBuyout;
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
    mount: +$('mount').value, gather: num('gather', 1, 600, 12) + (+$('mount').value > 1 ? num('summon', 0, 60, 3) : 0), rare: rareRate(),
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
  // 재료를 사는 값. 최저가가 중간값의 절반도 안 되면 한두 개뿐인 헐값 매물로 보고 중간값을 쓴다.
  const bulk = (p) => (state.fresh && p.median && p.minBuyout < p.median / 2 ? p.median : p.minBuyout);
  // 상인이 무제한으로 파는 재료는 경매장이 더 싸고 매물도 200개가 넘을 때만 경매장 값을 쓴다. 약병은 한 번에 수십 개씩 사기 때문이다.
  const orVendor = (id, ah) => (state.prices[id]?.quantity >= 200 ? Math.min(ah ?? Infinity, vendor(id)) : vendor(id));
  function reprice(recipes) {
    recipes = recipes.map((r) => {
      if (!r.reagents.some((x) => vendor(x.id))) return r;
      const reagents = r.reagents.map((x) => (vendor(x.id) ? { ...x, price: orVendor(x.id, x.price) } : x));
      const unpriced = reagents.filter((x) => x.price == null).map((x) => x.name);
      return { ...r, reagents, unpriced, cost: unpriced.length ? null : reagents.reduce((s, x) => s + x.qty * x.price, 0) };
    });
    if (!state.fresh) return recipes;
    const now = (id) => { const p = state.prices[id]; return p?.quantity ? (p.quantity >= 10 ? p.minBuyout : p.median) : null; };
    const buy = (id) => { const p = state.prices[id]; return p?.quantity >= 10 ? bulk(p) : now(id); };
    return recipes.map((r) => {
      const reagents = r.reagents.map((x) => ({ ...x, price: vendor(x.id) ? orVendor(x.id, buy(x.id) ?? x.price) : buy(x.id) ?? x.price }));
      const unpriced = reagents.filter((x) => x.price == null).map((x) => x.name), sale = now(r.result.id), made = (r.result.qtyMin + r.result.qtyMax) / 2 || 1;
      return { ...r, reagents, unpriced, cost: unpriced.length ? null : reagents.reduce((s, x) => s + x.qty * x.price, 0),
        resultPrice: sale, netValue: sale == null ? null : sale * made * (1 - M.AH_CUT), resultListed: state.prices[r.result.id]?.quantity ?? 0 };
    });
  }

  async function load(force) {
    const f = house(), id = ++state.loadId; state.ready = false; // 받는 동안 남아 있는 것은 다른 경매장의 시세일 수 있다
    const hit = state.cache[f];
    if (!force && hit && Date.now() - hit.at < 15 * 60e3) return apply(hit);
    status('시세를 불러오는 중');
    const [table, craft] = await Promise.allSettled([
      fetchPrices(state.faction, state.region), get(`${API}/crafting/${market()}?profession=Alchemy`, 'json'),
    ]);
    if (id !== state.loadId) return; // 그사이 진영이나 국가를 바꿨다
    if (table.status === 'rejected') {
      apply(hit || { prices: {}, recipes: [], asOf: null });
      const why = table.reason instanceof TypeError ? '인터넷 연결을 확인하세요' : table.reason.message;
      return status(`시세를 불러오지 못했습니다. ${why}.`, true);
    }
    const { prices, asOf, fresh, missed } = table.value;
    const ok = craft.status === 'fulfilled';
    const entry = { at: Date.now(), prices, asOf, fresh, missed, recipes: ok ? craft.value.recipes : [], page: ok && craft.value.attribution?.url };
    if (ok) state.cache[f] = entry;
    apply(entry);
    if (!ok) status('약초 시세는 받았지만 연금술 시세를 불러오지 못했습니다. 새로고침하세요.', true);
  }

  const ago = (t) => { const h = (Date.now() - t) / 36e5; return h < 1 ? `${Math.max(1, Math.round(h * 60))}분 전` : h < 48 ? `${Math.round(h)}시간 전` : `${Math.round(h / 24)}일 전`; };
  function apply(e) {
    attachWeek(e.prices, state.faction);
    Object.assign(state, { prices: e.prices, asOf: e.asOf, fresh: !!e.fresh, manual: null, ready: true });
    state.recipes = reprice(e.recipes);
    if (e.page && /^https:\/\/ahledger\.com\//.test(e.page)) $('ahl').href = e.page;
    if (e.asOf && Object.keys(e.prices).length) {
      const h = (Date.now() - e.asOf) / 36e5, age = ago(e.asOf);
      status((e.missed ? '최신 시세를 받지 못해 예전 시세를 씁니다. ' : '') + `경매장 ${e.fresh ? '시세' : '스캔'}: ${age}` + (h > 48 ? '. 지금 가격과 다를 수 있습니다' : ''), h > 48 || e.missed);
    } else status('이 경매장의 시세가 없습니다', true);
    update(true); drawWeek();
    if (state.region === 'kr' && !thrifty) week.load();
  }

  // 시세나 설정이 바뀌었을 때. 열려 있는 탭은 money.js가 다시 그린다. calm은 사람이 바꾼 것이 아니어서 천천히 다시 그려도 된다는 뜻이다
  function update(calm) {
    herbOld = true; herbCalm = !!calm;
    $('summon').disabled = +$('mount').value <= 1;
    drawAlchemy(); drawHyjal();
    window.App.onUpdate?.();
  }

  /* 동선을 짜고 지역 순위를 매기는 일은 몇 초가 걸리므로 약초채집 탭이 열려 있을 때만 한다. 그 밖에는 herbOld로 낡았다고만 적어 두고, 탭을 열 때 계산한다.
     조금씩 나눠 계산해 화면이 멈추지 않게 하고, 동선을 다 짠 뒤에 사람이 값을 바꾼 것은 한 번에 끝내 누른 자리가 흔들리지 않게 한다.
     동선은 시세와 상관없으므로 브라우저에 남겨 다음에 또 쓴다. 지점 자료나 짜는 방법이 바뀌면(파일 주소의 v값) 버린다. */
  const ROUTES_V = [...document.scripts].map((s) => s.src.match(/\/(?:data|split|ore|route|model)\.js\?v=(\w+)/)?.[1]).filter(Boolean).join(), oldRoutes = store.get('routes', null);
  if (oldRoutes?.v === ROUTES_V) M.memo.load(oldRoutes.r);
  const keepRoutes = () => store.set('routes', { v: ROUTES_V, r: M.memo.save() });
  const pause = () => new Promise((r) => { setTimeout(r); });
  const warmed = new Set();
  let herbOld = true, herbCalm = true, herbRun = 0, herbOf = null; // herbOf: 지금 보이는 순위의 경매장
  async function drawHerb() {
    if (!herbOld || !state.ready) return;
    const run = ++herbRun, quick = !herbCalm, left = () => run !== herbRun || $('p-herb').hidden, opt = options(), level = num('level', 1, 60, 60), list = [];
    const zones = state.asOf ? ZONES.filter((z) => parseInt(z.level || '1', 10) <= level) : [], key = [house(), level, num('skill', 1, 400, 300)].join();
    let last = performance.now();
    for (const [i, z] of zones.entries()) {
      const r = M.best(z, eligible(z), HERBS, price, opt);
      if (r && r.gold > 0) list.push(withPotion({ z, r }));
      if ((quick && warmed.has(key)) || performance.now() - last < 40) continue;
      if (herbOf !== house()) $('rank').replaceChildren(el('li', { className: 'note', textContent: `채집 동선을 계산하는 중 (${i + 1}/${zones.length})` }));
      await pause(); if (left()) return;
      last = performance.now();
    }
    warmed.add(key); herbOld = false; herbOf = house();
    state.ranking = list.sort((a, b) => b.r.gold - a.r.gold);
    if (!list.some((x) => x.z.slug === state.zone)) { state.zone = list[0]?.z.slug || null; state.manual = null; }
    order(); drawRank(); drawZone();
    await pause(); if (left()) return;
    drawSolo(); keepRoutes();
  }
  // 동선을 계산할 때마다 가장 좋은 곳을 적어 둔다. '한눈에 비교'는 새로 계산하지 않고 이것을 보여준다. at은 계산에 쓴 시세의 시각, rough는 7일 기록 없이 계산해 급등한 값이 섞였을 수 있다는 뜻
  const lastBest = () => store.get('best', {})[house()] || {};
  function saveBest(kind, list, gold) {
    const x = list.reduce((a, b) => (a && gold(a) >= gold(b) ? a : b), null);
    if (state.ready && state.asOf) store.set('best', { ...store.get('best', {}), [house()]: { ...lastBest(), [kind]: x && { zone: x.z.name, gold: Math.round(gold(x)), at: state.asOf, rough: state.region === 'kr' && !week.state.version } } });
  }

  const setupTime = () => num('craft-setup', 0, 60, 5) / 60; // 제작품마다 재료를 사고 올리는 시간(시간 단위)
  // 최적 조합. 제작품마다 사고 올리는 시간까지 쳐서, 그 시간에 캐는 것보다 덜 남는 물약은 만들지 않는다. hours가 있으면 채집과 제조를 합친 시간당 수익이, 0이면 총이익이 가장 큰 조합을 고른다.
  function bestMix(stock, base, hours) {
    const { list, limit } = mixCandidates(stock), res = window.PotionPlanner.planSetup(list, { ...stock, ...limit }, base, hours, setupTime());
    // 같은 물약을 캔 약초로 만든 것과 일부를 사서 만든 것은 한 줄로 합친다
    const picks = {};
    list.forEach((x, i) => {
      const n = res.counts[i];
      if (!n) return;
      const p = picks[x.r.recipe.spellId] ??= { r: x.r, listed: x.listed, made: x.made, n: 0, total: 0, time: hours ? setupTime() : 0, used: {}, shop: {} };
      p.n += n; p.total += n * x.gain; p.time += n * x.time;
      for (const id in x.own) p.used[id] = (p.used[id] || 0) + n * x.own[id];
      for (const b of x.bought) { const e = p.shop[b.id] ??= { name: b.name, each: b.each, qty: 0, cost: 0 }; e.qty += n * b.qty; e.cost += n * b.qty * b.each; }
    });
    return { ...res, picks: Object.values(picks).sort((a, b) => b.total - a.total) };
  }
  /* 채집 목표: 추정치대로 벌려면 약초마다 몇 개를 캐야 하는지, 덜 캐면 얼마가 되는지 보여준다.
     덜 캔 만큼 모든 약초가 같은 비율로 줄었다고 보고 물약 조합을 다시 짠다. */
  let goal = null;
  const few = (n) => (n < 10 ? String(+n.toFixed(n < 1 ? 2 : 1)) : Math.floor(n + 1e-9).toLocaleString());
  function drawGoal(z, sim, stock, mode) {
    const all = M.haul(sim.rows, 1000, HERBS, rareRate()); // 다른 약초에서 덤으로 나오는 검은 연꽃까지 센다
    const herbs = sim.rows.map((x) => ({ id: HERBS[x.slug].id, qty: all[HERBS[x.slug].id] / 1000 })).filter((x) => x.qty >= 0.05);
    const at = (f) => withBasis(PLAN[mode], () => bestMix(M.haul(sim.rows.map((x) => ({ ...x, qty: x.qty * f, nodes: x.nodes * f })), 1, HERBS, rareRate()), sim.gold * f, 1).rate);
    $('goal').hidden = !herbs.length;
    if (!herbs.length) { goal = null; return; }
    $('goal-say').textContent = `한 시간에 약 ${Math.round(sim.nodes)}번 캐야 합니다. 한 바퀴(약 ${Math.round(sim.lap / 60)}분)마다 아래 개수가 모이면 추정치대로 가고 있는 것입니다.`;
    $('goal-herbs').tBodies[0].replaceChildren(...herbs.map((x) => el('tr', {}, el('td', {}, item(x.id, MATS[x.id])), ...[x.qty, x.qty * sim.lap / 3600, x.qty / 6].map((n) => el('td', { className: 'n', textContent: `${few(n)}개` })))));
    const top = herbs[0];
    $('goal-head').textContent = `${MATS[top.id]} (1시간)`;
    $('goal-tiers').tBodies[0].replaceChildren(...[1, 0.75, 0.5, 0.25].map((f) => el('tr', {}, el('td', { textContent: `${f * 100}%` }), el('td', { className: 'n', textContent: `${few(top.qty * f)}개` }), el('td', { className: 'n gold', textContent: money(at(f)) }), el('td', { className: 'n', textContent: money(sim.gold * f) }))));
    const pick = $('goal-herb'), same = goal?.zone === z.slug, was = pick.value;
    pick.replaceChildren(...herbs.map((x) => el('option', { value: x.id, textContent: MATS[x.id] })));
    if (same && herbs.some((x) => String(x.id) === was)) pick.value = was; else $('goal-n').value = '';
    goal = { zone: z.slug, herbs, at };
    checkGoal();
  }
  function checkGoal() {
    const out = $('goal-out'), n = +$('goal-n').value, min = +$('goal-min').value, x = goal?.herbs.find((h) => String(h.id) === $('goal-herb').value);
    if (!x || !(n > 0) || !(min > 0)) { out.textContent = '캔 개수와 걸린 시간을 넣으면 추정치에 맞는지 알려줍니다.'; out.className = 'dim'; return; }
    const need = x.qty * min / 60, f = n / need, name = MATS[x.id];
    out.className = f >= 0.95 ? 'up' : 'low';
    out.textContent = `${min}분 목표는 ${few(need)}개이고, 지금은 목표의 ${Math.round(f * 100)}%입니다. 이 속도면 1시간에 ${name} 약 ${few(n * 60 / min)}개, 만들어 팔면 시간당 약 ${money(goal.at(f))}입니다. ${f > 1.05 ? '추정치보다 많이 캐고 있습니다.' : f >= 0.95 ? '추정치만큼 벌고 있습니다.' : '목표보다 적습니다. 경쟁자가 많다면 다른 지역과 비교해 보세요.'}`;
  }
  /* 지역 전략: 한 시간 캔 약초로 무엇을 사서 만들고 얼마에 팔지 순서대로 적는다.
     now면 지금 최저가, low면 7일 최저가, 아니면 7일 중간값에 팔린다고 본다. 판매가 기준을 바꾸면 따라 바뀌고, 여기서 따로 고를 수도 있다. */
  function drawPlan(z, set, r) {
    const mode = store.get('plan-basis', 'week'), box = $('plan');
    box.hidden = !r || !set.size;
    if (box.hidden) return;
    for (const b of document.querySelectorAll('[data-plan]')) b.setAttribute('aria-pressed', b.dataset.plan === mode);
    withBasis(PLAN[mode], () => {
      const opt = options(), keep = 1 - M.AH_CUT, sim = M.simulate(z, set, HERBS, price, opt, r.path), stock = M.haul(sim.rows, 1, HERBS, rareRate());
      const res = bestMix(stock, sim.gold, 1);
      drawGoal(z, sim, stock, mode);
      const { picks } = res, left = { ...stock }, shop = {};
      // 검은 연꽃처럼 몇 개 안 나오는 것은 평균을 소수로 적는다. 금액에는 평균값이 들어가므로 목록에도 있어야 합이 맞는다.
      const mean = M.haul(sim.rows, 1000, HERBS, rareRate());
      for (const id in mean) { mean[id] /= 1000; if (mean[id] < 10) left[id] = mean[id]; else mean[id] = stock[id]; }
      const count = (n) => `${Number.isInteger(n) ? '' : '평균 '}${few(n)}개`, worth = (id) => mean[id] >= 0.01;
      for (const p of picks) {
        for (const id in p.used) left[id] -= p.used[id];
        for (const id in p.shop) { const e = shop[id] ??= { ...p.shop[id], qty: 0, cost: 0 }; e.qty += p.shop[id].qty; e.cost += p.shop[id].cost; }
      }
      const li = (title, ...kids) => el('li', {}, el('strong', { textContent: title }), ...kids), row = (id, text, ...more) => { const e = el('div', { className: 'plan-row' }, item(id, text), ...more); e.firstChild.dataset.big = id; return e; };
      const dim = (t) => el('span', { className: 'dim', textContent: t }), gold = (t) => el('span', { className: 'gold', textContent: t });
      const main = sim.rows.map((x) => HERBS[x.slug].id), also = Object.keys(stock).filter((id) => worth(id) && !main.includes(+id)), spare = Object.entries(left).filter(([id, n]) => n >= 0.01 && price(id)).sort((a, b) => b[1] * price(b[0]) - a[1] * price(a[0]));
      const buys = Object.entries(shop).sort((a, b) => b[1].cost - a[1].cost), spend = buys.reduce((s, [, e]) => s + e.cost, 0);
      $('plan-h').textContent = `${z.name} 전략`;
      $('plan-sum').replaceChildren(...[['이대로 하면 시간당', money(res.rate)], ['약초만 팔면', money(sim.gold)], ['미리 필요한 골드', money(spend)]].map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { className: 'gold', textContent: v }))));
      // 주요 판매 물건: 만든 물약과 남은 약초 가운데 판매 금액이 큰 것. 전체의 5%가 안 되는 것은 아래 '팔기'에만 적는다.
      const sells = [...picks.map((p) => ({ id: p.r.result.id, name: kor(p.r.result.name), make: true, n: p.n * p.made, at: saleNow(p.r.result.id) })), ...spare.map(([id, n]) => ({ id: +id, name: MATS[id], n, at: price(id) }))].map((x) => ({ ...x, sum: x.n * x.at * keep })).sort((a, b) => b.sum - a.sum);
      const all = sells.reduce((s, x) => s + x.sum, 0);
      $('plan-main').hidden = !sells.length;
      $('plan-sells').replaceChildren(...sells.filter((x, i) => !i || x.sum >= all * 0.05).slice(0, 4).map(({ id, name, n, at, sum, make }) => {
        const w = weekOf(id), b = el('button', { type: 'button', className: 'sell' }, el('span', { className: 'sell-h' }, icon(id), el('span', {}, el('strong', {}, name, el('span', { className: `way ${make ? 'make' : ''}`, textContent: make ? '만들어 팔기' : '그냥 팔기' })), el('span', { className: 'dim', textContent: `${count(n)} · 개당 ${money(at)}` }))),
          el('span', { className: 'sell-sum' }, '모두 팔면 ', gold(money(sum))),
          w ? el('span', { className: 'sell-w' }, spark(w, 150, 34), el('span', { className: 'dim' }, el('span', { textContent: `7일 최저 ${money(w.low)}` }), el('span', { textContent: `7일 최고 ${money(w.high)}` }))) : null,
          w?.demand ? el('span', { className: 'dm' }, el('b', { className: DEMAND[w.demand], textContent: `수요 ${w.demand}` }), ` 24시간 판매 약 ${w.sold.toLocaleString()}개(추정)`) : null);
        b.dataset.big = id; return b;
      }));
      $('plan-steps').replaceChildren(...[
        li('캐기', el('p', {}, `한 시간 동안 아래 지도의 동선을 돕니다. 한 바퀴에 약 ${Math.round(sim.lap / 60)}분 걸립니다.`), ...main.filter(worth).map((id) => row(id, `${MATS[id]} ${mean[id] < 10 ? count(mean[id]) : `약 ${few(mean[id])}개`}`)), ...also.map((id) => row(id, `${MATS[id]} ${mean[id] < 10 ? count(mean[id]) : `약 ${few(mean[id])}개`}`, dim('함께 나옴')))),
        picks.length ? li('사기', ...(buys.length ? buys.map(([id, e]) => {
          const shopHere = vendor(id) && e.each >= vendor(id), by = shopHere && window.HERB_MATS[id].by?.[state.faction];
          return row(id, `${e.name} ${e.qty.toLocaleString()}개`, dim(shopHere ? `상인에게 개당 ${money(e.each)}${by ? ` · ${by}` : ''}` : `경매장에서 개당 ${money(e.each)}쯤 · 매물 ${(state.prices[id]?.quantity || 0).toLocaleString()}개`), gold(money(e.cost)));
        }) : [el('p', { textContent: '살 것이 없습니다.' })])) : null,
        picks.length ? li('만들기', ...picks.map((p) => el('div', { className: 'plan-item' }, row(p.r.result.id, `${kor(p.r.result.name)} ${(p.n * p.made).toLocaleString()}개`, dim(`한 번에 ${p.r.reagents.map((x) => `${kor(x.name)} ${x.qty}`).join(', ')}`)), el('div', { className: 'how', textContent: `${clock(p.time)} 들여 ${money(p.total)} 더 법니다. 그 시간에 캐면 ${money(sim.gold * p.time)}입니다.` }), unitPrice(p.r.result.id), howTo(p.r, p.total / p.n))), el('p', { textContent: `사고 올리기와 제조에 모두 ${clock(res.craft + res.setup)} 걸립니다.` })) : null,
        li('팔기', ...picks.map((p) => {
          const id = p.r.result.id, at = saleNow(id), floor = at - p.total / p.n / (p.made * keep), hot = mode === 'now' && spike(id);
          return el('div', { className: 'plan-item' }, row(id, `${kor(p.r.result.name)} ${(p.n * p.made).toLocaleString()}개`, gold(`개당 ${money(at)}`), dim(`지금 경매장에 ${p.listed.toLocaleString()}개`), hot ? el('span', { className: 'spike', textContent: '급등', title: hot }) : null), unitPrice(id, 'open'),
            el('div', { className: 'how', textContent: `개당 ${money(floor)}보다 싸지면 만들지 말고 약초로 파세요.${hot ? ' 지금은 평소보다 비싸므로 몇 개만 올려 팔리는지 먼저 보세요.' : ''}` }));
        }), ...spare.map(([id, n]) => row(id, `${picks.length ? '남은 ' : ''}${MATS[id]} ${count(n)}`, gold(`개당 ${money(price(id))}`)))),
      ].filter(Boolean));
      // 만들 수 있지만 고르지 않은 물약: 캔 약초로 그것만 만들 때 들이는 시간과 더 버는 돈, 그 시간에 캐는 돈을 견준다
      const { list, limit } = mixCandidates(stock), made = new Set(picks.map((p) => p.r.recipe.spellId)), no = [];
      for (const g of new Set(list.map((x) => x.group))) {
        if (made.has(g)) continue;
        const own = list.filter((x) => x.group === g), one = window.PotionPlanner.planRate(own, { ...stock, ...limit }, sim.gold, 1), time = one.craft + setupTime();
        if (one.gain > 0) no.push({ r: own[0].r, gain: one.gain, time, dig: sim.gold * time });
      }
      no.sort((a, b) => b.gain - b.dig - a.gain + a.dig);
      $('plan-no').hidden = !no.length;
      $('plan-no').lastElementChild.replaceChildren(...no.slice(0, 5).map((x) => el('li', {}, big(x.r.result.id, 'span', { className: 'it' }, icon(x.r.result.id), kor(x.r.result.name)), ` ${clock(x.time)} 들여 +${money(x.gain)}, 그 시간에 캐면 ${money(x.dig)}. `, x.gain <= x.dig ? '캐는 편이 낫습니다.' : picks.length ? '위에서 고른 물약이 더 남습니다.' : '')));
      $('plan-note').textContent = picks.length ? `${mixShare() === Infinity ? '만들 수 있는 만큼 만들어 이 값에 다 팔렸을 때의 금액입니다. 한꺼번에 많이 올리면 값이 내려갈 수 있습니다.' : `물약마다 등록 수의 ${num('mix-limit', 1, 100, 10)}%까지만 만들어 다 팔렸을 때의 금액입니다.`} 경매장 수수료 5%는 뺐습니다.${` 물약마다 재료를 사고 올리는 시간 ${num('craft-setup', 0, 60, 5)}분을 쳤습니다. 상세 설정에서 바꿀 수 있습니다.`}` : `재료를 사고 만들어 올리는 시간(물약마다 ${num('craft-setup', 0, 60, 5)}분과 제조 시간)에 약초를 더 캐는 편이 낫습니다. 캔 것은 그대로 파세요.`;
    });
  }
  const potionIncome = (r) => {
    const m = bestMix(M.haul(r.rows, 1, HERBS, rareRate()), r.gold, 1);
    return { total: m.rate, made: m.picks.map((x) => [x.r.result.id, `${kor(x.r.result.name)}(개당 ${money(state.prices[x.r.result.id]?.minBuyout ?? x.r.resultPrice)})`]) };
  };
  const byPotion = () => state.sort === 'potion';
  // 물약까지 만들 때 가장 많이 버는 약초 조합. 어림으로 고르고, 약초로 팔 때의 추천보다 정말 더 버는지 끝까지 계산해 확인한다.
  function forPotion(z, r) {
    const recipes = priced(), rare = rareRate(), setup = setupTime(), worth = (s) => {
      const stock = M.haul(s.rows, 1, HERBS, rare), { list, limit } = mixCandidates(stock, recipes);
      return window.PotionPlanner.quick(list, { ...stock, ...limit }, s.gold, 1, setup);
    };
    const p = M.best(z, eligible(z), HERBS, price, options(), worth, r.herbs);
    return { p, sure: p.score > worth(r) * 1.06 }; // 어림은 정답보다 많아야 5~6% 낮다. 차이가 그보다 크면 다시 확인하지 않아도 된다
  }
  // 지역마다 물약까지 만들 때의 약초 조합(p)과 수익(mix)을 붙인다
  function withPotion(x) {
    const { p, sure } = forPotion(x.z, x.r), same = p.herbs.size === x.r.herbs.size && [...p.herbs].every((h) => x.r.herbs.has(h));
    x.p = same ? x.r : p; x.mix = potionIncome(x.p);
    if (same || sure) return x;
    const herb = potionIncome(x.r);
    if (herb.total >= x.mix.total) { x.p = x.r; x.mix = herb; }
    return x;
  }
  function order() {
    if (!herbOld) { saveBest('herb', state.ranking, (x) => x.r.gold); saveBest('potion', state.ranking, (x) => x.mix.total); }
    state.ranking.sort(byPotion() ? (a, b) => b.mix.total - a.mix.total : (a, b) => b.r.gold - a.r.gold);
    map.places(state.ranking.map(({ z, r, mix }) => ({ z, label: `${z.name} 시간당 약초 ${money(r.gold)}, 물약 ${money(mix.total)}` })));
  }
  const remix = () => {
    if (herbOld) { drawHerb(); return; }
    state.ranking.forEach(withPotion); order(); drawRank(); drawZone(); drawSolo();
  };

  function drawRank() {
    for (const b of document.querySelectorAll('[data-sort]')) b.setAttribute('aria-pressed', b.dataset.sort === state.sort);
    if (herbOf !== house()) return; // 이 경매장의 순위가 아직 없다. 계산이 끝나면 drawHerb가 그린다
    $('rank').replaceChildren(...state.ranking.map(({ z, r, p, mix }, i) => {
      const herbs = (x) => items(x.rows.map((y) => [HERBS[y.slug].id, HERBS[y.slug].name]));
      const what = !byPotion() ? herbs(r)
        : [...herbs(p), ' → ', ...(mix.made.length ? items(mix.made.slice(0, 2)) : ['물약보다 약초로 파는 편이 이득']), mix.made.length > 2 ? ` 외 ${mix.made.length - 2}종` : ''];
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
    if (herbOf !== house()) return;
    const hit = state.ranking.find((x) => x.z.slug === state.zone);
    const tb = $('herbs').tBodies[0];
    if (!hit) {
      $('zone-h').textContent = '표시할 지역이 없습니다'; $('zone-gold').textContent = '';
      map.clear(); for (const id of ['facts', 'map-credit']) $(id).replaceChildren();
      tb.replaceChildren(); showWay(null, []); $('plan').hidden = true; state.result = null; state.zoneName = ''; drawMix(); return;
    }
    const { z } = hit, opt = options();
    let r = byPotion() ? hit.p : hit.r, set = r.herbs;
    if (state.manual) { set = state.manual; r = M.simulate(z, set, HERBS, price, opt, M.shortest(z, set)); }
    const color = Object.fromEntries(Object.keys(z.herbs).map((h, i) => [h, COLORS[i % COLORS.length]]));

    $('zone-h').textContent = z.name;
    const brewed = potionIncome(r).total;
    put('zone-gold', `시간당 ${money(byPotion() ? brewed : r.gold)}`);
    $('facts').replaceChildren(...[
      ['지역 레벨', z.level || '-'], ['한 바퀴', set.size ? `${Math.round(r.lap / 60)}분` : '-'],
      ['동선', `${(r.metres / 1000).toFixed(1)}km`], ['시간당 채집', `${Math.round(r.nodes)}회`], byPotion() ? ['약초로만 팔면', `시간당 ${money(r.gold)}`] : ['물약으로 만들면', `시간당 ${money(brewed)}`],
      ...(opt.rare ? Object.entries(M.rareCount(r.rows, opt.rare)).map(([id, n]) => [item(id, `${MATS[id]}(추정)`), `시간당 ${n.toFixed(1)}개`]) : []),
    ].map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', { textContent: v }))));

    map.show(z, r.path.map(([x, y, h]) => ({ x, y, color: color[h], big: h === 'black-lotus', label: `${HERBS[h].name} ${x}, ${y}` })));
    $('map-credit').replaceChildren('좌표와 지도: ', el('a', { href: `https://metabot.gg/ko_KR/wow-forever/zones/${z.whole || z.slug}`, textContent: `MetaBot.GG ${z.name}` }), '. 휠이나 두 손가락으로 확대하고 끌어서 옮깁니다. 점에 마우스를 올리면 좌표가 나옵니다.');

    showWay(z, r.path);
    drawPlan(z, set, r);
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
  const VIALS = new Set(Object.keys(window.HERB_MATS).filter((id) => vendor(id)).map(Number)); // 상인이 무제한으로 파는 재료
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
  function recipeFrom(slug) {
    const x = window.HERB_RECIPES[slug];
    if (!x) return null;
    const ah = x.id && state.prices[x.id]?.quantity !== 0 && state.prices[x.id]?.minBuyout, bits = [];
    if (x.favor) bits.push(`${FAVOR[state.faction]}에게 상인의 호의 ${x.favor}${x.rep ? `, 평판 ${x.rep}부터` : ''}`);
    else bits.push(x[state.faction] || x.how || '얻는 곳 미확인');
    if (x.old || x[`old_${state.faction}`]) bits.push('(클래식 자료)');
    return { skill: x.skill, text: bits.join(' '), ah, sold: !!x.id };
  }
  function aidFrom(id) {
    const x = window.AID[id];
    if (!x) return null;
    const ah = x.book && state.prices[x.book]?.quantity !== 0 && state.prices[x.book]?.minBuyout;
    return { aid: true, skill: `${x.about ? '약 ' : ''}${x.skill}`, text: x[state.faction] || x.how, ah, sold: !!x.book };
  }
  function howTo(r, gain) {
    const x = recipeFrom(slugOf(r.result.name));
    if (!x) return null;
    const { ah } = x, e = el('div', { className: 'how' }, `숙련도 ${x.skill} · ${x.text}`);
    if (ah) e.append(' · ', el('span', { className: 'gold', textContent: `도안 경매장 ${money(ah)}` }), gain > 0 ? ` (${Math.ceil(ah / gain).toLocaleString()}번 만들면 본전)` : '');
    return e;
  }

  // 물약 제작 한도(등록 수 대비 비율). 비워 두면 제한이 없고, 재료는 올라온 매물 수까지 산다.
  const mixShare = () => { const v = num('mix-limit', 1, 100, 0); return v ? v / 100 : Infinity; };
  function mixCandidates(stock, recipes = priced()) {
    const share = mixShare(), buy = $('mix-buy').checked, keep = 1 - M.AH_CUT;
    // limit는 여러 방식이 함께 나눠 쓰는 한도다. 물약마다 만들 수 있는 횟수와, 재료마다 경매장에서 살 수 있는 양이 들어간다.
    const list = [], limit = {};
    for (const r of recipes) {
      const have = r.reagents.filter((x) => stock[x.id] > 0);
      if (!have.length) continue;
      const listed = r.resultListed || 0, sale = saleNow(r.result.id), spell = r.recipe.spellId;
      if (listed < 10 || !sale || skipped.has(spell)) continue;
      const rest = r.reagents.filter((x) => !(stock[x.id] > 0));
      if (!buy && rest.some((x) => MATS[x.id])) continue;
      const made = (r.result.qtyMin + r.result.qtyMax) / 2 || 1, cap = share === Infinity
        // 제한이 없어도 캔 약초를 적어도 한 가지는 쓰므로, 만들 수 있는 횟수는 이보다 많을 수 없다
        ? have.reduce((s, x) => s + Math.floor(stock[x.id] / x.qty), 0) : Math.max(1, Math.floor((listed * share) / made));
      const time = (window.HERB_CAST[spell] || 3) / 3600; // 1회 제조 시간(시간 단위)
      limit[`cap${spell}`] = cap;
      // 캔 약초를 모두 쓰는 방식과, 그중 일부는 사서 채우는 방식을 따로 후보로 둔다. 적어도 한 가지는 캔 것을 쓴다.
      for (let k = 0; k < (buy ? 2 ** have.length - 1 : 1); k++) {
        const own = {}, bought = [], use = { [`cap${spell}`]: 1 }; let cost = 0;
        have.forEach((x, i) => { if (!(k >> i & 1)) { own[x.id] = use[x.id] = x.qty; cost += x.qty * (price(x.id) || 0) * keep; } });
        for (const x of [...rest, ...have.filter((_, i) => k >> i & 1)]) {
          const each = buyNow(x);
          bought.push({ id: x.id, name: kor(x.name), qty: x.qty, each }); cost += x.qty * each;
          if (!VIALS.has(x.id)) { use[`buy${x.id}`] = x.qty; limit[`buy${x.id}`] = buyable(x.id, share); }
        }
        list.push({ r, group: spell, own, use, bought, listed, made, time, gain: sale * made * keep - cost, cap });
      }
    }
    return { list, limit };
  }
  const buyable = (id, share) => Math.floor((state.prices[id]?.quantity || 0) * Math.min(1, share));

  function drawMix() {
    const own = $('mix-source').value === 'own';
    $('mix-hours-box').hidden = own; $('bag').hidden = !own;
    const hours = own ? 0 : num('mix-hours', 0.1, 24, 1);
    const stock = own ? ownStock() : state.result ? M.haul(state.result.rows, hours, HERBS, rareRate()) : {};
    const worth = (q) => Object.entries(q).reduce((s, [id, n]) => s + n * (price(id) || 0), 0) * (1 - M.AH_CUT);
    // 지역 채집분은 시간당 1개가 안 되는 덤(검은 연꽃)도 평균값으로 넣어 순위의 금액과 맞춘다.
    const raw = own ? worth(stock) : state.result ? state.result.gold * hours : 0;
    const res = bestMix(stock, raw, hours), { picks } = res;
    const left = { ...stock }, shop = {};
    for (const p of picks) {
      for (const id in p.used) left[id] -= p.used[id];
      for (const id in p.shop) { const e = shop[id] ??= { name: p.shop[id].name, qty: 0, cost: 0 }; e.qty += p.shop[id].qty; e.cost += p.shop[id].cost; }
    }
    $('mix-title').textContent = own ? '가진 약초로 만드는 최적 조합' : `${state.zoneName || '선택한 지역'}에서 캔 약초의 최적 조합`;
    $('mix-sum').replaceChildren(...[['약초로만 팔면', raw], ['조합대로 만들면', raw + res.gain], ['더 버는 금액', res.gain]].map(([k, v]) => [k, money(v)]).concat([['제조 시간', clock(res.craft)]], own || !res.setup ? [] : [['사고 올리는 시간', clock(res.setup)]], own ? [] : [['채집과 제조를 합친 시간당', money(res.rate)]]).map(([k, v]) =>
      el('div', {}, el('dt', { textContent: k }), el('dd', { className: 'gold', textContent: v }))));

    $('mix').tBodies[0].replaceChildren(...(picks.length ? picks.map((p) => el('tr', {},
      el('td', {}, ...product(p.r.result.id, kor(p.r.result.name)), howTo(p.r, p.total / p.n)),
      el('td', { className: 'n', textContent: `${p.n * p.made}개` }),
      el('td', {}, ...items(Object.entries(p.used).map(([id, q]) => [id, `${MATS[id] || id} ${q}`]))),
      el('td', { className: 'n up', textContent: `+${money(p.total)}` }),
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

  // 약초 하나만 캘 때 가장 많이 캐는 지역. 다듬지 않은 동선으로 세 곳을 추린 뒤 짧은 동선으로 다시 계산한다.
  function soloZones() {
    const opt = options(), out = {}, solo = (z, h, path) => M.simulate(z, new Set([h]), HERBS, price, opt, path);
    for (const { z } of state.ranking) for (const h of eligible(z)) (out[h] ??= []).push({ z, r: solo(z, h) });
    for (const h in out) out[h] = out[h].sort((a, b) => b.r.nodes - a.r.nodes).slice(0, 3).map(({ z }) => ({ z, r: solo(z, h, M.shortest(z, new Set([h]))) })).sort((a, b) => b.r.nodes - a.r.nodes)[0];
    return out;
  }
  /* 물약 재료 가운데 약초 하나만 한 시간 캐고 나머지는 사서 만든다. 만들고 남은 약초는 그냥 판다.
     cut은 만든 물약 수, sell은 약초만 팔 때, week와 now는 7일 시세와 지금 시세로 만든 시간당 금액이다. */
  function soloPlans() {
    const share = mixShare(), keep = 1 - M.AH_CUT, zones = soloZones(), out = [];
    const nowOf = (id) => { const p = state.prices[id]; return mine()[id] ?? (p ? (p.quantity >= 10 ? p.minBuyout : p.median) ?? p.minBuyout : null) ?? 0; };
    for (const r of priced()) {
      const listed = r.resultListed || 0, made = (r.result.qtyMin + r.result.qtyMax) / 2 || 1, cast = (window.HERB_CAST[r.recipe.spellId] || 3) / 3600, wait = setupTime();
      if (listed < 10 || !saleNow(r.result.id) || skipped.has(r.recipe.spellId)) continue;
      for (const x of r.reagents) {
        const slug = byId[x.id], at = zones[slug];
        if (!at) continue;
        const got = at.r.rows[0].qty, rest = r.reagents.filter((y) => y !== x);
        const n = Math.floor(Math.min(got / x.qty, Math.max(1, listed * share / made), ...rest.filter((y) => !VIALS.has(y.id)).map((y) => buyable(y.id, share) / y.qty)) + 1e-9);
        if (n < 1) continue;
        const side = at.r.gold - got * (price(x.id) || 0) * keep; // 함께 나오는 희귀 재료 값
        const income = (herb, sale, buy) => {
          const sell = side + got * herb * keep, spend = rest.reduce((s, y) => s + y.qty * buy(y), 0);
          return { sell, spend: n * spend, make: (sell + n * (sale * made * keep - spend - x.qty * herb * keep)) / (1 + wait + n * cast) };
        };
        const week = income(price(x.id) || 0, saleNow(r.result.id), buyNow), now = income(nowOf(x.id), nowOf(r.result.id), (y) => mine()[y.id] ?? y.price);
        if (week.make > week.sell || now.make > now.sell) out.push({ r, x, slug, z: at.z, got, rest, n, made, listed, week, now });
      }
    }
    return out;
  }
  const SOLO = 12; let soloLimit = SOLO, soloList = [];
  function drawSolo() {
    const by = store.get('solo-sort', 'week');
    for (const b of document.querySelectorAll('[data-solo-sort]')) b.setAttribute('aria-pressed', b.dataset.soloSort === by);
    $('solo-week').textContent = weekBasis() === 'low7' ? '시간당(7일 최저가)' : '시간당(7일 시세)';
    soloList = withBasis(weekBasis(), soloPlans).sort((a, b) => b[by].make - a[by].make);
    const cell = (v) => el('td', { className: 'n gold' }, money(v.make), el('div', { className: `how ${v.make > v.sell ? 'up' : 'down'}`, textContent: `${v.make > v.sell ? '+' : '-'}${money(Math.abs(v.make - v.sell))}` }));
    $('solo').tBodies[0].replaceChildren(...(soloList.length ? soloList.slice(0, soloLimit).map((p) => {
      const id = p.r.result.id, hot = spike(id);
      return el('tr', {},
        el('td', {}, ...product(id, kor(p.r.result.name)), hot ? el('span', { className: 'spike', textContent: '급등', title: hot }) : null),
        el('td', {}, ...items([[p.x.id, `${HERBS[p.slug].name} ${Math.round(p.got)}개`]]), el('button', { type: 'button', className: 'go', textContent: p.z.name, ariaLabel: `${p.z.name}에서 ${HERBS[p.slug].name}만 캐는 동선 보기`, onclick() {
          store.set('plan-basis', by === 'week' && weekBasis() === 'low7' ? 'low' : by); pickZone(p.z.slug); state.manual = new Set([p.slug]); drawZone(); $('zone-h').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        } })),
        el('td', {}, ...(p.rest.length ? items(p.rest.map((y) => [y.id, `${kor(y.name)} ${y.qty * p.n}`])) : ['없음'])),
        el('td', { className: 'n' }, `${(p.n * p.made).toLocaleString()}개`, el('div', { className: 'how', textContent: `등록 ${p.listed.toLocaleString()}` })),
        cell(p.week), cell(p.now));
    }) : [el('tr', {}, el('td', { colSpan: 6, textContent: '지금은 사서 섞는 것보다 약초로 파는 편이 낫습니다.' }))]));
    label($('solo')); $('solo-more').hidden = soloList.length <= soloLimit;
  }

  function drawBag() {
    $('bag').replaceChildren(...Object.entries(MATS).sort((a, b) => (HERBS[byId[b[0]]]?.skill ?? 301) - (HERBS[byId[a[0]]]?.skill ?? 301)).map(([id, name]) =>
      el('label', {}, item(id, name), el('input', { type: 'number', min: 0, step: 1, value: state.bag[id] || '', placeholder: '0', oninput() {
        const n = Math.floor(parseFloat(this.value)); if (n > 0) state.bag[id] = n; else delete state.bag[id];
        store.set('bag', state.bag); drawMix();
      } }))));
  }

  // 재료를 모두 사서 만들어 파는 계산. 추천 제작량은 완성품과 재료 매물의 일정 비율, 하루 판매량(자료가 있을 때), 쓸 골드 가운데 가장 작은 쪽에 맞춘다.
  // pre는 조건 칸의 앞말로, 연금술은 alch, 응급치료는 aid다. 조건 칸이 없는 제작·마법부여 탭은 비워 두고 기본값(5분, 10%, 골드 제한 없음)을 쓴다.
  // shop({ id: 쿠퍼 })을 주면 경매장 대신 상인에게 파는 계산이다. 수수료가 없고, 완성품은 얼마든지 사 주므로 재료 매물만 제작량을 묶는다.
  function plansOf(recipes, pre, shop) {
    const setup = (pre ? num(`${pre}-setup`, 0, 60, 5) : 5) / 60, share = (pre ? num(`${pre}-share`, 1, 100, 10) : 10) / 100, budget = !pre || $(`${pre}-budget`).value === '' ? Infinity : num(`${pre}-budget`, 0, 1e6, 0) * 10000;
    return recipes.map((r) => {
      const { cost } = margin(r), made = (r.result.qtyMin + r.result.qtyMax) / 2 || 1, sale = shop ? shop[r.result.id] : saleNow(r.result.id);
      if (!sale || !cost) return null;
      const income = sale * made * (shop ? 1 : 1 - M.AH_CUT), gain = income - cost, once = !!window.CRAFT_WAIT[r.recipe.spellId];
      const mats = r.reagents.filter((x) => !VIALS.has(x.id)).map((x) => ({ x, have: state.prices[x.id]?.quantity ?? 0 }));
      const short = mats.find(({ x, have }) => have < x.qty)?.x;
      let n = short ? 0 : Math.max(1, Math.floor(Math.min(shop ? Infinity : (r.resultListed || 0) * share / made, ...mats.map(({ x, have }) => have * share / x.qty), !shop && r.resultSalesPerDay > 0 ? r.resultSalesPerDay / made : Infinity)));
      if (once) n = Math.min(n, 1);
      const poor = n > 0 && cost > budget;
      n = Math.min(n, Math.floor(budget / cost));
      // 시간은 제작품마다 재료를 사고 올리는 시간(setup)에 제조 시간을 더한다. 변환은 이어서 만들 수 없어 시간당 이익을 내지 않는다.
      const cast = (window.HERB_CAST[r.recipe.spellId] || 3) / 3600, time = n ? setup + n * cast : 0;
      return { r, cost, income, gain, rate: gain / cost, made, once, short, poor, n, total: n * gain, cast, setup, time, hourly: n && !once && time ? n * gain / time : null, mats, share, budget };
    }).filter(Boolean);
  }
  const alchPlans = () => plansOf(priced(), 'alch');
  // 한 시간 계획: 남은 시간, 골드, 재료 매물 안에서 시간당 이익이 가장 큰 제작품부터 차례로 채운다. 근사 해라 완벽한 최적은 아니다.
  function hourPlan(list) {
    const used = {}, steps = []; let time = 1, gold = list[0]?.budget ?? 0, moved = false;
    const pool = new Set(list.filter((p) => p.n > 0 && p.gain > 0));
    while (pool.size) {
      let best = null;
      for (const p of pool) {
        if (p.once && moved) continue; // 변환끼리는 대기시간을 함께 쓴다
        const n = Math.floor(Math.min(p.n, gold / p.cost, (time - p.setup) / p.cast + 1e-9, ...p.mats.map(({ x, have }) => (Math.max(have * p.share, x.qty) - (used[x.id] || 0)) / x.qty + 1e-9)));
        if (n < 1) continue;
        const spent = p.setup + n * p.cast, worth = n * p.gain / spent;
        if (!best || worth > best.worth) best = { p, n, spent, worth };
      }
      if (!best) break;
      const { p, n, spent } = best;
      for (const { x } of p.mats) used[x.id] = (used[x.id] || 0) + n * x.qty;
      time -= spent; gold -= n * p.cost; moved ||= p.once; pool.delete(p); steps.push({ p, n });
    }
    const sum = (f) => steps.reduce((s, x) => s + f(x), 0);
    return { steps, gain: sum(({ p, n }) => n * p.gain), cost: sum(({ p, n }) => n * p.cost), time: 1 - time };
  }
  // 재료 이름 옆에 붙이는 표시. 표시가 없으면 경매장에서 산다.
  const wayTag = (id) => {
    const m = window.HERB_MATS[id];
    return m?.vendor ? el('span', { className: 'way', textContent: '상인' }) : m?.make ? el('span', { className: 'way make', textContent: '제작 가능' }) : null;
  };
  const ALCH_SORT = { hourly: (x) => x.hourly ?? -1e15, total: (x) => x.total, rate: (x) => x.rate, gain: (x) => x.gain };
  const alchSort = () => (ALCH_SORT[state.alchSort] ? state.alchSort : 'hourly');
  const madeName = (x) => KO[slugOf(x.name)] || nameOf(x.id) || x.name;
  // 연금술 탭의 찾기. 이름이 맞으면 2, 효과나 재료가 맞으면 1, 아니면 0. 찾는 글이 없으면 모두 2
  const plain = (s) => s.toLowerCase().replace(/\s/g, '');
  const seeking = () => $('potion-find').value.trim().toLowerCase();
  const doing = (id, q) => (effect(id) || '').toLowerCase().includes(q); // 문장이라 띄어쓰기까지 맞춰 본다. '감지 능력'이 '지능'으로 잡히지 않게
  const seek = (r, q) => (plain(madeName(r.result)).includes(plain(q)) ? 2 : doing(r.result.id, q) || r.reagents.some((x) => plain(madeName(x)).includes(plain(q))) ? 1 : 0);
  // 찾은 수를 적고, 조건에 걸려 안 보이는 것이 있으면 조건을 푸는 단추를 붙인다
  const sayFound = (id, text, off, clear) => $(id).replaceChildren(text, ...(off ? [`, 정한 조건에 걸려 안 보이는 것 ${off}가지 `, el('button', { type: 'button', textContent: '조건 없이 보기', onclick: clear })] : []));
  // 어디에 올려도 큰 툴팁이 뜨는 요소
  const big = (id, tag, ...rest) => { const e = el(tag, ...rest); e.dataset.big = id; return e; };
  function drawHour(pre, plan) {
    $(`${pre}-sum`).replaceChildren(...[['한 시간 이익', `약 ${money(plan.gain)}`], ['필요한 골드', money(plan.cost)], ['걸리는 시간', clock(plan.time)]].map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { className: 'gold', textContent: v }))));
    $(`${pre}-list`).replaceChildren(...plan.steps.map(({ p, n }) => big(p.r.result.id, 'li', {}, item(p.r.result.id, madeName(p.r.result)), ` ${n.toLocaleString()}회${p.where ? `, ${p.where}` : ''} `, el('span', { className: 'up', textContent: `+${money(n * p.gain)}` }))));
    $(pre).hidden = !plan.steps.length;
  }
  // 만들어 파는 표의 한 줄. learn은 이름 아래에 붙는 배우는 방법.
  function planRow(p, learn) {
    const { r, cost, income, gain, n } = p, hot = spike(r.result.id), sub = (...kids) => el('div', { className: 'aux' }, ...kids);
    return el('tr', {},
      el('td', {}, ...product(r.result.id, madeName(r.result)), hot ? el('span', { className: 'spike', textContent: '급등', title: hot }) : null, learn),
      el('td', {}, ...r.reagents.flatMap((x, i) => [i ? ' ' : '', el('span', { className: 'mat' }, item(x.id, `${madeName(x)} ${x.qty}`), wayTag(x.id))])),
      el('td', { className: 'n', textContent: money(cost) }), el('td', { className: 'n' }, money(income), p.made > 1 ? sub(`${p.made}개`) : null, p.where ? sub(el('span', { className: 'dest', textContent: p.where })) : null, p.other ? sub(p.other) : null),
      el('td', { className: 'n ' + (gain > 0 ? 'up' : 'down') }, money(gain), sub(`${Math.round(p.rate * 100).toLocaleString()}%`)),
      el('td', { className: 'n' }, ...(n ? [`${n.toLocaleString()}회`, sub(money(n * cost)), sub(p.once ? '대기시간 있음' : clock(p.time))] : [sub(p.short ? `${madeName(p.short)} 매물 부족` : p.poor ? '골드 부족' : '-')])),
      el('td', { className: 'n gold', textContent: n ? money(p.total) : '-' }),
      el('td', { className: 'n gold', textContent: p.hourly != null ? money(p.hourly) : '-' }),
      el('td', { className: 'n' }, (r.resultListed ?? 0).toLocaleString(), r.resultSalesPerDay > 0 ? sub(`하루 약 ${Math.round(r.resultSalesPerDay).toLocaleString()}개 판매`) : null));
  }
  function drawAlchemy() {
    const herbOnly = $('herb-only').checked, liquid = $('liquid').checked, gainOnly = $('gain-only').checked, key = ALCH_SORT[alchSort()];
    const herbIds = new Set([...Object.values(HERBS).map((h) => h.id), ...HYJAL.map((x) => x[0])]);
    $('alch-skill2').value = $('alch-skill').value;
    for (const b of document.querySelectorAll('[data-alch-sort]')) b.setAttribute('aria-pressed', b.dataset.alchSort === alchSort());
    // 지금 만들 수 없는 것(재료 매물 없음, 골드 부족)은 어느 정렬에서나 뒤로 보낸다
    const q = seeking(), found = alchPlans().filter((p) => seek(p.r, q));
    const list = found.filter((p) => (!herbOnly || p.r.reagents.some((x) => herbIds.has(x.id))) && (!liquid || (p.r.resultListed || 0) >= 10) && (!gainOnly || p.gain > 0))
      .sort((a, b) => seek(b.r, q) - seek(a.r, q) || (b.n > 0) - (a.n > 0) || key(b) - key(a) || b.gain - a.gain);
    sayFound('alch-count', q ? `찾은 것 ${list.length}가지` : '', q && found.length - list.length, () => { for (const f of ['gain-only', 'liquid', 'herb-only']) $(f).checked = false; $('liquid').onchange(); });
    drawHour('hour', hourPlan(list));
    const pct = (p) => `${Math.round(p.rate * 100).toLocaleString()}%`, sub = (...kids) => el('div', { className: 'aux' }, ...kids);
    $('alch-top').replaceChildren(...list.filter((p) => p.n > 0 && p.gain > 0).slice(0, 3).map((p, i) => big(p.r.result.id, 'li', {}, el('span', { className: 'medal', textContent: String(i + 1) }), icon(p.r.result.id),
      el('div', {}, el('strong', { textContent: kor(p.r.result.name) }), el('div', { className: 'gold-big' }, p.hourly != null ? `시간당 ${money(p.hourly)}` : `+${money(p.total)}`), sub(`${p.n.toLocaleString()}회 제작 · ${clock(p.time)} · 이익 ${money(p.total)}`), sub(`재료비 ${money(p.n * p.cost)} · 이익률 ${pct(p)}`)))));
    const tb = $('alch').tBodies[0];
    tb.replaceChildren(...list.slice(0, state.limit).map((p) => planRow(p, howTo(p.r, p.gain))));
    if (!list.length) tb.append(el('tr', {}, el('td', { colSpan: 9, textContent: q && !found.length ? '찾는 물약이 없습니다. 이름, 효과, 재료의 일부만 넣어 보세요.' : state.recipes.length ? '조건에 맞는 제작법이 없습니다. 위의 조건을 바꿔 보세요.' : '연금술 시세를 기다리는 중입니다.' })));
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
  window.App = { house, market, regionName, $, API, M, COLORS, el, pic, thumb, put, icon, item, items, label, num, money, price, spike, saleNow, options, get, fetchPrices, reprice, state, store, mine, priceInput, showWay, copyWay, alchPlans, plansOf, hourPlan, drawHour, planRow, vendor, clock, kor, margin, howTo, madeName, plain, seeking, seek, doing, sayFound, drawAlchemy, FIRST, attachWeek, weekBasis, weekOf, monthSince, spark, big, DEMAND, HERBS, MATS, byId, skillOf, slugOf, HYJAL, zonesOf: (h) => [...(HERB_ZONES[h] || [])].sort((a, b) => b[1] - a[1]),
    drawHerb, lastBest, saveBest, keepRoutes, ago, pause,
    // 다른 탭에서 지역과 약초를 정해 들어온다. 약초채집 탭을 연 다음에 부른다
    async pickHerb(zone, herb) {
      state.zone = zone; store.set('zone', zone); state.manual = new Set([herb]);
      if (herbOld) await drawHerb(); else { drawRank(); drawZone(); }
      map.focus();
    } };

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
  $('region').onchange = () => { state.region = $('region').value; store.set('region', state.region); nameRegion(); drawWeek(); load(); };
  $('basis').addEventListener('change', () => { store.set('plan-basis', { low7: 'low', minBuyout: 'now' }[$('basis').value] || 'week'); drawWeek(); });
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
  const MIX = ['mix-source', 'mix-hours', 'mix-limit', 'mix-buy'], mixSaved = store.get('mix', {});
  for (const f of MIX) {
    const k = f === 'mix-buy' ? 'checked' : 'value';
    if (f in mixSaved) $(f)[k] = mixSaved[f];
    $(f).addEventListener('change', () => { store.set('mix', { ...store.get('mix', {}), [f]: $(f)[k] }); remix(); });
  }
  for (const b of document.querySelectorAll('[data-solo-sort]')) b.onclick = () => { store.set('solo-sort', b.dataset.soloSort); soloLimit = SOLO; drawSolo(); };
  // 약초나 조건을 바꾸면 위에 있는 전략 칸의 길이가 달라진다. 누른 표나 단추가 제자리에 있도록 그만큼 화면을 옮긴다.
  let held = null;
  for (const type of ['click', 'change']) {
    window.addEventListener(type, (e) => {
      const at = e.target.closest?.('.go') ? null : e.target.closest?.('#herbs, .herb-head, #p-herb .mix-opts, #mix, #mix-skipped, #bag');
      const box = at?.id === 'mix-skipped' ? $('mix') : at; // 뺀 물약 칸은 누르면 사라질 수 있다
      held = box ? { box, top: box.getBoundingClientRect().top } : null;
    }, true);
    window.addEventListener(type, () => {
      if (held?.box.getClientRects().length) window.scrollBy({ top: held.box.getBoundingClientRect().top - held.top, behavior: 'instant' });
      held = null;
    });
  }
  for (const id of ['goal-herb', 'goal-n', 'goal-min']) $(id).addEventListener('input', checkGoal);
  for (const b of document.querySelectorAll('[data-plan]')) b.onclick = () => { store.set('plan-basis', b.dataset.plan); drawZone(); };
  $('solo-more').onclick = () => { soloLimit += 24; drawSolo(); };
  // 아이콘 툴팁. 마우스는 올리면, 터치는 아이콘을 누르면, 키보드는 제작품 이름에 초점이 가면 뜬다.
  const tip = el('div', { id: 'tip', role: 'tooltip', hidden: true });
  document.body.append(tip);
  const hideTip = () => { tip.hidden = true; tip.at = null; };
  const nameOf = (id) => {
    if (MATS[id] || window.HERB_MATS[id]?.name) return MATS[id] || window.HERB_MATS[id].name;
    for (const r of state.recipes) { if (r.result.id === id) return kor(r.result.name); for (const x of r.reagents) if (x.id === id) return kor(x.name); }
    return KO[window.HERB_MADE[id]] || window.ITEM_NAMES[id] || '';
  };
  // 지금 하나 사는 값: 상인이 팔면 둘 중 싼 쪽
  const buyOne = (id) => {
    const p = state.prices[id], ah = mine()[id] ?? (p?.quantity === 0 ? null : (p && bulk(p)) ?? price(id));
    return vendor(id) ? mine()[id] ?? orVendor(id, ah) : ah ?? null;
  };
  const HERB_ZONES = {}; // 약초마다 자리가 많은 지역 순
  for (const z of Object.values(ZONES)) for (const [h, v] of Object.entries(z.herbs)) (HERB_ZONES[h] ||= []).push([z.name, v.pins.length, z.slug]);
  const FISH = new Map(); // 낚아서 얻는 것마다 [지역, 어획 비율(%)]
  for (const z of window.FISH_DATA.zones) for (const [id, s] of Object.entries(z.items)) FISH.set(+id, [...(FISH.get(+id) || []), [z.name, s]]);
  // 구하는 곳: 상인, 경매장, 직접 만들기, 채집이나 드롭
  function sources(id) {
    const m = window.HERB_MATS[id] || {}, p = state.prices[id], rows = [], herb = byId[id];
    const row = (k, ...v) => rows.push(el('div', { className: 'src' }, el('b', { textContent: k }), el('span', {}, ...v)));
    if (m.vendor) row('상인', `${m.pack > 1 ? `${m.pack}개 ${money(m.vendor * m.pack)}` : money(m.vendor)} · ${m.by[state.faction] || '파는 곳은 확인하지 못함'}`);
    row('경매장', p?.minBuyout && p.quantity !== 0 ? `최저가 ${money(p.minBuyout)}${p.quantity ? ` · ${p.quantity.toLocaleString()}개 등록` : ''}` : '지금 매물 없음');
    if (herb && HERB_ZONES[herb]) row('캐기', HERB_ZONES[herb].sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]).join(', '));
    else if (HYJAL.some((x) => x[0] === id)) row('캐기', '하이잘 산 약초채집');
    else if (FISH.has(id)) row('낚기', FISH.get(id).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([z, s]) => `${z} ${s}%`).join(', '));
    else if (m.from) row('얻기', m.from);
    return rows;
  }
  // 직접 만드는 법: 들어가는 재료를 아이콘, 개수, 지금 사는 값과 함께 늘어놓는다
  function makes(id) {
    const list = window.HERB_MATS[id]?.make?.map(([how, n, mats, note]) => [note ? `${how}, ${note}` : how, n, mats])
      || (window.MADE[id] || []).map(([prof, n, mats, about]) => { const at = window.CRAFT_RECIPES[id]?.[1]; return [prof === '연금술' || prof === '응급치료' ? prof : `${prof} ${at ?? (about ? `약 ${about}` : '')}`.trim(), n, mats]; });
    const buy = buyOne(id);
    return list.map(([how, n, mats]) => {
      const rows = [...mats].sort((a, b) => !!vendor(a[0]) - !!vendor(b[0])).map(([i, q]) => ({ i, q, cost: buyOne(i) == null ? null : buyOne(i) * q }));
      const cost = rows.some((x) => x.cost == null) ? null : rows.reduce((s, x) => s + x.cost, 0) / n;
      return el('div', { className: 'make-box' }, el('div', { className: 'src-h' }, `만드는 재료${n > 1 ? ` (${n}개 나옴)` : ''}`, el('small', { textContent: how })),
        ...rows.map(({ i, q, cost: c }) => el('div', { className: 'src-m' }, el('span', {}, icon(i), `${nameOf(i) || `아이템 ${i}`} `, el('b', { textContent: `${q}개` }), wayTag(i)), el('span', { textContent: c == null ? '매물 없음' : money(c) }))),
        cost == null ? null : el('div', { className: 'src-m sum' }, el('span', { textContent: n > 1 ? '재료값(1개당)' : '재료값' }), el('span', { className: buy != null && cost < buy ? 'up' : '', textContent: `${money(cost)}${buy == null ? '' : cost < buy ? ' · 사는 것보다 쌈' : ' · 사는 편이 쌈'}` })));
    });
  }
  function showTip(at) {
    const id = +(at.dataset.big || at.dataset.item), herb = HERBS[byId[id]], p = price(id);
    const w = vendor(id) ? null : weekOf(id);
    const recipe = state.recipes.find((r) => r.result.id === id), used = recipe ? null : state.recipes.flatMap((r) => r.reagents).find((x) => x.id === id);
    const learn = recipeFrom(window.HERB_MADE[id]) || aidFrom(id), box = makes(id), craft = learn?.aid ? '응급치료' : '연금술';
    const kind = herb ? `약초 · 약초채집 숙련도 ${herb.skill}` : HYJAL.some((x) => x[0] === id) ? '하이잘 산 약초' : MATS[id] ? '약초를 캘 때 나오는 재료' : recipe ? `연금술 숙련도 ${skillOf(recipe)}` : learn ? `${craft} 숙련도 ${learn.skill}` : FISH.has(id) ? '낚시로 얻는 것' : window.MADE[id] ? `${window.MADE[id][0][0]} 제작품` : '제작 재료';
    const large = !!(at.dataset.big && w), pic = (n) => el('img', { src: `https://render.worldofwarcraft.com/us/icons/56/${window.HERB_ICONS[id]}.jpg`, alt: '', width: n, height: n, referrerPolicy: 'no-referrer' });
    const head = [el('strong', { textContent: nameOf(id) }), el('div', { className: 'dim', textContent: kind }), (recipe || learn) && effect(id) ? el('div', { className: 'fx', textContent: effect(id) }) : null];
    const how = [
        // 만들 수 있는 것은 들어가는 재료를, 재료로 쓰는 것은 구하는 곳도 보여준다
        ...box, ...(byId[id] || MATS[id] || window.HERB_MATS[id] || used || FISH.has(id) || (recipe && !effect(id)) ? sources(id) : []),
        learn ? el('div', { className: 'src' }, el('b', { textContent: learn.aid && !learn.sold ? '배우기' : '도안' }), el('span', {}, learn.text, learn.sold ? el('small', { className: learn.ah ? 'up' : '', textContent: learn.ah ? ` · 경매장 ${money(learn.ah)}` : ' · 경매장 매물 없음' }) : null)) : null];
    if (large) {
      const q = state.prices[id], days = daysOf(w), W = Math.min(document.documentElement.clientWidth - 16, 760) - 34;
      const stat = (k, v, cls) => el('div', {}, el('dt', { textContent: k }), el('dd', { className: cls || '', textContent: v }));
      tip.replaceChildren(el('div', { className: 'big-h' }, pic(52), el('div', {}, ...head)),
        el('dl', {}, stat('지금 최저가', q?.quantity && q.minBuyout ? money(q.minBuyout) : '매물 없음', 'gold'), stat('7일 최저', money(q?.low7 ?? w.low)), q?.low30 ? stat(monthName(), money(q.low30)) : null, stat('평소(중간값)', money(w.mid)), stat('7일 최고', money(w.high)),
          stat('지금 매물', `${(q?.quantity ?? 0).toLocaleString()}개`), w.demand ? stat('24시간 판매(추정)', `약 ${w.sold.toLocaleString()}개`) : null, w.demand ? stat('수요', w.demand, DEMAND[w.demand]) : null),
        el('p', { textContent: verdict(id, w) }),
        el('div', { className: 'src-h', textContent: '최근 7일 최저가' }), weekChart(w, days, W), dayGrid(days),
        el('div', { className: 'big-b' }, w.demand ? bandBox(bands(id, w)) : null, el('div', { className: 'big-how' }, ...how)));
    } else tip.replaceChildren(pic(40),
      el('div', {}, ...head,
        p && !vendor(id) ? (state.prices[id]?.minBuyout && mine()[id] == null ? unitPrice(id, 'tip') : el('div', { className: 'gold', textContent: `개당 ${money(p)}` })) : null,
        ...how),
      w ? el('div', { className: 'tip-side' }, w.demand ? bandBox(bands(id, w)) : null, weekBox(id)) : '');
    tip.classList.toggle('wide', !!w && !large); tip.classList.toggle('big', large);
    tip.hidden = false; tip.at = at;
    const a = at.getBoundingClientRect(), b = tip.getBoundingClientRect(), W = document.documentElement.clientWidth;
    tip.style.left = `${Math.max(8, Math.min(a.left, W - b.width - 8))}px`;
    // 아래, 위 순으로 자리를 찾고 둘 다 좁으면 화면 안에 들어오게 올린다
    tip.style.top = `${a.bottom + 8 + b.height <= innerHeight ? a.bottom + 8 : a.top > b.height + 8 ? a.top - b.height - 8 : Math.max(8, innerHeight - b.height - 8)}px`;
  }
  const iconAt = (e) => e.target.closest?.('[data-big]') || e.target.closest?.('.ic');
  let touch = false;
  document.addEventListener('pointerdown', (e) => { touch = e.pointerType !== 'mouse'; }, true);
  document.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') { const i = iconAt(e); if (i) { if (tip.at !== i) showTip(i); } else if (tip.at) hideTip(); } });
  document.addEventListener('click', (e) => {
    const i = touch && iconAt(e);
    if (!i) { hideTip(); return; }
    if (!i.closest('button') && !(i.dataset.big && e.target.closest('summary'))) e.preventDefault(); // 링크나 체크박스 대신 설명만 띄운다. 지역 목록은 선택도 함께 된다.
    if (tip.at === i) hideTip(); else showTip(i);
  }, true);
  document.addEventListener('focusin', (e) => { const i = !touch && (e.target.matches?.('.sell:focus-visible') ? e.target : e.target.matches?.('a.it:focus-visible') && e.target.querySelector('.ic')); if (i) showTip(i); else if (!touch) hideTip(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });
  document.addEventListener('scroll', hideTip, true);

  drawBag();
  for (const b of document.querySelectorAll('[data-sort]')) b.onclick = () => { state.sort = b.dataset.sort; store.set('sort', state.sort); state.manual = null; order(); drawRank(); drawZone(); $('rank').scrollTop = 0; };
  $('copy-way').onclick = () => copyWay();
  $('refresh').onclick = () => load(true);
  $('auto').onclick = () => { state.manual = null; drawZone(); };
  const ALCH = ['alch-budget', 'alch-share', 'alch-setup', 'gain-only', 'liquid', 'herb-only'], alchSaved = store.get('alch', {});
  for (const f of ALCH) {
    if (f in alchSaved) $(f)[prop(f)] = alchSaved[f];
    $(f).onchange = () => { store.set('alch', Object.fromEntries(ALCH.map((k) => [k, $(k)[prop(k)]]))); state.limit = FIRST; drawAlchemy(); };
  }
  $('alch-skill2').onchange = () => { $('alch-skill').value = num('alch-skill2', 1, 400, 300); state.limit = FIRST; $('alch-skill').dispatchEvent(new Event('change')); };
  for (const b of document.querySelectorAll('[data-alch-sort]')) b.onclick = () => { state.alchSort = b.dataset.alchSort; store.set('alch-sort', state.alchSort); state.limit = FIRST; drawAlchemy(); };
  $('more').onclick = () => { state.limit += 40; drawAlchemy(); };
  pickFaction(state.faction === 'horde' ? 'horde' : 'alliance');
})();
