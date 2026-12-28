-- 채집 기록과 안내의 본체. 화면은 Window.lua와 Map.lua가 그린다.
local ADDON, ns = ...
local Model, Router = ns.Model, ns.Router

BINDING_HEADER_FOREVERHERB = "약초 길잡이"
BINDING_NAME_FOREVERHERB_TOGGLE = "창 열기/닫기"
BINDING_NAME_FOREVERHERB_SKIP = "이 자리에 없음 (다음 자리로)"

local HERBALISM, MINING = 182, 186
local ARRIVE = 15      -- 미터. 이 안에 들어오면 도착
local PASS = 20        -- 지나가면서 확인했다고 보는 거리
local DWELL = 1.5      -- 초. 도착해서 이만큼 캐지 않으면 빈 자리로 보고 다음을 가리킨다(그 뒤에 캐도 기록된다)
local IDLE = 60        -- 초. 이만큼 제자리에 있으면 딴짓으로 보고 시간을 멈춘다
local STRAY = 35       -- 길에서 이만큼 벗어나면 다시 찾는다

local function secret(v) return issecretvalue and issecretvalue(v) or false end
ns.Secret = secret

function ns.Print(text) DEFAULT_CHAT_FRAME:AddMessage("|cff7fd45c약초 길잡이|r " .. text) end

---------------------------------------------------------------------------
-- 내 상태
---------------------------------------------------------------------------

-- 내 위치 { n, w, c }. 던전처럼 위치를 알 수 없는 곳에서는 nil
function ns.Me()
	local n, w, _, c = UnitPosition("player")
	if not n or secret(n) or secret(w) or secret(c) then return nil end
	return { n = n, w = w, c = c }
end

local function rank(id)
	local info = C_SkillInfo and C_SkillInfo.GetSkillLineInfoByID and C_SkillInfo.GetSkillLineInfoByID(id)
	if info and info.rank and info.rank > 0 then return info.rank + (info.modifier or 0) end
end

-- 배운 채집 기술의 숙련도. 하나도 없으면 약초 300으로 보여 주고 guess = true
function ns.Skill()
	local s = { herb = rank(HERBALISM), ore = rank(MINING) }
	ns.char.alchemy = rank(171) -- 연금술. 배우지 않았으면 nil이고 300 기준으로 본다
	if not s.herb and not s.ore then s.herb, s.guess = 300, true end
	return s
end

function ns.Options()
	local m = ns.db.mount
	return { mount = m, gather = m > 1 and 15 or 12 }
end

---------------------------------------------------------------------------
-- 무엇을 캘지 고르기
---------------------------------------------------------------------------

local estimating
-- 예상치를 여러 프레임에 나눠 계산한다. done(결과)
local function estimate(d, done)
	local zone = d.zone
	local co, started = nil, 0
	co = coroutine.create(function()
		local function breathe() if debugprofilestop() - started > 5 then coroutine.yield() end end
		-- 직접 고르지 않았으면 물약까지 만들 때 가장 많이 버는 것을 고른다
		local best = d.auto and Model.Recommend(zone, d.skill, ns.Options(), true, breathe)
		local copy = {}
		for i in pairs(best or d.set) do copy[i] = true end
		return Model.Estimate(zone, copy, ns.Options(), breathe), best
	end)
	estimating = co
	local function go()
		if estimating ~= co then return end
		started = debugprofilestop()
		local ok, r, best = coroutine.resume(co)
		if not ok then estimating = nil; geterrorhandler()(r) return end
		if coroutine.status(co) == "dead" then estimating = nil; done(r, best) else C_Timer.After(0, go) end
	end
	go()
end

-- 지금 있는 지역의 준비 화면 자료. 고른 종류는 지역마다 기억한다.
function ns.Prepare()
	if ns.char.session then return end
	local map = Model.ZoneMap(C_Map.GetBestMapForUnit("player"))
	-- 구역으로 나뉜 지역에서는 직접 고른 구역, 없으면 가까운 구역
	local pick = ns.view and ns.ZONES[ns.view].map == map and ns.view
	if not pick then ns.view = nil end
	local key = map and (pick or Model.Part(map, ns.Me()))
	local zone = key and Model.Zone(key)
	if not zone then
		estimating, ns.draft = nil, nil
		return ns.Changed()
	end
	local skill = ns.Skill()
	local d = { map = key, zone = zone, skill = skill, set = {} }
	local saved = ns.char.picked[key]
	if saved then
		for i in pairs(saved) do if zone.up[i] and Model.Can(i, skill) then d.set[i] = true end end
	end
	if not next(d.set) then d.set, d.auto = Model.Recommend(zone, skill, ns.Options()), true end
	ns.draft = d
	ns.Reckon()
end

-- 같은 지역의 다른 구역. 나뉘지 않은 지역이면 nil
function ns.Other()
	local d = ns.draft
	if not d or not d.zone.part then return nil end
	local list = Model.Parts(d.zone.map)
	for k, z in ipairs(list) do if z == d.zone then return list[k % #list + 1] end end
end

function ns.Switch()
	local z = ns.Other()
	if z then ns.view = z.key; ns.Prepare() end
end

function ns.Reckon()
	local d = ns.draft
	if not d then return end
	estimate(d, function(r, best) d.est, d.set = r, best or d.set; ns.Changed() end)
	ns.Changed()
end

function ns.Pick(i, on)
	local d = ns.draft
	if not d then return end
	d.set[i], d.auto = on or nil, nil
	ns.char.picked[d.map] = d.set
	ns.Reckon()
end

function ns.Advise()
	local d = ns.draft
	if not d then return end
	ns.char.picked[d.map] = nil
	ns.Prepare()
end

---------------------------------------------------------------------------
-- 채집 기록
---------------------------------------------------------------------------

local guide = {}
ns.guide = guide -- { target, follow, hostile, state, idle, after }

--[[ 딴짓한 시간 빼기. still은 마지막으로 움직인 곳과 그 뒤로 흐른 채집 시간이다. IDLE초를 넘기면 그만큼을 채집 시간에서 빼고,
     움직이거나 캐거나 싸울 때까지 시간을 세지 않는다. 던전이나 다른 대륙에 가 있는 것도 채집을 쉬는 것으로 본다. ]]
local still = { spent = 0 }
local function wake() still.n, still.spent, guide.idle = nil, 0, nil end
local function resting(s, me, busy, dt)
	local here = me and me.c == ns.zone.cont and me or nil
	if busy or here and (not still.n or Model.Dist(here, still) > 3) then
		local was = guide.idle
		wake()
		if here then still.n, still.w = here.n, here.w end
		if was then ns.Changed() end
		return false
	end
	if guide.idle then return true end
	if still.spent + dt < IDLE then
		still.spent = still.spent + dt
		return false
	end
	s.elapsed = math.max(0, s.elapsed - still.spent)
	guide.idle = true
	ns.Changed()
	return true
end

function ns.Start()
	local d = ns.draft
	if ns.char.session or not d or not d.est or not next(d.set) then return end
	local hours, goals, set = ns.db.minutes / 60, {}, {}
	for i in pairs(d.set) do
		set[i] = true
		goals[i] = math.max(1, math.floor((d.est.per[i] or 0) * ns.ITEMS[i].per * hours + 0.5))
	end
	local brew = Model.Brew(Model.Haul(d.est.per, hours), hours * 3600)
	ns.char.session = {
		map = d.map, set = set, goals = goals, goalGold = d.est.gold * hours, goalBrew = brew.total, brewRate = brew.rate, lap = d.est.lap,
		seconds = ns.db.minutes * 60, elapsed = 0, picks = 0, counts = {}, running = true,
	}
	Model.Clear(d.zone)
	ns.Begin()
	ns.Print(("%s에서 채집을 시작합니다. 목표 %d분, 약초로 팔면 %s, 연금술로 팔면 %s."):format(d.zone.name, ns.db.minutes, Model.Money(d.est.gold * hours), Model.Money(brew.total)))
end

--[[ /reload나 접속 종료 뒤에도 비운 자리와 확인된 자리를 잊지 않게 적어 둔다. 게임 시계(GetTime)는 컴퓨터를 껐다 켜면
     처음부터 다시 세므로 "몇 초 전"과 저장한 시각을 함께 적는다. 자리 번호는 자료(Data.lua)의 순서다. ]]
local function remember()
	local s, zone, now = ns.char and ns.char.session, ns.zone, GetTime()
	if not s or not zone then return end
	local saved = { at = time(), began = math.floor(now - zone.began), pins = 0, seen = {}, sure = {}, temp = {} }
	for k, p in ipairs(zone.pins) do
		if p.temp then
			if p.sure then saved.temp[#saved.temp + 1] = { p.i, p.n, p.w, math.floor(now - p.sure) } end
		else
			saved.pins = k
			if p.seen then saved.seen[k] = math.floor(now - p.seen) end
			if p.sure then saved.sure[k] = math.floor(now - p.sure) end
		end
	end
	s.saved = saved
end

local function recall(s, zone)
	local saved = s.saved
	s.saved = nil
	if not saved then return end
	local gap = time() - saved.at
	-- 한 시간 넘게 쉬었거나 자리 자료가 바뀌었으면 옛 기록은 쓸모가 없다
	if gap < 0 or gap > 3600 or saved.pins ~= #zone.pins then return end
	local past = GetTime() - gap
	zone.began = past - saved.began
	for k, ago in pairs(saved.seen) do zone.pins[k].seen = past - ago end
	for k, ago in pairs(saved.sure) do zone.pins[k].sure = past - ago end
	for _, t in ipairs(saved.temp) do Model.Add(zone, t[1], { n = t[2], w = t[3], c = zone.cont }).sure = past - t[4] end
end

-- 시작하거나 다시 불러온 기록으로 안내를 켠다.
function ns.Begin()
	local s = ns.char.session
	local raw = ns.ZONES[s.map]
	if raw and raw.parts then
		-- 지역이 구역으로 나뉘기 전에 시작한 기록은 지금 가까운 구역으로 이어 간다
		s.map = Model.Part(s.map, ns.Me())
		for i in pairs(s.set) do if not ns.ZONES[s.map].up[i] then s.set[i], s.goals[i] = nil, nil end end
		ns.Print(ns.ZONES[s.map].name .. " 구역으로 이어 갑니다. 예상 금액은 나누기 전 값이니, 정확히 재려면 끝내고 새로 시작하세요.")
	end
	local zone = Model.Zone(s.map)
	if not zone then return end
	ns.zone = zone
	zone.lap, zone.began = s.lap, GetTime()
	recall(s, zone)
	wake()
	Router.Load()
	if s.running and not Router.Name() then
		ns.Print("길찾기 애드온(Shortest Path Forever 또는 Polestar)이 없어 직선 방향으로 안내합니다.")
	end
	ns.Forget()
	ns.Changed()
end

function ns.Pause()
	local s = ns.char.session
	if not s then return end
	if s.done then s.done, s.running, s.seconds = nil, true, s.seconds + 1800 else s.running = not s.running end
	wake()
	ns.Forget()
	ns.Changed()
end

function ns.Finish()
	local s = ns.char.session
	if not s then return end
	ns.Print(("채집 기록: %d분 동안 %d번 캐서 약초로 팔면 %s, 연금술로 팔면 %s (경매장 수수료와 재료비를 뺀 금액)."):format(math.floor(s.elapsed / 60 + 0.5), s.picks, Model.Money(ns.Earned()), Model.Money(ns.Brewed().total)))
	if ns.zone then Model.Clear(ns.zone) end
	ns.char.session, ns.zone = nil, nil
	ns.Forget()
	ns.Prepare()
end

-- 지금까지 캔 것의 경매장 예상 금액(수수료 5% 뺌)
function ns.Earned()
	local s, sum = ns.char.session, 0
	for id, n in pairs(s and s.counts or {}) do sum = sum + (Model.Price(id) or 0) * n end
	return sum * Model.AH_KEEP
end

-- 지금까지 캔 것을 연금술로 만들어 팔 때. 목표를 다 채우기 전에는 사고 올리는 시간도 그만큼만 친다.
function ns.Brewed()
	local s = ns.char.session
	return Model.Brew(s.counts, s.seconds, math.min(1, s.elapsed / s.seconds), s.brewRate or s.goalGold / s.seconds)
end

-- 도안이 있는지 직접 고른다
function ns.Recipe(spell, on)
	ns.char.noRecipe[spell] = not on and "off" or nil
	if ns.draft and ns.draft.auto then ns.Reckon() else ns.Changed() end -- 만들 물약이 달라지면 추천 약초도 달라진다
end

local choose -- 아래 '안내'에서 정한다
local index -- 아이템 id -> ITEMS 번호
local function itemIndex(id)
	if not index then
		index = {}
		for i, h in ipairs(ns.ITEMS) do index[h.id] = i end
	end
	return index[id]
end

-- 게임의 전리품 문구(예: "아이템을 획득했습니다: %sx%d")를 찾기용 무늬로 바꾼다.
local patterns
local function lootOf(msg)
	if not patterns then
		patterns = {}
		for _, f in ipairs({ LOOT_ITEM_SELF_MULTIPLE, LOOT_ITEM_PUSHED_SELF_MULTIPLE, LOOT_ITEM_SELF, LOOT_ITEM_PUSHED_SELF }) do
			local p = f:gsub("[%^%$%(%)%%%.%[%]%*%+%-%?]", "%%%0"):gsub("%%%%s", "(.+)"):gsub("%%%%d", "(%%d+)")
			patterns[#patterns + 1] = "^" .. p .. "$"
		end
	end
	for _, p in ipairs(patterns) do
		local link, n = msg:match(p)
		local id = link and link:match("item:(%d+)")
		if id then return tonumber(id), tonumber(n) or 1 end
	end
end

--[[ 자리별 기록. 캐릭터 모두가 함께 쌓는다. ns.db.spots["아이템:x:y"] = { 캔 횟수, 얻은 개수, 비어 있던 횟수, 마지막으로 캔 시각 } ]]
local function spotKey(p) return ("%d:%d:%d"):format(ns.ITEMS[p.i].id, p.x * 10000 + 0.5, p.y * 10000 + 0.5) end

function ns.Record(p) return not p.temp and ns.db.spots[spotKey(p)] or nil end

local function record(p)
	local key = spotKey(p)
	ns.db.spots[key] = ns.db.spots[key] or { 0, 0, 0, 0 }
	return ns.db.spots[key]
end

-- 들렀는데 비어 있었다. 2분 안에 다시 지나는 것은 한 번으로 친다.
local function empty(p, now)
	if not p.temp and (not p.seen or now - p.seen > 120) then
		local r = record(p)
		r[3], p.blank = r[3] + 1, now
	end
	p.seen, p.sure = now, nil
end

-- n개를 캤다. again이면 같은 광맥을 이어 캔 것이다.
local function gathered(p, n, now, again)
	if not p.temp then
		local r = record(p)
		-- 지나치면서 비었다고 적은 자리에서 곧바로 캤으면 그 기록은 잘못이다
		if p.blank and now - p.blank < 120 and r[3] > 0 then r[3] = r[3] - 1 end
		if not again then r[1] = r[1] + 1 end
		r[2], r[4] = r[2] + n, time()
	end
	p.blank, p.seen, p.sure = nil, now, nil
end

-- 전리품 창을 열어 얻은 것만 센다. 우편이나 거래로 받은 약초는 세지 않는다.
local looting, lootUntil, fresh = false, 0, false
local function onLootOpen()
	if not looting then looting, fresh = true, true end
	lootUntil = math.huge
end
local function onLootClose()
	looting, lootUntil = false, GetTime() + 2
end

local function onLoot(msg)
	if secret(msg) or GetTime() > lootUntil then return end
	local id, n = lootOf(msg)
	if not id or not ns.NAMES[id] then return end
	local s = ns.char.session
	if s and not s.running then s = nil end
	if s then s.counts[id] = (s.counts[id] or 0) + n end
	local i = itemIndex(id)
	if i then
		local first, me, now = fresh, ns.Me(), GetTime()
		fresh = false
		if first and s then s.picks = s.picks + 1 end
		local p = me and s and ns.zone and me.c == ns.zone.cont and Model.Nearest(ns.zone, me, 40, i)
		if not p and me then
			-- 채집을 시작하지 않았거나 안내하는 구역 밖이어도 자리별 기록은 남긴다
			local map = Model.ZoneMap(C_Map.GetBestMapForUnit("player"))
			local zone = map and Model.Zone(Model.Part(map, me))
			p = zone and me.c == zone.cont and Model.Nearest(zone, me, 40, i)
		end
		if p then
			gathered(p, n, now, p.last and now - p.last < 30)
			p.last = now
			if s and p == guide.target then
				-- 광맥은 여러 번 캐므로, 더 캐지 않고 잠시 지나면 다음 자리로 넘어간다
				if ns.ITEMS[i].kind == "ore" then guide.near, guide.dwell = true, 0 else choose(me, p) end
			end
		end
	end
	if s then ns.Changed() end
end

---------------------------------------------------------------------------
-- 안내
---------------------------------------------------------------------------

local turn = 0 -- 지난 요청의 늦은 답을 거르는 번호
local casting = false

function ns.Forget()
	turn = turn + 1
	for _, kind in ipairs({ "path", "costs", "path ahead", "costs ahead" }) do Router.Cancel(kind) end
	guide.target, guide.follow, guide.hostile, guide.asked, guide.near, guide.dwell, guide.choosing = nil, nil, nil, nil, nil, nil, nil
	guide.aim, guide.left, guide.after = nil, nil, nil
	guide.version = (guide.version or 0) + 1
end

local function setFollow(points)
	guide.follow = points and Router.Follow.New(points) or nil
	guide.hostile = points and points.hostile or nil
	guide.version = guide.version + 1
end

local function askPath(me)
	local mine, target = turn, guide.target
	guide.asked = GetTime()
	Router.Path(ns.zone, me, target, function(points)
		if mine ~= turn or target ~= guide.target then return end
		setFollow(points)
	end)
end

function ns.SetTarget(p, me)
	ns.Forget()
	guide.target = p
	askPath(me)
	ns.Changed()
end

--[[ from에서 다음에 갈 곳을 정해 done(p)로 알린다. 확인된 자리가 있으면 그중 걸어서 가장 가까운 곳,
     없으면 예측한 자리 가운데 하나다. 후보까지 실제로 걷는 거리를 재 보고 정한다.
     first가 있으면 재기 전에 직선 거리로 고른 곳을 먼저 알린다. ]]
local function decide(from, skip, ahead, done, first)
	local s, zone, now, opt = ns.char.session, ns.zone, GetTime(), ns.Options()
	-- 미리 정할 때는 지금 자리에 도착할 때쯤의 확률로 본다
	if ahead then now = now + (guide.left or 0) / (Model.BASE_SPEED * opt.mount) end
	local sure = Model.Sure(zone, s.set, from, skip)
	local list = sure[1] and sure or Model.Candidates(zone, s.set, from, now, opt, skip)
	if not list[1] then return done(nil) end
	if first then first(list[1]) end
	Router.Costs(zone, from, list, function(costs)
		local best = list[1]
		if costs and sure[1] then
			for _, p in ipairs(sure) do
				if costs[p] and (not costs[best] or costs[p] < costs[best]) then best = p end
			end
		elseif costs then
			best = Model.Next(zone, s.set, from, now, opt, costs, skip)[1] or best
		end
		done(best)
	end, ahead)
end

--[[ 지금 자리로 가는 동안 그다음 자리를 정해 길까지 찾아 둔다. 도착하거나 캐면 기다리지 않고 바로 이어진다.
     guide.after = { p, points, follow, at(찾기 시작한 때) } ]]
local function lookAhead()
	local here, mine, after = guide.target, turn, { at = GetTime() }
	guide.after = after
	decide(here, here, true, function(p)
		if not p or mine ~= turn or guide.after ~= after then return end
		Router.Path(ns.zone, here, p, function(points)
			if mine == turn and guide.after == after then 
				after.p, after.points, after.follow = p, points, points and Router.Follow.New(points)
				guide.version = guide.version + 1
			end
		end, true)
	end)
end

--[[ 다음에 나올 만한 자리를 고른다. 미리 찾아 둔 곳이 있으면 그리로 간다. 없으면 직선 거리로 고른 곳을 바로 안내하고,
     후보까지 걷는 거리를 다 재면 더 나은 곳으로 바꾼다. 그사이 이미 도착했으면 바꾸지 않는다. ]]
function choose(me, skip)
	local ready = guide.after
	local found = Model.Sure(ns.zone, ns.char.session.set, me, skip)[1]
	if ready and ready.p and (ready.p.sure or not found) and not (ready.p.seen and GetTime() - ready.p.seen < 60) and Model.Dist(me, guide.target or me) < 60 then
		ns.Forget()
		guide.target, guide.asked = ready.p, GetTime()
		setFollow(ready.points)
		if not ready.points then askPath(me) end
		return ns.Changed()
	end
	ns.Forget()
	local mine
	decide(me, skip, false, function(p)
		if mine ~= turn then return end
		guide.choosing = nil
		if p and p ~= guide.target and not guide.near then ns.SetTarget(p, ns.Me() or me) end
	end, function(p)
		ns.SetTarget(p, me)
		guide.choosing, mine = true, turn
	end)
end

-- "여기 없음": 안내하던 자리를 비었다고 적고, 미리 찾아 둔 그다음 자리로 지금 선 곳에서 길을 잇는다.
function ns.Skip()
	local s, p = ns.char.session, guide.target
	if not s or not s.running or not p then return end
	empty(p, GetTime())
	local me = ns.Me()
	if not me or me.c ~= ns.zone.cont then return end
	local ready = guide.after
	if ready and ready.p and ready.p ~= p and (ready.p.sure or not Model.Sure(ns.zone, s.set, me, p)[1]) then return ns.SetTarget(ready.p, me) end
	choose(me, p)
end

--[[ 실제로 나온 것을 at에서 확인했다. 25미터 안에 아는 자리가 있으면 그 자리, 없으면 새 자리로 표시하고 바로 그리로 안내한다.
     이미 더 가까운 확인된 자리로 가는 중이면 그곳부터 들른다. near면 at이 어림이라 아는 자리에만 맞춘다. ]]
function ns.Spotted(i, at, near)
	local s, zone = ns.char.session, ns.zone
	if not s or not s.running or not zone or at.c ~= zone.cont then return end
	local p = Model.Nearest(zone, at, near and 60 or 25, i) or not near and Model.Add(zone, i, at)
	if not p then return end
	local known = p.sure
	p.sure, p.seen = GetTime(), nil
	if known then return end
	ns.revision = (ns.revision or 0) + 1
	guide.after = nil
	local me, now = ns.Me(), guide.target
	if not me or p == now then return end
	if not now or not now.sure or Model.Dist(me, p) < Model.Dist(me, now) - 10 then ns.SetTarget(p, me) end
end

local function tick(dt)
	local s = ns.char.session
	if not s or not s.running or not ns.zone then return end
	local me, zone, now = ns.Me(), ns.zone, GetTime()
	local busy = casting or looting or InCombatLockdown()
	if resting(s, me, busy, dt) then return end
	s.elapsed = s.elapsed + dt
	if s.elapsed >= s.seconds then
		s.elapsed, s.running, s.done = s.seconds, false, true
		ns.Forget()
		PlaySound(SOUNDKIT and SOUNDKIT.IG_QUEST_LIST_COMPLETE or 878)
		ns.Print(("목표 시간이 끝났습니다. 번 금액 %s / 목표 %s."):format(Model.Money(ns.Earned()), Model.Money(s.goalGold)))
		return ns.Changed()
	end
	guide.state = not me and "위치를 읽을 수 없는 곳입니다" or me.c ~= zone.cont and (zone.name .. "로 돌아가면 다시 안내합니다") or nil
	if guide.state then return end
	if not busy then
		for _, p in ipairs(zone.pins) do
			-- 확인한 지 5분이 지나면 누가 캐 갔을 수 있으므로 예상 자리로 되돌린다
			if p.sure and now - p.sure > 300 and p ~= guide.target then p.sure = nil end
			if s.set[p.i] and p ~= guide.target and not p.sure and Model.Dist(me, p) < PASS then empty(p, now) end
		end
	end
	local p = guide.target
	if not p then
		return choose(me)
	end
	local d = Model.Dist(me, p)
	local left, off
	if guide.follow then guide.aim, left, off = guide.follow:Aim(me) else guide.aim, left = p, d end
	guide.left = left
	-- 바위에 걸친 자리는 길의 끝이 조금 못 미치므로, 길을 다 걸었으면 도착으로 친다
	local here = d < ARRIVE or guide.follow and left < 5 and d < 32
	-- 미리 정한 자리를 그사이 지나쳐 비었거나 답이 오지 않으면 다시 찾는다
	local after = guide.after
	if after and (after.p and (after.p.seen or 0) > after.at or not after.p and now - after.at > 15) then guide.after, after = nil, nil end
	-- 지금 갈 곳과 길이 정해지고 나서 시작한다
	if not after and not guide.choosing and (guide.follow or now - (guide.asked or 0) > 3) then lookAhead() end
	if here then
		guide.near = true
		guide.dwell = busy and 0 or (guide.dwell or 0) + dt
	end
	if not busy and guide.near and ((guide.dwell or 0) >= DWELL or d > ARRIVE + 25) then
		empty(p, now)
		return choose(me, p)
	end
	if off and off > STRAY and now - (guide.asked or 0) > 3 then askPath(me) end
end

---------------------------------------------------------------------------
-- 이벤트
---------------------------------------------------------------------------

local f = CreateFrame("Frame")
ns.frame = f
--[[ 아이템 툴팁에 경매장 값 세 줄과, 가진 것을 지금 최저가에 모두 팔 때의 값(개수 x 최저가). 게임이 툴팁을 만든 뒤에 불러 주는 자리에 붙여, 가방에서 파는 동작을 막지 않는다. ]]
local function marketLines(tip, data)
	local id = data and data.id
	if not id or secret(id) or not tip.AddDoubleLine then return end
	local low, high, min, mid, month = Model.Market(id)
	if not month then return end
	local function range(a, b)
		a, b = Model.Money(a), Model.Money(b)
		return a == b and a or a .. " ~ " .. b
	end
	local hours = ns.PriceAge()
	local old = hours >= 24 and (" (%d일 전 시세)"):format(hours / 24) or hours >= 2 and (" (%d시간 전 시세)"):format(hours) or ""
	tip:AddDoubleLine(Model.MonthLabel(), Model.Money(month), 1, 0.82, 0.2, 1, 1, 1)
	tip:AddDoubleLine("7일 가격 범위", low and range(low, high) or "매물 없음", 1, 0.82, 0.2, 1, 1, 1)
	tip:AddDoubleLine("현재 가격 범위" .. old, min and range(min, mid) or "매물 없음", 1, 0.82, 0.2, 1, 1, 1)
	local have = min and C_Item.GetItemCount(id, true) -- 가방과 은행
	if have and not secret(have) and have > 0 then
		tip:AddDoubleLine(("가진 %d개를 최저가에 팔면"):format(have), Model.Money(min * have), 1, 0.82, 0.2, 1, 1, 1)
	end
end

--[[ 시세 불러오기. 게임은 화면을 다시 불러올 때만 시세 파일을 읽으므로 /reload를 대신 해 준다. 파일은 이 PC의 예약 작업이 새로 받아 둔다.
     다시 불러온 뒤 시세가 바뀌었는지 알려 주려고 지금 시세의 시각을 적어 둔다. ]]
function ns.LoadPrices()
	if InCombatLockdown() then ns.Print("전투가 끝난 뒤에 눌러 주세요.") return end
	ns.db.asked = { ns.PRICE_TIME, ns.PRICE_DATE }
	ReloadUI()
end

function ns.PriceAge() return math.max(0, math.floor((GetServerTime() - ns.PRICE_TIME) / 3600)) end

local function answer()
	local was = ns.db.asked
	ns.db.asked = nil
	if not was then return end
	if ns.PRICE_TIME ~= was[1] then
		ns.Print(("경매장 시세를 불러왔습니다: %s → |cff80d95c%s|r"):format(was[2], ns.PRICE_DATE))
	elseif ns.PriceAge() >= 3 then
		ns.Print(("새 시세가 없습니다. 지금 것은 %s 시세(%d시간 전)입니다. 이 PC의 시세 자동 갱신이 멈췄을 수 있습니다."):format(ns.PRICE_DATE, ns.PriceAge()))
	else
		ns.Print(("이미 최신 시세입니다(%s). 새 시세는 1시간에 한 번쯤 나옵니다."):format(ns.PRICE_DATE))
	end
end

---------------------------------------------------------------------------
-- 내 경매
---------------------------------------------------------------------------

--[[ 팔린 것은 세 군데에서 안다. 접속해 있으면 게임이 보내는 판매 신호, 경매장을 열면 내 경매 목록, 우편함을 열면 판매 우편.
     번 금액은 우편에 적힌 실제 금액으로만 센다. 신호와 목록에는 팔린 값이 없어 겹쳐 셀 수 있기 때문이다.
     own: 경매 번호마다 { id, name, n, each, ends, state = "on"|"sold"|"over", hit = 일부가 팔렸는지, due = 그 팔린 것 중 대금이 아직 안 온 개수 }
     known: 경매 번호마다 어디까지 알렸는지 { left = 안 팔린 것으로 알고 있는 개수, all = 올린 개수, due = 목록에 "판매됨"으로 나온 개수, paid = 그중 대금을 받은 개수,
       rang = 신호로 알린 시각, listed = 목록을 보고 알린 시각, sold = 처음 팔린 것을 안 시각, ends, at = 마지막으로 본 시각 }
       묶음이 일부만 팔리면 목록에 같은 번호가 "판매됨"과 "판매 중" 두 줄로 나온다. 목록은 경매 탭을 누를 때마다 다시 오고 그 사이 잠깐 비기도 한다.
       그래서 알린 것은 목록과 따로 여기에 적어 두고, 새로 팔린 만큼만 한 번 알린다.
     mail: 판매 우편마다 { name, id, n, bid, fee, gold = bid - fee, at = 팔린 시각, exp = 우편이 사라지는 시각, inbox = 우편함에 남아 있는지 } ]]
local DAY, MAIL_LIFE = 86400, 30 * 86400

function ns.Sales()
	local b = ns.char.sales or { own = {}, mail = {}, fresh = 0 }
	ns.char.sales = b
	if not b.known then
		-- 예전 판이 적어 둔 것은 이미 알린 것이다
		b.known = {}
		for k, o in pairs(b.own) do b.known[k] = { left = o.state == "on" and o.n or 0, all = o.n, sold = o.sold, ends = o.ends, at = GetServerTime() } end
	end
	return b
end

local function plainName(s) return s and not secret(s) and (s:match("%[(.-)%]") or s) or nil end

local function itemName(id, link)
	return ns.NAMES[id] or plainName(link) or C_Item.GetItemNameByID(id) or "아이템 " .. id
end

-- 이름만 아는 물건의 번호. 내가 올린 적 있거나 애드온이 아는 것만 찾는다
local function idOf(name)
	for _, o in pairs(ns.Sales().own) do if o.name == name then return o.id end end
	for id, n in pairs(ns.NAMES) do if n == name then return id end end
	for _, r in ipairs(ns.RECIPES) do if r.name == name then return r.id end end
end

local function tell(count, title, name, id, detail)
	ns.Sales().fresh = (ns.Sales().fresh or 0) + count
	ns.Print(("|cffffd133%s|r %s%s"):format(title, name, detail and " · " .. detail or ""))
	ns.Toast(title, name, id, detail)
	if not ns.db.quiet then PlaySound(SOUNDKIT.LOOT_WINDOW_COIN_SOUND or 120, "Master") end
	ns.DrawSales()
end

local function knownOf(b, auction)
	local k = b.known[auction] or {}
	b.known[auction], k.at = k, GetServerTime()
	return k
end

-- 판매 신호. 여러 개를 묶어 올린 것은 그중 일부만 팔려도 같은 신호가 온다
local heard = 0
local function soldNow(auction, name)
	heard = GetTime()
	local b, now = ns.Sales(), GetServerTime()
	local o, k = auction and b.own[auction], auction and knownOf(b, auction)
	-- 남은 것이 없는 경매의 신호는 이미 알린 것이 또 온 것이다
	if k and k.left == 0 then return end
	-- 경매장을 열어 두면 목록이 신호보다 먼저 올 때가 있다. 그때는 이미 알렸다
	if k and k.listed and now - k.listed < 10 then k.listed = nil return end
	name = o and o.name or plainName(name) or "올린 물건"
	local detail
	if o then
		if o.n > 1 then k.rang, o.hit = now, true else o.state, o.due, k.left, k.sold = "sold", nil, 0, k.sold or now end
		if o.each then detail = "개당 " .. Model.Money(o.each) end
	elseif k then
		k.rang = now
	else
		-- 번호 없이 이름만 왔다. 목록을 읽을 때 같은 이름을 또 알리지 않는다
		for id, x in pairs(b.own) do if x.name == name and x.state == "on" then knownOf(b, id).rang = now end end
	end
	tell(1, "팔렸습니다!", name, o and o.id or idOf(name), detail)
end

local function expired(auction)
	local b = ns.Sales()
	local o = b.own[auction]
	if not o or o.state ~= "on" then return end
	o.state, knownOf(b, auction).left = "over", 0
	ns.Print(("|cffff9a5c기간이 끝났습니다|r %s %d개. 우편함으로 돌아옵니다."):format(o.name, o.n))
	ns.DrawSales()
end

-- 지난번에 본 뒤로 새로 팔린 개수. n = 지금 팔고 있는 개수, due = 목록에 "판매됨"으로 나온 개수
local function newlySold(k, n, due, now, full)
	if not k.left then return due - (k.due or 0) end -- 처음 보는 경매
	if n > 0 then return k.left - n end
	if not full then return 0 end -- 목록이 나눠서 온다. "판매 중" 줄이 아직 안 왔을 수 있다
	-- 남은 것이 없다. 기간이 끝났으면 "판매됨"이 늘어난 만큼만 팔린 것이다
	if k.ends and k.ends <= now then return due - (k.due or 0) end
	return math.min(k.left, due)
end

-- 경매장을 열었을 때와 경매 탭을 눌렀을 때의 내 경매 목록
local house
local function readOwned()
	local b, now, own, news = ns.Sales(), GetServerTime(), {}, {}
	local full = C_AuctionHouse.HasFullOwnedAuctionResults()
	-- 같은 번호의 줄을 하나로 모은다
	for _, a in ipairs(C_AuctionHouse.GetOwnedAuctions()) do
		local id, key, each = a.itemKey.itemID, a.auctionID, a.buyoutAmount or a.bidAmount
		local was, o = b.own[key], own[key]
		if not o then
			o = { id = id, name = itemName(id, a.itemLink), n = 0, due = 0, each = each, ends = was and was.ends }
			if was and was.name ~= o.name and not ns.NAMES[id] and not plainName(a.itemLink) then o.name = was.name end
			own[key] = o
		end
		if a.status == Enum.AuctionStatus.Sold then
			o.due = o.due + a.quantity
		else
			o.n, o.each = o.n + a.quantity, each
			if a.timeLeftSeconds then o.ends = now + a.timeLeftSeconds end
		end
	end
	-- 팔린 몫이 새 번호로 따로 나오더라도 줄어든 묶음과 겹쳐 알리지 않는다
	local count, drop = {}, {}
	local function kind(o) return o.id .. ":" .. (o.each or 0) end
	for key, o in pairs(own) do
		local k = knownOf(b, key)
		count[key] = newlySold(k, o.n, o.due, now, full)
		if k.left then drop[kind(o)] = (drop[kind(o)] or 0) + math.max(0, count[key]) end
	end
	for key, o in pairs(own) do
		local k, seen = b.known[key], drop[kind(o)] or 0
		if not k.left and o.n == 0 and seen >= o.due then drop[kind(o)], count[key] = seen - o.due, 0 end
		if count[key] > 0 then
			k.sold = k.sold or now
			-- 신호로 이미 알린 것은 다시 알리지 않는다
			if k.rang then k.rang = nil else news[#news + 1], k.listed = { o, count[key] }, now end
		elseif k.rang and now - k.rang > 120 then
			k.rang = nil
		end
		k.all = math.max(k.all or 0, k.left or 0, o.n + o.due)
		if full or o.n > 0 then k.left = math.min(k.left or o.n, o.n) end
		k.due, k.ends = full and o.due or math.max(k.due or 0, o.due), o.ends or k.ends
		-- 대금을 받은 뒤에도 "판매됨" 줄이 남아 있으면 받을 돈으로 세지 않는다
		if full and k.paid then k.paid = math.min(k.paid, o.due) end
		local due = o.due - (k.paid or 0)
		if not full and o.n == 0 and b.own[key] then
			own[key] = b.own[key]
		elseif o.n > 0 then
			o.state, o.hit, o.due = "on", k.all > o.n or nil, due > 0 and due or nil
		elseif due > 0 then
			o.state, o.n, o.due = "sold", due, nil
		else
			own[key] = nil
		end
	end
	if not full then
		-- 목록을 다 받지 못했으면 아는 것을 지우지 않고 보탠다
		for k, o in pairs(b.own) do own[k] = own[k] or o end
	end
	-- 경매는 길어야 이틀이라, 나흘 넘게 안 보인 번호는 다시 나오지 않는다
	for key, k in pairs(b.known) do if not own[key] and now - k.at > 4 * DAY then b.known[key] = nil end end
	b.own, b.seen = own, now
	if #news > 0 then
		local o, n = news[1][1], news[1][2]
		tell(#news, "그동안 팔렸습니다!", o.name .. " " .. n .. "개", o.id, #news > 1 and ("외 %d건"):format(#news - 1) or o.each and "개당 " .. Model.Money(o.each) or nil)
	end
	ns.DrawSales()
end

-- 경매장이 다른 요청을 처리하는 동안에는 기다렸다 묻는다
local asking
local function askOwned(delay)
	if asking then return end
	asking = true
	C_Timer.After(delay, function()
		asking = nil
		if not house then return end
		if not C_AuctionHouse.IsThrottledMessageSystemReady() then return askOwned(1) end
		C_AuctionHouse.QueryOwnedAuctions({ { sortOrder = Enum.AuctionHouseSortOrder.Name, reverseSort = false } })
	end)
end

--[[ 판매 우편. 우편에는 번호가 없어, 지난번에 우편함에 있던 같은 내용의 우편을 먼저 짝짓고 나머지는 사라지는 시각으로 가려
     같은 우편을 두 번 세지 않는다. 돈이 아직 오지 않은 우편("seller_temp_invoice")은 받을 돈으로만 보여 준다. ]]
local mailbox
local function readMail()
	local b, now, here, wait, news, gold = ns.Sales(), GetServerTime(), {}, 0, 0, 0
	for i = 1, (GetInboxNumItems()) do
		local kind, name, _, bid, _, deposit, fee, _, _, _, count = GetInboxInvoiceInfo(i)
		if kind == "seller_temp_invoice" then
			wait = wait + bid - fee
		elseif kind == "seller" and name then
			local left = select(7, GetInboxHeaderInfo(i))
			here[#here + 1] = { name = name, n = count and count > 0 and count or 1, bid = bid, fee = fee, deposit = deposit, exp = now + math.floor((left or 30) * DAY) }
		end
	end
	local used = {}
	local function match(m, test)
		for _, k in ipairs(b.mail) do
			if not used[k] and k.name == m.name and k.n == m.n and k.bid == m.bid and k.fee == m.fee and k.deposit == m.deposit and test(k) then
				used[k], m.known = true, true
				return
			end
		end
	end
	for _, m in ipairs(here) do match(m, function(k) return k.inbox end) end
	for _, m in ipairs(here) do if not m.known then match(m, function(k) return math.abs(k.exp - m.exp) < 120 end) end end
	for _, k in ipairs(b.mail) do k.inbox = used[k] end
	for _, m in ipairs(here) do
		if not m.known then
			m.id, m.gold, m.inbox = idOf(m.name), m.bid - m.fee, true
			m.at = math.max(now - MAIL_LIFE, math.min(now, m.exp - MAIL_LIFE))
			b.mail[#b.mail + 1] = m
			news, gold = news + 1, gold + m.gold
			-- 돈이 온 것은 "받을 돈"에서 뺀다. 팔린 것을 알기 전에 온 우편은 다른 판매의 돈이다
			local paid, due
			for key, o in pairs(b.own) do
				local n = o.state == "sold" and o.n or o.due
				if n and o.name == m.name and m.at >= (knownOf(b, key).sold or 0) - 120 and (not paid or n == m.n) then paid, due = key, n end
			end
			if paid then
				local o, k, rest = b.own[paid], b.known[paid], due > m.n and due - m.n or nil
				k.paid = (k.paid or 0) + math.min(m.n, due)
				if o.state ~= "sold" then o.due = rest elseif rest then o.n = rest else b.own[paid] = nil end
			end
		end
	end
	for k = #b.mail, 1, -1 do if not b.mail[k].inbox and b.mail[k].at < now - MAIL_LIFE - DAY then table.remove(b.mail, k) end end
	table.sort(b.mail, function(x, y) return x.at > y.at end)
	b.wait = wait
	if news > 0 then
		ns.Print(("판매 우편 |cffffd133%d건|r, 수수료를 뺀 금액 |cffffd133%s|r. 자세한 것은 /약초 경매"):format(news, Model.Money(gold)))
	end
	ns.DrawSales()
end

-- 오늘, 최근 7일, 아직 우편으로 오지 않은 돈
function ns.Income()
	local b, now, today, week, wait = ns.Sales(), GetServerTime(), 0, 0, 0
	local t = date("*t", now)
	local dawn = now - t.hour * 3600 - t.min * 60 - t.sec
	for _, m in ipairs(b.mail) do
		if m.at >= dawn then today = today + m.gold end
		if m.at >= now - 7 * DAY then week = week + m.gold end
	end
	for _, o in pairs(b.own) do wait = wait + (o.each or 0) * (o.state == "sold" and o.n or o.due or 0) * Model.AH_KEEP end
	return today, week, math.max(wait, b.wait or 0)
end

local on = {}
f:SetScript("OnEvent", function(_, event, ...) on[event](...) end)

function on.ADDON_LOADED(name)
	if name == ADDON then
		ForeverHerbDB = ForeverHerbDB or {}
		ForeverHerbCharDB = ForeverHerbCharDB or {}
		ns.db, ns.char = ForeverHerbDB, ForeverHerbCharDB
		ns.db.minutes = ns.db.minutes or 60
		ns.db.spots = ns.db.spots or {}
		ns.char.picked = ns.char.picked or {}
		ns.char.noRecipe = ns.char.noRecipe or {}
	elseif name == "Blizzard_WorldMap" and ns.db then
		ns.InstallMap()
	end
end

function on.PLAYER_LOGIN()
	ns.faction = UnitFactionGroup("player")
	if not ns.db.mount then ns.db.mount = UnitLevel("player") >= 40 and 1.6 or 1 end
	ns.BuildWindow()
	ns.InstallMap()
	TooltipDataProcessor.AddTooltipPostCall(Enum.TooltipDataType.Item, marketLines)
	answer()
end

-- 접속하거나 지역을 옮긴 직후에는 지도 자료가 늦게 준비되기도 해 조금 뒤에 읽는다.
local function arrive()
	C_Timer.After(1, function()
		if ns.char.session then
			if not ns.zone then ns.Begin() end
		elseif ns.WindowShown() then
			ns.Prepare()
		end
	end)
end
on.PLAYER_LOGOUT = remember -- /reload 때도 불린다
function on.PLAYER_ENTERING_WORLD(login)
	-- 접속을 끊은 사이에는 신호가 오지 않는다. 그동안 팔린 것은 목록을 보고 알린다
	if login then for _, k in pairs(ns.Sales().known) do k.rang = nil end end
	arrive()
end
on.ZONE_CHANGED_NEW_AREA = arrive
function on.SKILL_LINES_CHANGED() if ns.db and ns.WindowShown and ns.WindowShown() and not ns.char.session then ns.Prepare() end end
on.LOOT_READY, on.LOOT_OPENED, on.LOOT_CLOSED = onLootOpen, onLootOpen, onLootClose
on.CHAT_MSG_LOOT = onLoot
function on.TRADE_SKILL_LIST_UPDATE() if ns.char then ns.ReadRecipes() end end
function on.UNIT_SPELLCAST_START() casting = true end
function on.UNIT_SPELLCAST_STOP() casting = false end

function on.AUCTION_HOUSE_SHOW_FORMATTED_NOTIFICATION(kind, name, auction)
	if kind == Enum.AuctionHouseNotification.AuctionSold then soldNow(auction, name)
	elseif kind == Enum.AuctionHouseNotification.AuctionExpired and auction then expired(auction) end
end
on.AUCTION_HOUSE_AUCTIONS_EXPIRED = expired
-- 신호 없이 채팅으로만 알려 줄 때를 위한 것. 둘 다 오면 한 번만 알린다
-- "%s|1이;가; 판매되었습니다"의 조사는 그대로 오기도 하고 "이"나 "가"(3바이트)로 바뀌어 오기도 한다
local function soldName(msg)
	local s = ERR_AUCTION_SOLD_S
	if not s or secret(msg) then return end
	for _, particle in ipairs { "\2", "..." } do
		local p = s:gsub("%%s", "\1"):gsub("|1[^;]*;[^;]*;", "\2"):gsub("%p", "%%%0"):gsub("\1", "(.+)"):gsub("\2", particle == "\2" and "|1[^;]*;[^;]*;" or particle)
		local name = msg:match("^" .. p .. "$")
		if name then return name end
	end
end
function on.CHAT_MSG_SYSTEM(msg)
	local name = soldName(msg)
	if name then C_Timer.After(0.5, function() if GetTime() - heard > 2 then soldNow(nil, name) end end) end
end
function on.AUCTION_HOUSE_SHOW() house = true; askOwned(1) end
function on.AUCTION_HOUSE_CLOSED() house = nil end
function on.AUCTION_HOUSE_AUCTION_CREATED() askOwned(2) end
function on.AUCTION_CANCELED(auction)
	local b = ns.Sales()
	b.own[auction], knownOf(b, auction).left = nil, 0
	askOwned(2)
	ns.DrawSales()
end
on.OWNED_AUCTIONS_UPDATED = readOwned
function on.MAIL_SHOW() mailbox = true end
function on.MAIL_CLOSED() mailbox = nil end
function on.MAIL_INBOX_UPDATE() if mailbox then readMail() end end

for event in pairs(on) do
	if event:find("^UNIT_") then f:RegisterUnitEvent(event, "player") else f:RegisterEvent(event) end
end

local wait = 0
f:SetScript("OnUpdate", function(_, dt)
	wait = wait + dt
	if wait < 0.2 then return end
	local step = wait
	wait = 0
	if ns.char then tick(step) end
end)

local commands = { ["시작"] = "Start", ["멈춤"] = "Pause", ["건너뛰기"] = "Skip", ["없음"] = "Skip", ["끝"] = "Finish", ["시세"] = "LoadPrices", ["지도"] = "TogglePins", ["경매"] = "ToggleSales" }
SLASH_FOREVERHERB1, SLASH_FOREVERHERB2 = "/약초", "/fherb"
SlashCmdList.FOREVERHERB = function(text)
	local name = commands[strtrim(text or "")]
	if name and ns[name] then ns[name]() else ns.Toggle() end
end
function ForeverHerb_Toggle() ns.Toggle() end
function ForeverHerb_Skip() ns.Skip() end
