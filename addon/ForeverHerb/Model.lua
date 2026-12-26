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

-- 채집 1회의 경매장 수령액(동)
function Model.NodeValue(i)
	local h = ns.ITEMS[i]
	local v = (Model.Price(h.id) or 0) * h.per
	for _, e in ipairs(h.extra) do v = v + (Model.Price(e[1]) or 0) * e[2] end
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
     물속 약초는 추천하지 않는다. ]]
function Model.Recommend(zone, skill, opt)
	local can, rich = {}, nil
	for i in pairs(zone.up) do
		if Model.Can(i, skill) and not ns.ITEMS[i].water then
			can[#can + 1] = i
			if not rich or Model.NodeValue(i) > Model.NodeValue(rich) then rich = i end
		end
	end
	if not rich then return {} end
	table.sort(can)
	local function gold(set) return next(set) and simulate(zone, set, opt, length(pick(zone, set))).gold or 0 end
	local all, top, most = {}, nil, -1
	for _, i in ipairs(can) do all[i] = true end
	for _, set in ipairs({ all, { [rich] = true } }) do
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

function Model.Money(c)
	c = floor(c + 0.5)
	local g, s, k = floor(c / 10000), floor(c % 10000 / 100), c % 100
	if g > 0 then return s > 0 and g < 100 and ("%d골드 %d실버"):format(g, s) or ("%d골드"):format(g) end
	if s >= 10 or s > 0 and k == 0 then return ("%d실버"):format(s) end
	if s > 0 then return ("%d실버 %d쿠퍼"):format(s, k) end
	return ("%d쿠퍼"):format(c)
end
