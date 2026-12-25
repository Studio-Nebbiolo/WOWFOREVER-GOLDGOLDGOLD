// 실행: node route.test.js
const assert = require('node:assert');
const { route } = require('./route.js');

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const total = (p) => p.reduce((s, a, i) => s + dist(a, p[(i + 1) % p.length]), 0);
// 부분집합 동적 계획법으로 구한 정답 길이
function exact(p) {
  const n = p.length - 1, last = p[n], best = Array.from({ length: 1 << n }, () => new Float64Array(n).fill(Infinity));
  for (let i = 0; i < n; i++) best[1 << i][i] = dist(last, p[i]);
  for (let s = 1; s < 1 << n; s++) for (let i = 0; i < n; i++) if (best[s][i] < Infinity) {
    for (let j = 0; j < n; j++) if (!(s >> j & 1)) best[s | 1 << j][j] = Math.min(best[s | 1 << j][j], best[s][i] + dist(p[i], p[j]));
  }
  return Math.min(...best[(1 << n) - 1].map((v, i) => v + dist(p[i], last)));
}

let seed = 11;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
let hit = 0, checked = 0; const runs = 150;
for (let t = 0; t < runs; t++) {
  const p = Array.from({ length: 1 + Math.floor(rnd() * 11) }, () => [Math.floor(rnd() * 20), Math.floor(rnd() * 20)]); // 겹치는 지점도 나온다
  const before = p.slice(), r = route(p, dist, 300);
  assert.deepStrictEqual(p, before, '입력을 바꾸면 안 된다');
  assert(r.length === p.length && new Set(r).size === p.length && r.every((x) => p.includes(x)), '모든 지점을 한 번씩');
  assert.deepStrictEqual(route(p, dist, 300), r, '같은 입력에는 같은 동선');
  if (p.length < 3) continue;
  const best = exact(p); checked++;
  assert(total(r) >= best - 1e-9);
  if (total(r) < best + 1e-6) hit++;
  assert(total(r) <= best * 1.05 + 1e-6, `정답보다 5% 넘게 김: ${total(r)} / ${best}`);
}
assert.deepStrictEqual(route([], dist, 10), []);
for (let t = 0; t < 20; t++) { // 큰 문제: 넣은 순서보다 길어지면 안 된다
  const p = Array.from({ length: 60 + t * 10 }, () => [rnd() * 100, rnd() * 100]);
  const r = route(p, dist, 50);
  assert(new Set(r).size === p.length && total(r) <= total(p) + 1e-9);
}
console.log(`작은 문제 ${runs}개 통과 (정답 길이와 같음 ${hit}/${checked}), 큰 문제 20개 통과`);
