// 실행: node planner.test.js
const assert = require('node:assert');
const { plan, planRate, planSetup } = require('./planner.js');

// 모든 정수 조합을 직접 세어 구한 정답. score는 (이익, 제조 시간)을 점수로 바꾼다.
function brute(items, stock, score = (v) => v) {
  let best = -Infinity;
  (function go(i, left, v, h) {
    best = Math.max(best, score(v, h));
    if (i === items.length) return;
    const it = items[i];
    let k = it.cap;
    for (const id in it.use) k = Math.min(k, Math.floor(left[id] / it.use[id]));
    for (let q = 0; q <= k; q++) {
      const l = { ...left };
      for (const id in it.use) l[id] -= q * it.use[id];
      go(i + 1, l, v + q * it.gain, h + q * (it.time || 0));
    }
  })(0, stock, 0, 0);
  return best;
}

let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
for (let t = 0; t < 400; t++) {
  const stock = { a: rnd(25), b: rnd(25), c: rnd(25) };
  const items = Array.from({ length: 1 + rnd(5) }, () => {
    const use = {};
    for (const id of ['a', 'b', 'c']) if (rnd(2)) use[id] = 1 + rnd(4);
    if (!Object.keys(use).length) use.a = 1;
    return { gain: rnd(9000) - 1000, use, cap: rnd(9), time: [3, 5, 25][rnd(3)] / 3600 };
  });
  const r = plan(items, stock);
  r.counts.forEach((n, i) => assert(Number.isInteger(n) && n >= 0 && n <= items[i].cap, '횟수 범위'));
  for (const id in stock) assert(r.counts.reduce((s, n, i) => s + n * (items[i].use[id] || 0), 0) <= stock[id], '약초 초과 사용');
  assert(Math.abs(r.gain - r.counts.reduce((s, n, i) => s + n * items[i].gain, 0)) < 1e-6);
  assert(r.exact);
  assert(Math.abs(r.gain - brute(items, stock)) <= 0.5, `최적이 아님: ${JSON.stringify({ stock, items, r })}`);

  const base = rnd(900000), hours = 0.1 + rnd(20) / 10, q = planRate(items, stock, base, hours);
  const top = brute(items, stock, (v, h) => (base + v) / (hours + h));
  assert(Math.abs(q.rate - top) <= 0.5 / hours, `시간당 최적이 아님: ${q.rate} / ${top}`);
  assert.strictEqual(planRate(items, stock, base, 0).gain, r.gain);
}
// 제작품마다 드는 시간이 있을 때: 근사 해이므로 정답과 얼마나 가까운지 잰다
let same = 0, worst = 1;
for (let t = 0; t < 400; t++) {
  const stock = { a: rnd(25), b: rnd(25), c: rnd(25) }, setup = (1 + rnd(8)) / 60, hours = 1, base = 50000 + rnd(400000);
  const items = Array.from({ length: 1 + rnd(5) }, (_, i) => {
    const use = {};
    for (const id of ['a', 'b', 'c']) if (rnd(2)) use[id] = 1 + rnd(4);
    if (!Object.keys(use).length) use.a = 1;
    return { group: i, gain: rnd(9000) - 1000, use, cap: rnd(9), time: [3, 5, 25][rnd(3)] / 3600 };
  });
  let top = 0;
  for (let m = 0; m < 2 ** items.length; m++) { // 만들 제작품의 모든 부분집합
    const on = items.filter((_, i) => m >> i & 1);
    top = Math.max(top, brute(on, stock, (v, h) => (base + v) / (hours + h + setup * on.length)));
  }
  const r = planSetup(items, stock, base, hours, setup), used = new Set(items.filter((_, i) => r.counts[i]).map((x) => x.group)).size;
  assert(Math.abs(r.rate - (base + r.gain) / (hours + r.craft + setup * used)) < 1e-6, '시간당 수익 합');
  assert(r.rate <= top + 0.5 && r.rate >= base / hours - 1e-6);
  if (r.rate >= top - 1) same++;
  worst = Math.min(worst, r.rate / top);
}
assert(same >= 380 && worst > 0.97, `근사 해가 나쁨: ${same}, ${worst}`);
console.log(`사고 올리는 시간 포함 400개 중 ${same}개 정답, 가장 나쁜 것도 정답의 ${(worst * 100).toFixed(1)}%`);
assert.deepStrictEqual(plan([], {}).counts, []);
console.log('무작위 문제 400개 총이익, 시간당 수익 모두 정답과 일치');
