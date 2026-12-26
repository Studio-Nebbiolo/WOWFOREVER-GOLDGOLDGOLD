--[[ 실제 지형을 따라 걷는 길. 게임은 애드온에 지형을 알려 주지 않으므로, 게임 지형에서 뽑은 보행 지도를 가진 애드온에 묻는다.
       1. Shortest Path Forever: 다른 애드온용으로 공개된 ShortestPathForever.API
       2. Polestar: 길찾기 모듈(Polestar_Nav)이 내놓는 Polestar_NavEngine
     둘 다 없거나 답이 없으면 nil을 돌려주고, 부르는 쪽이 직선으로 안내한다.
     두 애드온의 코드나 지도는 여기에 들어 있지 않다. 불러 쓰기만 한다. ]]
local _, ns = ...
local Model = ns.Model
local Router = {}
ns.Router = Router

local OWNER = "ForeverHerb"
local WAIT, QUICK = 8, 2 -- 초. 이만큼 답이 없으면 포기한다. QUICK은 지금 갈 곳을 고르느라 거리를 잴 때

local function spf()
	local api = ShortestPathForever and ShortestPathForever.API
	if type(api) == "table" and api.version == 2 and api.WalkPath and api.EstimateWalks then return api end
end

local function polestar()
	local e = Polestar_NavEngine
	if type(e) == "table" and e.Find and e.FindMany and e.Cancel then return e end
end

local tried
-- 채집을 시작할 때 한 번 부른다. 보행 지도가 커서 전투 중에는 불러오지 않는다.
function Router.Load()
	if spf() or polestar() or tried or InCombatLockdown() then return end
	if not C_AddOns.IsAddOnLoaded("Polestar") then return end
	tried = true
	pcall(C_AddOns.LoadAddOn, "Polestar_Nav")
end

function Router.Name()
	return spf() and "Shortest Path Forever" or polestar() and "Polestar" or nil
end

local live = {} -- 종류별 진행 중인 요청
local function request(kind, start, done, wait)
	Router.Cancel(kind)
	local r = { over = false }
	live[kind] = r
	local function finish(...)
		if r.over then return end
		r.over = true
		if live[kind] == r then live[kind] = nil end
		done(...)
	end
	local ok, cancel = pcall(start, finish)
	if not ok then return finish(nil) end
	r.cancel = cancel
	C_Timer.After(wait or WAIT, function()
		if r.over then return end
		if r.cancel then pcall(r.cancel) end
		finish(nil)
	end)
end

function Router.Cancel(kind)
	local r = live[kind]
	if r and not r.over then
		r.over = true
		live[kind] = nil
		if r.cancel then pcall(r.cancel) end
	end
end

-- safe면 상대 진영 마을을 지나는 길은 받지 않는다.
local function options(e, cont, safe)
	local side = UnitFactionGroup("player")
	return {
		waterWalking = false, style = "balanced", walkLevel = safe and 0 or nil,
		profile = (side == "Alliance" or side == "Horde") and side or nil,
		priceTerrain = e.IsNav3D and e.IsNav3D(cont) or nil,
	}
end

--[[ 공개된 좌표는 반올림되어 바위나 벽 속에 걸친 자리가 있다. 길이 없으면 자리를 출발점 쪽으로 조금씩 당겨 다시 찾고,
     그래도 없으면 상대 진영 마을을 지나는 길까지 받는다. { 당기는 거리, 마을 회피 } ]]
local TRIES = { { 0, true }, { 12, true }, { 25, true }, { 0, false }, { 12, false } }

local function pull(from, to, by)
	local d = Model.Dist(from, to)
	local t = by > 0 and d > by * 2 and by / d or 0
	return { n = to.n + (from.n - to.n) * t, w = to.w + (from.w - to.w) * t }
end

-- 결과가 나올 때까지 TRIES를 차례로 해 본다. start(당긴 거리, 마을 회피, 답)는 취소 함수를 돌려준다.
local function attempts(start, finish)
	local k, cancel, over = 0, nil, false
	local function nextTry()
		k = k + 1
		if over then return end
		if not TRIES[k] then return finish(nil) end
		cancel = start(TRIES[k][1], TRIES[k][2], function(ok, ...)
			if over then return end
			if ok then over = true; finish(...) else nextTry() end
		end)
	end
	nextTry()
	return function() over = true; if cancel then cancel() end end
end

local function mapPoint(zone, p)
	local x, y = Model.ToMap(zone.map, p.n, p.w)
	return { map = zone.map, x = x, y = y }
end

-- 내가 선 층까지 아는 "player"를 출발점으로 쓴다. 미리 찾는 길(ahead)은 내가 아니라 정해진 자리에서 출발한다.
local function origin(api, zone, from, ahead)
	return not ahead and (api.minor or 0) >= 13 and "player" or mapPoint(zone, from)
end

local function usable(e, zone) return e and (not e.Available or e.Available(zone.cont)) end

-- done(점 목록 { n, w } 또는 nil). ahead는 다음 길을 미리 찾는 요청이다. 상대 진영 마을을 지나면 목록에 hostile = true가 붙는다.
function Router.Path(zone, from, to, done, ahead)
	local api, e = spf(), polestar()
	local kind = ahead and "path ahead" or "path"
	if api then
		return request(kind, function(finish)
			return attempts(function(by, _, answer)
				return (api.WalkPath(OWNER .. kind, origin(api, zone, from, ahead), mapPoint(zone, pull(from, to, by)), function(path)
					local list = {}
					for i, q in ipairs(path and path.waypoints or {}) do list[i] = Model.ToWorld(q.map, q.x, q.y) end
					answer(#list > 1, list)
				end))
			end, finish)
		end, done)
	elseif usable(e, zone) then
		return request(kind, function(finish)
			return attempts(function(by, safe, answer)
				local goal = pull(from, to, by)
				local job = e.Find(zone.cont, { x = from.n, y = from.w, z = from.z }, { x = goal.n, y = goal.w }, function(points)
					local list = {}
					for i, q in ipairs(points or {}) do list[i] = { n = q.x, w = q.y } end
					list.hostile = not safe or nil
					answer(#list > 1, list)
				end, options(e, zone.cont, safe))
				return function() e.Cancel(job) end
			end, finish)
		end, done)
	end
	done(nil)
end

-- done({ [자리] = 걷는 거리 또는 false } 또는 nil). 답이 없는 자리만 당겨서 다시 잰다.
function Router.Costs(zone, from, pins, done, ahead)
	local api, e = spf(), polestar()
	if not api and not usable(e, zone) then return done(nil) end
	local out, any, todo = {}, false, pins
	request(ahead and "costs ahead" or "costs", function(finish)
		return attempts(function(by, safe, answer)
			local targets, asked = {}, todo
			local function read(costs)
				todo = {}
				for i, p in ipairs(asked) do
					local c = type(costs) == "table" and costs[i]
					out[p] = c or false
					if c then any = true else todo[#todo + 1] = p end
				end
				-- 상대 진영 마을 너머는 길 안내에서만 다시 살피고, 고를 때는 갈 수 없는 곳으로 친다
				answer(#todo == 0 or by == 25, any and out or nil)
			end
			for i, p in ipairs(asked) do
				local q = pull(from, p, by)
				targets[i] = api and mapPoint(zone, q) or { x = q.n, y = q.w }
			end
			if api then return (api.EstimateWalks(OWNER .. (ahead and "ahead" or ""), origin(api, zone, from, ahead), targets, read)) end
			local job = e.FindMany(zone.cont, { x = from.n, y = from.w, z = from.z }, targets, read, options(e, zone.cont, safe))
			return function() e.Cancel(job) end
		end, finish)
	end, function(costs) done(costs or any and out or nil) end, not ahead and QUICK or nil)
end

---------------------------------------------------------------------------
-- 길 따라가기
---------------------------------------------------------------------------

local AHEAD = 18 -- 길 위에서 이만큼 앞을 가리킨다

local Follow = {}
Follow.__index = Follow
Router.Follow = Follow

function Follow.New(points)
	local left = { [#points] = 0 }
	for i = #points - 1, 1, -1 do left[i] = left[i + 1] + Model.Dist(points[i], points[i + 1]) end
	return setmetatable({ points = points, left = left, at = 1 }, Follow)
end

-- 내 위치 -> 가리킬 점, 남은 거리, 길에서 벗어난 거리
function Follow:Aim(me)
	local pts, best, bi, bt = self.points, math.huge, self.at, 0
	-- 뒤로 돌아가지 않도록 지나온 구간은 보지 않고, 멀리 건너뛰지 않도록 앞쪽 150미터까지만 본다.
	for i = self.at, #pts - 1 do
		if i > self.at and self.left[self.at] - self.left[i] > 150 then break end
		local a, b = pts[i], pts[i + 1]
		local dn, dw = b.n - a.n, b.w - a.w
		local len2 = dn * dn + dw * dw
		local t = len2 > 0 and ((me.n - a.n) * dn + (me.w - a.w) * dw) / len2 or 0
		t = t < 0 and 0 or t > 1 and 1 or t
		local n, w = a.n + dn * t - me.n, a.w + dw * t - me.w
		local d = math.sqrt(n * n + w * w)
		if d < best - 0.01 then best, bi, bt = d, i, t end
	end
	self.at = bi
	local left = self.left[bi] - (self.left[bi] - self.left[bi + 1]) * bt
	local goal = math.max(0, left - AHEAD)
	for i = bi, #pts - 1 do
		if self.left[i + 1] <= goal then
			local a, b = pts[i], pts[i + 1]
			local span = self.left[i] - self.left[i + 1]
			local t = span > 0 and (self.left[i] - goal) / span or 1
			return { n = a.n + (b.n - a.n) * t, w = a.w + (b.w - a.w) * t }, left + best, best
		end
	end
	return pts[#pts], left + best, best
end
