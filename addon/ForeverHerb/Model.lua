-- 지역 자료, 시간당 예상 채집량, 다음 자리 예측. 화면과 상관없는 계산만 둔다.
local _, ns = ...
local Model = {}
ns.Model = Model

local BASE_SPEED = 7      -- 도보 속도(미터/초)
local DETOUR = 1.2        -- 직선 거리에 곱하는 우회 비율
local KEEP = 0.7          -- 경쟁자에게 뺏기지 않는 비율
local AH_KEEP = 0.95      -- 경매장 수수료를 뺀 몫
Model.AH_KEEP = AH_KEEP
Model.BASE_SPEED = BASE_SPEED

local sqrt, exp, floor, huge = math.sqrt, math.exp, math.floor, math.huge

local function dist(a, b)
	local n, w = a.n - b.n, a.w - b.w
	return sqrt(n * n + w * w)
end
Model.Dist = dist

---------------------------------------------------------------------------
-- 좌표: n은 북쪽, w는 서쪽(UnitPosition과 같은 축, 미터 단위)
---------------------------------------------------------------------------

local frames = {}
local function frame(map)
	if frames[map] == nil then
		local c, a = C_Map.GetWorldPosFromMapPos(map, CreateVector2D(0, 0))
		local _, b = C_Map.GetWorldPosFromMapPos(map, CreateVector2D(1, 1))
		if not (a and b) then return nil end
		frames[map] = { c = c, n = a.x, w = a.y, dn = b.x - a.x, dw = b.y - a.y }
	end
	return frames[map]
end

function Model.ToWorld(map, x, y)
	local f = frame(map)
	if f then return { n = f.n + y * f.dn, w = f.w + x * f.dw, c = f.c } end
end

function Model.ToMap(map, n, w)
	local f = frame(map)
	if f then return (w - f.w) / f.dw, (n - f.n) / f.dn, f.c end
end

local zones = {}
-- 지역의 모든 자리. pins는 모두 도는 짧은 동선 순서다.
-- key는 지도 번호다. 구역으로 나뉜 지역은 구역마다 열쇠가 따로 있고 지도 번호는 raw.map에 있다.
function Model.Zone(key)
	local raw = ns.ZONES[key]
	if not raw or raw.parts then return nil end
	if zones[key] then return zones[key] end
	local map = raw.map or key
	if not frame(map) then return nil end
	local z = { key = key, map = map, part = raw.part, name = raw.name, up = raw.up, pins = {}, count = {}, cont = frame(map).c }
	for i, x, y in raw.pins:gmatch("(%d+) (%d+) (%d+)") do
		i, x, y = tonumber(i), x / 10000, y / 10000
		local p = Model.ToWorld(map, x, y)
		p.i, p.x, p.y = i, x, y
		z.pins[#z.pins + 1] = p
		z.count[i] = (z.count[i] or 0) + 1
	end
	zones[key] = z
	return z
end

-- 지도 한 장에 든 구역들. 나뉘지 않은 지역은 하나다.
function Model.Parts(map)
	local raw, list = ns.ZONES[map], {}
	for _, key in ipairs(raw and raw.parts or { map }) do list[#list + 1] = Model.Zone(key) end
	return list
end

-- 구역으로 나뉜 지도면 me에서 가장 가까운 구역의 열쇠
function Model.Part(map, me)
	local raw = ns.ZONES[map]
	if not raw.parts then return map end
	local best, least
	for _, key in ipairs(raw.parts) do
		local at = Model.ToWorld(map, ns.ZONES[key].x, ns.ZONES[key].y)
		local d = me and at and me.c == at.c and dist(me, at) or 0
		if not best or d < least then best, least = key, d end
	end
	return best
end

-- 동굴 같은 작은 지도에 있으면 자료가 있는 상위 지역을 찾는다.
function Model.ZoneMap(map)
	for _ = 1, 6 do
		if not map or map == 0 then return nil end
		if ns.ZONES[map] then return map end
		local info = C_Map.GetMapInfo(map)
		map = info and info.parentMapID
	end
end

---------------------------------------------------------------------------
-- 수익
---------------------------------------------------------------------------

function Model.Price(id)
	local side = ns.PRICES[ns.faction or "Alliance"] or ns.PRICES.Alliance
	return side[id]
end

-- 채집 1회에 덤 { 아이템, 기대 수량 }이 나오는 개수. 희귀 재료는 낭만 점수(유산 특전 '풍족한 수확') 1점마다 20%씩 더 나온다.
local RARE = { [249399] = true, [249424] = true, [249274] = true } -- 주름진 이끼, 장미갓, 가시덩굴
function Model.Bonus(e) return RARE[e[1]] and e[2] * (1 + 0.2 * (ns.char.harvest or 0)) or e[2] end

-- 채집 1회의 경매장 수령액(동)
function Model.NodeValue(i)
	local h = ns.ITEMS[i]
	local v = (Model.Price(h.id) or 0) * h.per
	for _, e in ipairs(h.extra) do v = v + (Model.Price(e[1]) or 0) * Model.Bonus(e) end
	return v * AH_KEEP
end

local function pick(zone, set)
	local path = {}
	for _, p in ipairs(zone.pins) do if set[p.i] then path[#path + 1] = p end end
	return path
end

local function length(path)
	local s = 0
	for k = 1, #path do s = s + dist(path[k], path[k % #path + 1]) end
	return s
end

-- 한두 곳에서 세 곳까지의 토막을 떼어 더 가까운 구간에 끼운다(Or-opt). 줄었으면 true.
local function relocate(path, breathe)
	local n, better = #path, false
	if n < 8 then return false end
	for size = 1, 3 do
		local a = 1
		while a <= n - size - 1 do
			if breathe then breathe() end
			-- 토막은 a+1 .. a+size
			local A, B, C, D = path[a], path[a + 1], path[a + size], path[(a + size) % n + 1]
			local gain = dist(A, B) + dist(C, D) - dist(A, D)
			if gain > 0.01 then
				local at, flip, most = nil, false, 0.01
				for k = 1, n do
					if k < a or k > a + size then
						local P, Q = path[k], path[k % n + 1]
						local pb = dist(P, B)
						if pb < gain or dist(P, C) < gain then
							local pq = dist(P, Q)
							local x, y = gain - (pb + dist(C, Q) - pq), gain - (dist(P, C) + dist(B, Q) - pq)
							if x > most then at, flip, most = k, false, x end
							if y > most then at, flip, most = k, true, y end
						end
					end
				end
				if at then
					local seg = {}
					for k = 1, size do seg[k] = table.remove(path, a + 1) end
					if at > a then at = at - size end
					for k = 1, size do table.insert(path, at + k, flip and seg[size + 1 - k] or seg[k]) end
					better = true
				end
			end
			a = a + 1
		end
	end
	return better
end

-- 교차하는 구간을 풀고(2-opt) 토막을 옮겨 동선을 줄인다.
local function untangle(path, breathe)
	local n = #path
	if n < 4 then return path end
	for _ = 1, 8 do
		local better = relocate(path, breathe)
		for a = 1, n - 2 do
			if breathe then breathe() end
			local A, B = path[a], path[a + 1]
			local ab = dist(A, B)
			for c = a + 2, a == 1 and n - 1 or n do
				local C = path[c]
				local ac = dist(A, C)
				if ac < ab then
					local D = path[c % n + 1]
					if ac + dist(B, D) < ab + dist(C, D) - 0.01 then
						local lo, hi = a + 1, c
						while lo < hi do path[lo], path[hi] = path[hi], path[lo]; lo, hi = lo + 1, hi - 1 end
						B = path[a + 1]; ab = dist(A, B); better = true
					end
				end
			end
		end
		if not better then break end
	end
	return path
end

--[[ 자리마다 "채집 -> 재생성 대기 -> 무작위 자리에 등장 -> 다음 방문까지 평균 반 바퀴"가 되풀이된다고 보고
     한 바퀴 시간 T를 수렴시킨다. 사이트의 계산과 같다. opt = { mount = 배속, gather = 채집당 초 } ]]
local function simulate(zone, set, opt, metres)
	local travel = metres * DETOUR / (BASE_SPEED * opt.mount)
	local T = travel
	for _ = 1, 500 do
		local picks = 0
		for i, up in pairs(zone.up) do if set[i] then picks = picks + up * T / (ns.ITEMS[i].respawn + T / 2) end end
		local nxt = travel + picks * KEEP * opt.gather
		local done = math.abs(nxt - T) < 0.01
		T = nxt
		if done then break end
	end
	local gold, nodes, per = 0, 0, {}
	for i, up in pairs(zone.up) do
		if set[i] then
			per[i] = up * 3600 / (ns.ITEMS[i].respawn + T / 2) * KEEP
			gold, nodes = gold + per[i] * Model.NodeValue(i), nodes + per[i]
		end
	end
	return { gold = gold, nodes = nodes, per = per, lap = T, metres = metres }
end

-- breathe를 주면 계산 도중 자주 불러, 부르는 쪽이 여러 프레임에 나눌 수 있게 한다.
function Model.Estimate(zone, set, opt, breathe)
	if not next(set) then return { gold = 0, nodes = 0, per = {}, lap = 0, metres = 0, path = {} } end
	local path = untangle(pick(zone, set), breathe)
	local r = simulate(zone, set, opt, length(path))
	r.path = path
	return r
end

-- 숙련도로 캘 수 있는 것. skill = { herb = 숫자 또는 nil, ore = 숫자 또는 nil }
function Model.Can(i, skill)
	local h = ns.ITEMS[i]
	return (skill[h.kind] or 0) >= h.skill
end

--[[ 시간당 수익이 가장 큰 종류 조합. 전부 캐는 것과 가장 값나가는 하나, 두 곳에서 시작해 하나씩 빼거나 더해 본다.
     물속 약초는 추천하지 않는다. brew면 약초로 판 돈 대신 물약까지 만들어 판 돈으로 견준다. 오래 걸리므로 breathe로 여러 프레임에 나눈다. ]]
function Model.Recommend(zone, skill, opt, brew, breathe)
	local can, rich = {}, nil
	for i in pairs(zone.up) do
		if Model.Can(i, skill) and not ns.ITEMS[i].water then
			can[#can + 1] = i
			if not rich or Model.NodeValue(i) > Model.NodeValue(rich) then rich = i end
		end
	end
	if not rich then return {} end
	table.sort(can)
	local known = {}
	local function gold(set)
		if not next(set) then return 0 end
		if not brew then return simulate(zone, set, opt, length(pick(zone, set))).gold end
		local key = {}
		for _, i in ipairs(can) do if set[i] then key[#key + 1] = i end end
		key = table.concat(key, " ")
		if not known[key] then
			if breathe then breathe() end
			known[key] = Model.Brew(Model.Haul(simulate(zone, set, opt, length(pick(zone, set))).per, 1), 3600).rate
		end
		return known[key]
	end
	local all, top, most = {}, nil, -1
	for _, i in ipairs(can) do all[i] = true end
	local starts = { all, { [rich] = true } }
	if brew then
		-- 물약으로 값나가는 하나씩 셋과, 약초로 팔 때의 추천에서도 시작한다
		local one, by = {}, {}
		for k, i in ipairs(can) do one[i], by[k] = gold({ [i] = true }), i end
		table.sort(by, function(a, b) if one[a] ~= one[b] then return one[a] > one[b] end return a < b end)
		starts = { all, Model.Recommend(zone, skill, opt) }
		for k = 1, math.min(3, #by) do starts[#starts + 1] = { [by[k]] = true } end
	end
	for _, set in ipairs(starts) do
		local cur = gold(set)
		for _ = 1, 20 do
			local best, up = nil, cur + 1e-6
			for _, i in ipairs(can) do
				local had = set[i]
				set[i] = not had or nil
				local g = gold(set)
				if g > up then best, up = i, g end
				set[i] = had
			end
			if not best then break end
			set[best], cur = not set[best] or nil, up
		end
		if cur > most then top, most = set, cur end
	end
	return top
end

---------------------------------------------------------------------------
-- 다음 자리 예측
---------------------------------------------------------------------------

--[[ 이 자리에 지금 나와 있을 확률. 한 종류는 자리 #pins곳 가운데 up곳에만 나와 있고, 캐면 재생성 시간 뒤 아무 빈 자리에 나온다.
     그래서 비운 자리(p.seen)의 확률은 0에서 시작해, 안 들른 시간이 길수록 계속 오른다. 평소 확률에 이르는 시간은 R이다.
     눈으로 확인한 자리(p.sure = 확인한 때)는 확실하다고 본다. 자료에 없던 곳에서 확인한 자리(p.temp)는 비우면 끝이다. zone.lap은 한 바퀴 시간, zone.began은 채집을 시작한 때다. ]]
function Model.Chance(zone, p, now)
	if p.sure then return 1 end
	if p.temp then return 0 end
	local R = ns.ITEMS[p.i].respawn + (zone.lap or 600) / 2
	local dt = p.seen and now - p.seen or R + now - (zone.began or now)
	return 1 - exp(-zone.up[p.i] / zone.count[p.i] * KEEP * dt / R)
end

local WIDTH, DEPTH, BRANCH = 10, 6, 7

--[[ 지금 자리에서 앞으로 여섯 곳까지 이어 보고, 걸리는 시간 대비 기대 수익이 가장 큰 순서의 첫 자리들을 고른다.
     costs[p] = 길찾기로 잰 거리(false면 갈 수 없음)가 있으면 첫 구간에 직선 거리 대신 쓴다.
     반환: 좋은 순서의 { p, … } ]]
function Model.Next(zone, set, from, now, opt, costs, skip)
	local speed = BASE_SPEED * opt.mount
	local pool = {}
	for _, p in ipairs(zone.pins) do
		if set[p.i] and p ~= skip and not (costs and costs[p] == false) then
			local chance = Model.Chance(zone, p, now)
			if chance > 0.001 then
				pool[#pool + 1] = { p = p, v = chance * Model.NodeValue(p.i), g = chance * opt.gather + 1, n = p.n, w = p.w }
			end
		end
	end
	local beam = { { at = from, v = 0, t = 0, used = {} } }
	local best = {}
	for depth = 1, DEPTH do
		local all = {}
		for _, s in ipairs(beam) do
			local top = {}
			for _, c in ipairs(pool) do
				if not s.used[c] then
					local d = depth == 1 and costs and costs[c.p] or dist(s.at, c) * DETOUR
					local t = d / speed + c.g
					local rate = c.v / t
					if #top < BRANCH or rate > top[#top].rate then
						local k = #top < BRANCH and #top + 1 or BRANCH
						while k > 1 and top[k - 1].rate < rate do top[k] = top[k - 1]; k = k - 1 end
						top[k] = { c = c, t = t, rate = rate }
					end
				end
			end
			for _, e in ipairs(top) do
				local used = { [e.c] = true }
				for k in pairs(s.used) do used[k] = true end
				local v, t = s.v + e.c.v, s.t + e.t
				all[#all + 1] = { at = e.c, v = v, t = t, rate = v / t, used = used, first = s.first or e.c.p }
			end
		end
		if #all == 0 then break end
		table.sort(all, function(a, b) return a.rate > b.rate end)
		beam = {}
		for k = 1, math.min(WIDTH, #all) do beam[k] = all[k] end
		best = depth == 1 and all or beam
	end
	local list, had = {}, {}
	for _, s in ipairs(best) do if not had[s.first] then had[s.first] = true; list[#list + 1] = s.first end end
	return list
end

-- 확인된 자리를 가까운 순서로. 예상 자리보다 늘 먼저 안내한다.
function Model.Sure(zone, set, from, skip)
	local list = {}
	for _, p in ipairs(zone.pins) do if p.sure and set[p.i] and p ~= skip then list[#list + 1] = p end end
	table.sort(list, function(a, b) return dist(from, a) < dist(from, b) end)
	for k = #list, 13, -1 do list[k] = nil end
	return list
end

-- 자료에 없는 곳에서 확인한 자리를 더한다.
function Model.Add(zone, i, at)
	local x, y = Model.ToMap(zone.map, at.n, at.w)
	local p = { i = i, n = at.n, w = at.w, c = at.c, x = x, y = y, temp = true }
	zone.pins[#zone.pins + 1] = p
	return p
end

-- 새로 시작할 때 지난 기록을 지운다.
function Model.Clear(zone)
	for k = #zone.pins, 1, -1 do
		local p = zone.pins[k]
		p.seen, p.sure = nil, nil
		if p.temp then table.remove(zone.pins, k) end
	end
end

-- 길찾기로 거리를 재 볼 후보: 예측이 고른 자리와, 확률 대비 가까운 자리들
function Model.Candidates(zone, set, from, now, opt, skip)
	local list, had = Model.Next(zone, set, from, now, opt, nil, skip), {}
	for _, p in ipairs(list) do had[p] = true end
	local near = {}
	for _, p in ipairs(zone.pins) do
		if set[p.i] and p ~= skip and not had[p] then
			near[#near + 1] = { p = p, s = Model.Chance(zone, p, now) * Model.NodeValue(p.i) / (dist(from, p) + 60) }
		end
	end
	table.sort(near, function(a, b) return a.s > b.s end)
	for k = 1, math.min(12 - math.min(#list, 8), #near) do list[#list + 1] = near[k].p end
	return list
end

-- 종류마다 점 색을 정한다. 지역 안에서 값나가는 순서로 잘 구분되는 색부터 준다. 금색은 안내하는 길과 확인된 자리에 쓰므로 뺐다.
local COLORS = {
	{ 0.25, 0.8, 1 }, { 1, 0.4, 0.85 }, { 0.6, 1, 0.35 }, { 1, 0.5, 0.2 }, { 0.68, 0.52, 1 }, { 1, 1, 1 },
	{ 1, 0.3, 0.3 }, { 0.2, 0.9, 0.7 }, { 0.35, 0.5, 1 }, { 1, 0.75, 0.8 }, { 0.8, 0.62, 0.42 }, { 0.65, 0.65, 0.65 },
}
function Model.Color(zone, i)
	if not zone.color then
		local list = {}
		-- 한 지도에 함께 그려지는 구역끼리는 같은 색을 쓴다
		local kinds = {}
		for _, z in ipairs(zone.part and Model.Parts(zone.map) or { zone }) do for k in pairs(z.up) do kinds[k] = true end end
		for k in pairs(kinds) do list[#list + 1] = k end
		table.sort(list, function(a, b)
			local x, y = Model.NodeValue(a), Model.NodeValue(b)
			if x ~= y then return x > y end
			return a < b
		end)
		zone.color = {}
		for n, k in ipairs(list) do zone.color[k] = COLORS[(n - 1) % #COLORS + 1] end
	end
	return zone.color[i]
end

-- 가장 가까운 자리. i를 주면 그 종류만 본다.
function Model.Nearest(zone, at, reach, i)
	local best, d = nil, reach
	for _, p in ipairs(zone.pins) do
		if not i or p.i == i then
			local x = dist(at, p)
			if x < d then best, d = p, x end
		end
	end
	return best, d
end

-- 경매장에 올라온 적 있는 아이템의 1개 값(동): 7일 최저, 7일 최고, 지금 최저, 지금 중간, 30일 최저.
-- 지금 매물이 없으면 지금 값이, 7일 안에 매물이 없었으면 7일 값이 nil
function Model.Market(id)
	local list = ns.MARKET[ns.faction or "Alliance"] or ns.MARKET.Alliance
	local _, at = list:find("\n" .. id .. " ", 1, true)
	if at then
		local low, high, month, min, mid = list:match("^(%d+) (%d+) (%d+) ?(%d*) ?(%d*)", at + 1)
		if low == "0" then low, high = nil, nil end
		return tonumber(low), tonumber(high), tonumber(min), tonumber(mid), tonumber(month)
	end
end

-- 30일 최저가의 이름. 기록이 30일이 안 되면 언제부터인지 함께 적는다
function Model.MonthLabel() return "한 달 최저가" .. (ns.PRICE_SINCE and (" (%s부터)"):format(ns.PRICE_SINCE) or "") end

-- 금액은 게임의 동전 그림으로 적는다. 크기 0은 글자 높이에 맞춘다는 뜻이다
local function coin(name) return "%d|TInterface\\MoneyFrame\\UI-" .. name .. "Icon:0:0:2:0|t" end
local G, S, K = coin("Gold"), coin("Silver"), coin("Copper")
function Model.Money(c)
	c = floor(c + 0.5)
	local g, s, k = floor(c / 10000), floor(c % 10000 / 100), c % 100
	if g > 0 then return s > 0 and g < 100 and (G .. " " .. S):format(g, s) or G:format(g) end
	if s >= 10 or s > 0 and k == 0 then return S:format(s) end
	if s > 0 then return (S .. " " .. K):format(s, k) end
	return K:format(c)
end

---------------------------------------------------------------------------
-- 연금술
---------------------------------------------------------------------------

--[[ 캔 약초를 연금술로 만들어 팔면 얼마인지. 사이트의 물약 조합 계산(planner.js)과 같은 규칙이다.
     캔 약초를 적어도 한 가지는 쓰고, 나머지 재료는 상인이나 경매장에서 산다. 약초로 그냥 파는 값보다 더 남는 것만 만든다. ]]
do
local SETUP = 300 -- 물약 한 가지마다 재료를 사고 올리는 시간(초)
local EPS = 1e-9

local function side(t) return t[ns.faction or "Alliance"] or t.Alliance end

-- max c·x, Ax <= b, x >= 0 (b >= 0). 단체법
local function simplex(c, A, b)
	local n, m = #c, #b
	local rows, basis, out, z = {}, {}, {}, {}
	for i = 1, m do
		rows[i] = {}
		for j = 1, n do rows[i][j] = A[i][j] or 0 end
		rows[i][n + 1], basis[i] = b[i], n + i
	end
	for j = 1, n do z[j], out[j] = -c[j], j end
	z[n + 1] = 0
	for iter = 1, 500 do
		-- 처음엔 가장 크게 느는 열, 오래 돌면 순환을 막으려고 번호가 가장 작은 열
		local col
		for j = 1, n do
			if z[j] < -EPS and (not col or (iter < 100 and z[j] < z[col] or iter >= 100 and out[j] < out[col])) then col = j end
		end
		if not col then break end
		local row, best
		for i = 1, m do
			if rows[i][col] > EPS then
				local q = rows[i][n + 1] / rows[i][col]
				if not best or q < best - EPS or (q < best + EPS and basis[i] < basis[row]) then best, row = q, i end
			end
		end
		if not row then break end
		local R = rows[row]
		local p = R[col]
		for j = 1, n + 1 do R[j] = j == col and 1 / p or R[j] / p end
		for i = 0, m do
			local T = i == 0 and z or rows[i]
			local f = T[col]
			if i ~= row and f ~= 0 then
				for j = 1, n + 1 do T[j] = j == col and -f * R[j] or T[j] - f * R[j] end
			end
		end
		basis[row], out[col] = out[col], basis[row]
	end
	local x = {}
	for j = 1, n do x[j] = 0 end
	for i = 1, m do if basis[i] <= n then x[basis[i]] = rows[i][n + 1] end end
	return x
end

-- 후보마다 몇 번 만들지. value[k]는 1회 만들 때 더 버는 돈에서 만드는 시간의 값을 뺀 것
local function plan(list, value, limit)
	local on, ids, at = {}, {}, {}
	for k, x in ipairs(list) do
		if value[k] > 0 then
			on[#on + 1] = k
			for id in pairs(x.use) do if not at[id] then ids[#ids + 1] = id; at[id] = #ids end end
		end
	end
	local counts = {}
	for k in ipairs(list) do counts[k] = 0 end
	if #on == 0 then return counts end
	local c, A, b = {}, {}, {}
	for i, id in ipairs(ids) do A[i], b[i] = {}, limit[id] or 0 end
	for j, k in ipairs(on) do
		c[j] = value[k]
		for id, q in pairs(list[k].use) do A[at[id]][j] = q end
	end
	local x, left = simplex(c, A, b), {}
	for i in ipairs(ids) do left[i] = b[i] end
	for j, k in ipairs(on) do
		counts[k] = math.floor(x[j] + 1e-6)
		for id, q in pairs(list[k].use) do left[at[id]] = left[at[id]] - q * counts[k] end
	end
	-- 소수를 버리고 남은 재료로 이득이 큰 것부터 채운다
	table.sort(on, function(p, q) if value[p] ~= value[q] then return value[p] > value[q] end return p < q end)
	for _, k in ipairs(on) do
		local n = math.huge
		for id, q in pairs(list[k].use) do n = math.min(n, math.floor(left[at[id]] / q + 1e-6)) end
		if n > 0 then
			counts[k] = counts[k] + n
			for id, q in pairs(list[k].use) do left[at[id]] = left[at[id]] - q * n end
		end
	end
	return counts
end

-- 재료 하나를 사는 값과 살 수 있는 개수. 상인이 파는 것은 개수 제한이 없다.
function Model.Buy(id)
	local e = side(ns.BUY)[id]
	if e then return e[1], e[2] or math.huge, e[2] == nil end
end

-- { 계산에 쓰는 값, 지금 최저가, 등록된 개수 }. 값이 갑자기 뛴 물약은 7일 중간값까지만 친다.
function Model.Sale(id) return side(ns.SALE)[id] end

function Model.CanBrew(r) return r.skill <= (ns.char.alchemy or 300) and not ns.char.noRecipe[r.spell] end

--[[ stock = { [아이템] = 개수 }, seconds = 그만큼 캐는 데 걸린 시간, share = 준비 시간을 얼마나 칠지(0~1, 아직 덜 모았을 때),
     fixed = 1초의 값을 정해 둘 때. 반환:
     { total = 다 팔면 받는 돈(재료비와 수수료를 뺌), cost = 살 재료비, rate = 1초에 버는 돈,
       made = { { r = 도안, n = 만드는 개수, sale, gain, used, shop } … } } ]]
function Model.Brew(stock, seconds, share, fixed)
	local base, have = 0, {}
	for id, n in pairs(stock) do
		base = base + (Model.Price(id) or 0) * n * Model.AH_KEEP
		have[id] = math.floor(n + 1e-6)
	end
	local list, limit = {}, {}
	for id, n in pairs(have) do limit[id] = n end
	for _, r in ipairs(ns.RECIPES) do
		local sale = Model.Sale(r.id)
		if sale and Model.CanBrew(r) then
			local own, rest, ok = {}, {}, true
			for _, x in ipairs(r) do
				if (have[x[1]] or 0) > 0 then own[#own + 1] = x else rest[#rest + 1] = x end
			end
			-- 캔 약초를 모두 쓰는 방식과, 그중 일부는 사서 채우는 방식을 따로 견준다
			for mask = 0, 2 ^ #own - 2 do
				local use, shop, cost = {}, {}, 0
				ok = true
				local function buy(x)
					local each, most, vendor = Model.Buy(x[1])
					if not each then ok = false return end
					shop[x[1]] = x[2]
					cost = cost + each * x[2]
					if not vendor then use["buy" .. x[1]] = x[2]; limit["buy" .. x[1]] = most end
				end
				for k, x in ipairs(own) do
					if math.floor(mask / 2 ^ (k - 1)) % 2 == 1 then buy(x) else
						use[x[1]] = x[2]
						cost = cost + (Model.Price(x[1]) or 0) * x[2] * Model.AH_KEEP
					end
				end
				for _, x in ipairs(rest) do buy(x) end
				if ok then list[#list + 1] = { r = r, use = use, shop = shop, gain = sale[1] * r.made * Model.AH_KEEP - cost, time = r.time } end
			end
		end
	end
	local setup, ban = SETUP * (share or 1), {}
	local rate, res = fixed or base / seconds, nil
	-- 만드는 시간에도 캐면 벌 돈이 있으므로 그 값을 빼고 고른다. 시간당 수익이 더 늘지 않을 때까지 되풀이한다.
	for _ = 1, 24 do
		local value = {}
		for k, x in ipairs(list) do value[k] = ban[x.r] and 0 or x.gain - rate * x.time end
		local counts, by, worst, low = plan(list, value, limit), {}, nil, 0
		local gain, time = 0, 0
		for k, n in ipairs(counts) do
			if n > 0 then
				local x = list[k]
				by[x.r] = by[x.r] or { gain = 0, time = setup }
				by[x.r].gain, by[x.r].time = by[x.r].gain + n * x.gain, by[x.r].time + n * x.time
			end
		end
		for r, e in pairs(by) do
			gain, time = gain + e.gain, time + e.time
			if e.gain - rate * e.time < low then worst, low = r, e.gain - rate * e.time end
		end
		if worst then
			ban[worst] = true -- 사고 올리는 시간만큼도 남지 않는 물약
		else
			local now = (base + gain) / (seconds + time)
			res = { counts = counts, gain = gain, rate = now }
			if fixed or now <= rate * 1.0001 then break end
			rate = now
		end
	end
	local out, at = { total = base + (res and res.gain or 0), base = base, cost = 0, rate = res and res.rate or rate, made = {} }, {}
	for k, n in ipairs(res and res.counts or {}) do
		if n > 0 then
			local x = list[k]
			local e = at[x.r]
			if not e then
				e = { r = x.r, n = 0, gain = 0, used = {}, shop = {}, sale = Model.Sale(x.r.id) }
				at[x.r], out.made[#out.made + 1] = e, e
			end
			e.n, e.gain = e.n + n * x.r.made, e.gain + n * x.gain
			for id, q in pairs(x.use) do if type(id) == "number" then e.used[id] = (e.used[id] or 0) + q * n end end
			for id, q in pairs(x.shop) do
				e.shop[id] = (e.shop[id] or 0) + q * n
				out.cost = out.cost + q * n * Model.Buy(id)
			end
		end
	end
	table.sort(out.made, function(a, b) if a.gain ~= b.gain then return a.gain > b.gain end return a.r.id < b.r.id end)
	return out
end

-- 예상 채집량(덤 포함)
function Model.Haul(per, hours)
	local stock = {}
	for i, nodes in pairs(per) do
		local h = ns.ITEMS[i]
		stock[h.id] = (stock[h.id] or 0) + nodes * h.per * hours
		for _, e in ipairs(h.extra) do stock[e[1]] = (stock[e[1]] or 0) + nodes * Model.Bonus(e) * hours end
	end
	return stock
end

--[[ 연금술 창을 열면 배운 도안을 읽어 둔다. 하나라도 배웠다고 나올 때만 믿는다(다른 기술 창이거나 아직 덜 불러왔을 수 있다). ]]
function ns.ReadRecipes()
	local get = C_TradeSkillUI and C_TradeSkillUI.GetRecipeInfo
	if not get then return end
	local learned, any = {}, false
	for _, r in ipairs(ns.RECIPES) do
		local info = get(r.spell)
		if info and info.learned ~= nil then
			learned[r.spell] = info.learned
			any = any or info.learned
		end
	end
	if not any then return end
	for spell, yes in pairs(learned) do
		-- 배웠어도 직접 끈 것은 그대로 둔다
		if not yes then ns.char.noRecipe[spell] = "unlearned" elseif ns.char.noRecipe[spell] ~= "off" then ns.char.noRecipe[spell] = nil end
	end
	ns.Changed()
end
end
