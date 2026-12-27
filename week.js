/* 한국 경매장의 최근 7일 기록과 30일 최저가. loodatools가 1시간마다 공개 저장소에 올린 시세를 방문자의 브라우저가 직접 읽는다.
   모두 받으면 34MB라서 최근 하루는 1시간 간격, 그 전은 4시간 간격으로만 받고, 받은 것은 브라우저에 남겨 다시 받지 않는다.
   7일보다 오래된 것은 30일 최저가에만 쓰며, 7일 기록을 보여준 뒤에 이어서 받는다. 저장소의 기록이 30일이 안 되면 있는 데까지 본다. */
(() => {
  const REPO = 'looda0608-art/looda0608-art.github.io', FILE = 'wow-ah/data/forever-kr.json';
  const HOUR = 36e5, WEEK = 7 * 24 * HOUR, MONTH = 30 * 24 * HOUR, STEP = 4 * HOUR, SIDES = ['alliance', 'horde'];
  const SEEN = 'herbcalc.week-at', EMPTY = 'herbcalc.month-empty', last = () => { try { return +localStorage.getItem(SEEN) || 0; } catch { return 0; } };
  const block = (t) => Math.floor(t / STEP);

  // 브라우저 저장소. 쓸 수 없는 환경이면 그냥 이번 방문 동안만 기억한다.
  const db = new Promise((done) => {
    try {
      const r = indexedDB.open('herbcalc-week', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('snap', { keyPath: 'sha' });
      r.onsuccess = () => done(r.result); r.onerror = r.onblocked = () => done(null);
    } catch { done(null); }
  });
  const use = async (mode, run) => {
    const d = await db;
    if (!d) return null;
    return new Promise((done) => {
      try {
        const t = d.transaction('snap', mode), q = run(t.objectStore('snap'));
        t.oncomplete = () => done(q?.result ?? null); t.onerror = t.onabort = () => done(null);
      } catch { done(null); }
    });
  };

  async function json(url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(30e3) });
    if (!r.ok) throw Object.assign(new Error(`${r.status}`), { limited: r.status === 403 || r.status === 429 });
    return r.json();
  }

  // ids: 사이트에서 쓰는 아이템만 남긴다. onChange: 상태나 값이 바뀔 때마다 부른다.
  window.WeekHistory = (ids, onChange) => {
    const keep = new Set([...ids].map(String)), state = { phase: 'idle', done: 0, total: 0, version: 0, month: false, since: null }; // month: 30일 최저가를 쓸 수 있는지, since: 기록이 30일이 안 되면 첫 기록의 시각.
    // version은 값이 바뀔 때마다 오른다. 0이면 아직 쓸 값이 없다
    let snaps = null, listed = 0, busy = null, stats = {}, lows = {};

    // 저장소의 갱신 기록에서 최근 7일의 [주소, 시각]
    async function commits(from, until) {
      const since = new Date(from).toISOString() + (until ? `&until=${new Date(until).toISOString()}` : ''), out = [];
      for (let page = 1; page <= 10; page++) {
        const list = await json(`https://api.github.com/repos/${REPO}/commits?path=${FILE}&since=${since}&per_page=100&page=${page}`);
        out.push(...list.map((c) => ({ sha: c.sha, at: Date.parse(c.commit.committer.date) })));
        if (list.length < 100) break;
      }
      return out.sort((a, b) => b.at - a.at);
    }
    async function snapshot({ sha, at }) {
      let d;
      try { d = await json(`https://cdn.jsdelivr.net/gh/${REPO}@${sha}/${FILE}`); } catch { d = await json(`https://raw.githubusercontent.com/${REPO}/${sha}/${FILE}`); }
      const s = { sha, at, t: Date.parse(d.meta.updated) || at };
      // [최저가, 중간값, 수량, 총액]
      for (const side of SIDES) s[side] = Object.fromEntries(Object.entries(d.factions[side]).filter(([id]) => keep.has(id)).map(([id, x]) => [id, [x[0], x[1], x[2], x[4]]]));
      return s;
    }

    async function run() {
      snaps ??= new Map(((await use('readonly', (s) => s.getAll())) || []).map((s) => [s.sha, s]));
      const old = Date.now() - MONTH - HOUR, gone = [...snaps.values()].filter((s) => s.at < old);
      for (const s of gone) snaps.delete(s.sha);
      if (gone.length) use('readwrite', (s) => { for (const x of gone) s.delete(x.sha); });

      if (!state.month && enough() && !missing().length) monthly();
      // 지난 방문에서 받아 둔 기록이 충분하면 그것부터 보여주고, 모자란 것을 마저 받는다
      if (!state.version && enough() && Date.now() - Math.max(...[...snaps.values()].map((s) => s.at)) < 24 * HOUR) { stats = {}; lows = {}; state.version++; onChange(); }

      // GitHub는 한 사람에게 1시간에 60번만 답한다. 새로고침할 때마다 묻지 않도록 50분 안에 다 받았으면 건너뛰고, 이어 받을 때는 모자란 때부터만 묻는다.
      if (enough() && Date.now() - last() < 50 * 60e3) { listed = last(); state.phase = 'ready'; onChange(); return month(); }
      const list = await commits(enough() ? Math.max(...[...snaps.values()].map((s) => s.at)) - 26 * HOUR : Date.now() - WEEK), day = (list[0]?.at || 0) - 25 * HOUR;
      const have = held();
      const first = new Map(); // 묶음마다 가장 이른 기록
      for (const c of list) if (c.at < day) first.set(block(c.at), c);
      const need = list.filter((c) => !snaps.has(c.sha) && (c.at >= day || (!have.has(block(c.at)) && first.get(block(c.at)) === c)));
      Object.assign(state, { phase: 'loading', done: 0, total: need.length }); onChange();

      const failed = await take(need, 6, () => { state.done++; onChange(); });
      if (failed > need.length * 0.15 || !enough()) throw new Error('기록을 다 받지 못했습니다');
      if (state.month) monthly();
      stats = {}; lows = {}; state.version++; listed = Date.now(); state.phase = 'ready';
      try { localStorage.setItem(SEEN, listed); } catch { /* 저장 불가 환경 */ }
      onChange();
      return month();
    }
    const held = () => new Set([...snaps.values()].map((s) => block(s.at)));
    // 기록을 받아 담고, 받지 못한 개수를 돌려준다
    async function take(need, lanes, step) {
      let next = 0, failed = 0;
      await Promise.all(Array.from({ length: lanes }, async () => {
        while (next < need.length) {
          try { const s = await snapshot(need[next++]); snaps.set(s.sha, s); await use('readwrite', (o) => o.put(s)); } catch { failed++; }
          step?.();
        }
      }));
      return failed;
    }

    // 7일보다 오래된 묶음 가운데 아직 없는 것. 저장소에도 기록이 없다고 확인한 묶음은 뺀다.
    const known = () => { try { return JSON.parse(localStorage.getItem(EMPTY)) || []; } catch { return []; } };
    function missing() {
      const have = held(), none = new Set(known()), out = [];
      for (let b = block(Date.now() - MONTH) + 1; b < block(Date.now() - WEEK); b++) if (!have.has(b) && !none.has(b)) out.push(b);
      return out;
    }
    function monthly() {
      const first = Math.min(...[...snaps.values()].map((s) => s.at));
      state.month = true; state.since = first - (Date.now() - MONTH) > 24 * HOUR ? first : null;
    }
    // 실패해도 7일 기록은 그대로 쓴다
    async function month() {
      const lack = new Set(missing());
      if (!lack.size && state.month) return;
      try {
        if (lack.size) {
          const first = new Map();
          for (const c of await commits(Date.now() - MONTH, Date.now() - WEEK + STEP)) first.set(block(c.at), c); // 늦은 것부터 오므로 묶음마다 가장 이른 것이 남는다
          const need = [...first].filter(([b]) => lack.has(b)).map(([, c]) => c);
          if (await take(need, 4) > need.length * 0.15) return;
          const from = block(Date.now() - MONTH);
          try { localStorage.setItem(EMPTY, JSON.stringify([...known().filter((b) => b > from), ...[...lack].filter((b) => !first.has(b))])); } catch { /* 저장 불가 환경 */ }
        }
        monthly(); lows = {}; state.version++;
      } catch { /* 다음에 다시 */ }
    }
    // 군데군데 빠진 것은 괜찮지만, 6일이 안 되거나 묶음이 많이 비면 7일 최저가라고 부를 수 없다
    function enough() {
      const at = [...snaps.values()].map((s) => s.at).filter((t) => t >= Date.now() - WEEK - HOUR);
      return at.length > 0 && Math.max(...at) - Math.min(...at) >= 6 * 24 * HOUR && new Set(at.map(block)).size >= 34;
    }
    // 50분 안에 다 받았으면 다시 받지 않는다
    function load() {
      if (busy || (state.phase === 'ready' && Date.now() - listed < 50 * 60e3)) return busy;
      return busy = run().catch((e) => { state.phase = 'error'; state.limited = !!e.limited; }).finally(() => { busy = null; onChange(); });
    }

    function build(side) {
      const list = [...snaps.values()].sort((a, b) => a.t - b.t), end = list.at(-1).t, out = {};
      const week = list.filter((s) => s.t >= end - WEEK), day = list.filter((s) => s.t >= end - 24.6 * HOUR);
      const all = new Set(week.flatMap((s) => Object.keys(s[side])));
      for (const id of all) {
        const by = new Map(); let low = Infinity, lowAt = 0, high = 0;
        for (const s of week) {
          const v = s[side][id]?.[0];
          if (!v) continue;
          if (v <= low) { low = v; lowAt = s.t; }
          high = Math.max(high, v);
          const b = block(s.t); by.set(b, Math.min(by.get(b) ?? Infinity, v));
        }
        if (low === Infinity) continue;
        // 최근 하루만 촘촘하므로 중간값은 4시간마다 하나씩만 세어 구한다
        const sorted = [...by.values()].sort((a, b) => a - b), n = sorted.length;
        const x = { low, lowAt, high, mid: Math.round((sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2), series: week.map((s) => [s.t, s[side][id]?.[0] || null]) };
        /* 판매 추정: 1시간마다 줄어든 매물 수를 더하고, 빠진 총액을 개수로 나눠 얼마에 팔렸는지 어림한다. 사람들은 싼 것부터
           사므로, 그 평균값이 앞뒤 최저가보다 25% 넘게 비싸면 팔린 것이 아니라 기간이 끝났거나 거둔 것으로 보고 뺀다. */
        const sales = [], lows = []; let sold = 0, sum = 0;
        day.forEach((s, i) => {
          const b = s[side][id] || [0, 0, 0, 0], a = i ? day[i - 1][side][id] : null;
          sum += b[2]; if (b[2]) lows.push(b[0]);
          if (!a || a[2] <= b[2]) return;
          const gone = a[2] - b[2], each = (a[3] - b[3]) / gone;
          if (each > Math.max(a[0], b[0]) * 1.25) return;
          sold += gone; sales.push([Math.max(a[0], Math.round(each)), gone]); // 새로 올라온 매물이 섞이면 평균이 최저가보다 낮게 나오기도 한다
        });
        const mean = sum / day.length, turn = sold / mean;
        // 등록 기간이 끝나는 것만으로도 하루에 매물의 한 배 가까이 빠질 수 있어, 한 배가 안 되면 수요가 적다고 본다
        if (day.length >= 18 && mean >= 10) Object.assign(x, { sold, sales, lows, was: day[0][side][id]?.[2] ?? 0, demand: turn >= 3 ? '많음' : turn >= 1 ? '보통' : '적음' });
        out[id] = x;
      }
      return out;
    }
    const stat = (side, id) => (state.version ? (stats[side] ??= build(side))[id] : undefined);
    // 30일 최저가 { low, at }
    function buildLow(side) {
      const list = [...snaps.values()].sort((a, b) => a.t - b.t), from = list.at(-1).t - MONTH, out = {};
      for (const s of list) if (s.t >= from) for (const id in s[side]) { const v = s[side][id][0]; if (v > 0 && !(out[id]?.low < v)) out[id] = { low: v, at: s.t }; }
      return out;
    }
    const low = (side, id) => (state.month && state.version ? (lows[side] ??= buildLow(side))[id] : undefined);
    return { state, load, stat, low };
  };
})();
