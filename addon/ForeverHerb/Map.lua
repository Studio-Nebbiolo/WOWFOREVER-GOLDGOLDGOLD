-- 세계 지도와 미니맵에 자리와 길을 그린다. 게임 지도는 읽기만 하고, 그림은 모두 이 애드온의 프레임에 둔다.
local _, ns = ...
local Model, guide = ns.Model, ns.guide

local RING = "Interface\\AddOns\\ForeverHerb\\ring"
local LINE = 3 -- 화면에서 보이는 굵기
local DISC = "Interface\\CharacterFrame\\TempPortraitAlphaMask" -- 게임에 있는 둥근 그림
ns.DISC = DISC

local function icon(i) return C_Item.GetItemIconByID(ns.ITEMS[i].id) or 134400 end

local function pool(make)
	local list, used = {}, 0
	return {
		Reset = function() used = 0 end,
		Get = function() used = used + 1; list[used] = list[used] or make(); list[used]:Show(); return list[used] end,
		Trim = function() for k = used + 1, #list do list[k]:Hide() end end,
	}
end

-- 안 들른 자리는 또렷하게, 방금 비운 자리는 흐리게
local function alpha(zone, p, now)
	if p.sure or not p.seen then return 1 end
	return 0.2 + 0.8 * math.min(1, (now - p.seen) / ns.ITEMS[p.i].respawn)
end

--[[ 자리 표시. 나올 만한 자리는 종류별 색 점으로, 확인된 자리는 금색 테두리의 아이콘으로 그려
     게임이 미니맵에 띄우는 실제 약초와 헷갈리지 않게 한다. size는 점의 지름 ]]
local function marker(parent)
	local back, front = parent:CreateTexture(nil, "ARTWORK", nil, 1), parent:CreateTexture(nil, "ARTWORK", nil, 2)
	local m = {}
	function m:Show() back:Show(); front:Show() end
	function m:Hide() back:Hide(); front:Hide() end
	function m:Set(zone, p, size, alpha, x, y, from)
		if p.sure then
			size = size * 1.9
			back:SetTexture("Interface\\Buttons\\WHITE8X8")
			back:SetVertexColor(1, 0.82, 0.2)
			front:SetTexture(icon(p.i))
			front:SetVertexColor(1, 1, 1)
			front:SetTexCoord(0.08, 0.92, 0.08, 0.92)
			front:SetSize(size * 0.8, size * 0.8)
		else
			back:SetTexture(DISC)
			back:SetVertexColor(0, 0, 0)
			front:SetTexture(DISC)
			front:SetVertexColor(unpack(Model.Color(zone, p.i)))
			front:SetTexCoord(0, 1, 0, 1)
			front:SetSize(size * 0.7, size * 0.7)
		end
		back:SetSize(size, size)
		for _, t in ipairs({ back, front }) do
			t:SetAlpha(alpha)
			t:ClearAllPoints()
			t:SetPoint("CENTER", parent, from, x, y)
		end
	end
	return m
end

-- 이 지역에서 보여 줄 종류: 채집 중이거나 준비 중인 지역이면 고른 것, 아니면 추천
local advice = {}
local function shownSet(map, zone)
	local s, d = ns.char.session, ns.draft
	if s and s.map == map then return s.set end
	if d and d.map == map then return d.set end
	local skill = ns.Skill()
	local key = map .. ":" .. (skill.herb or 0) .. ":" .. (skill.ore or 0)
	advice[key] = advice[key] or Model.Recommend(zone, skill, ns.Options())
	return advice[key]
end

---------------------------------------------------------------------------
-- 세계 지도
---------------------------------------------------------------------------

function ns.InstallMap()
	if ns.overlay or not WorldMapFrame or not WorldMapFrame.GetCanvas then return end
	local canvas = WorldMapFrame:GetCanvas()
	local o = CreateFrame("Frame", nil, canvas)
	ns.overlay = o
	o:SetAllPoints(canvas)
	local levels = WorldMapFrame.GetPinFrameLevelsManager and WorldMapFrame:GetPinFrameLevelsManager()
	o:SetFrameLevel(levels and levels.GetValidFrameLevel and levels:GetValidFrameLevel("PIN_FRAME_LEVEL_AREA_POI") or canvas:GetFrameLevel() + 10)

	local pins = pool(function() return marker(o) end)
	local lines = pool(function() local l = o:CreateLine(nil, "BORDER"); l:SetColorTexture(1, 0.82, 0.2, 0.9); return l end)
	local ring = o:CreateTexture(nil, "OVERLAY")
	ring:SetTexture(RING)
	ring:SetVertexColor(1, 0.82, 0.2)

	local function draw(map)
		local zone = ns.db.pins ~= false and Model.Zone(map)
		local w, h = canvas:GetWidth(), canvas:GetHeight()
		local scale = canvas:GetEffectiveScale() / UIParent:GetEffectiveScale()
		pins.Reset(); lines.Reset(); ring:Hide()
		if zone then
			local set, now = shownSet(map, zone), GetTime()
			for _, p in ipairs(zone.pins) do
				if set[p.i] and (p.sure or not p.temp) then
					pins.Get():Set(zone, p, 10 / scale, alpha(zone, p, now), p.x * w, -p.y * h, "TOPLEFT")
				end
			end
			if zone == ns.zone and guide.target then
				local me, at = ns.Me(), guide.target
				ring:SetSize(26 / scale, 26 / scale)
				ring:ClearAllPoints()
				ring:SetPoint("CENTER", o, "TOPLEFT", at.x * w, -at.y * h)
				ring:Show()
				local path = guide.follow and guide.follow.points or me and me.c == zone.cont and { me, at } or {}
				local x0, y0
				for k = guide.follow and guide.follow.at or 1, #path do
					local x, y = Model.ToMap(map, path[k].n, path[k].w)
					if x0 then
						local l = lines.Get()
						l:SetThickness(LINE / scale)
						l:SetStartPoint("TOPLEFT", o, x0 * w, -y0 * h)
						l:SetEndPoint("TOPLEFT", o, x * w, -y * h)
					end
					x0, y0 = x, y
				end
			end
		end
		pins.Trim(); lines.Trim()
	end

	local wait, last = 0, nil
	o:SetScript("OnUpdate", function(_, dt)
		wait = wait + dt
		if wait < 0.1 then return end
		wait = 0
		local map = WorldMapFrame:GetMapID()
		if not map then return end
		-- 지도, 확대, 길이 바뀌었을 때와 1초마다(흐림 정도) 다시 그린다
		local key = table.concat({ map, canvas:GetWidth(), canvas:GetEffectiveScale(), guide.version or 0, ns.revision or 0, math.floor(GetTime()) }, ":")
		if key ~= last then last = key; draw(map) end
	end)

	local b = CreateFrame("Button", nil, WorldMapFrame, "UIPanelButtonTemplate")
	b:SetSize(110, 22)
	b:SetPoint("TOPRIGHT", WorldMapFrame.ScrollContainer or WorldMapFrame, "TOPRIGHT", -44, -6)
	b:SetFrameLevel(o:GetFrameLevel() + 50)
	b:SetText("약초 길잡이")
	b:SetScript("OnClick", function() ns.Toggle() end)
end

---------------------------------------------------------------------------
-- 미니맵
---------------------------------------------------------------------------

local m = CreateFrame("Frame", nil, Minimap)
m:SetAllPoints(Minimap)
m:SetFrameLevel(Minimap:GetFrameLevel() + 3)
local dots = pool(function() return marker(m) end)
local trail = pool(function() local l = m:CreateLine(nil, "BORDER"); l:SetColorTexture(1, 0.82, 0.2, 0.9); l:SetThickness(2); return l end)
local goal = m:CreateTexture(nil, "OVERLAY")
goal:SetTexture(RING)
goal:SetVertexColor(1, 0.82, 0.2)
goal:SetSize(20, 20)
goal:Hide()

local function heading()
	local f = C_CVar.GetCVar("rotateMinimap") == "1" and GetPlayerFacing() or 0
	return math.cos(f), math.sin(f)
end

local function drawMinimap()
	local s, zone = ns.char and ns.char.session, ns.zone
	local me = s and s.running and zone and ns.Me()
	dots.Reset(); trail.Reset(); goal:Hide()
	if me and me.c == zone.cont then
		local r, half, now = C_Minimap.GetViewRadius(), Minimap:GetWidth() / 2, GetTime()
		local c, n = heading()
		-- 미니맵 가운데가 (0, 0), 테두리가 거리 1인 자리
		local function at(p)
			local dn, dw = p.n - me.n, p.w - me.w
			return (dn * n - dw * c) / r, (dn * c + dw * n) / r
		end
		local EDGE = 0.92
		-- 화면 위치. 테두리 밖이면 clamp일 때만 가장자리로 당겨 돌려준다
		local function spot(p, clamp)
			local x, y = at(p)
			local d = math.sqrt(x * x + y * y)
			if d > EDGE then
				if not clamp then return nil end
				x, y = x / d * EDGE, y / d * EDGE
			end
			return x * half, y * half
		end
		-- 나에게서 다음 자리까지의 길. 테두리를 벗어나는 데서 끊는다
		if guide.target then
			local path, x0, y0 = guide.follow and guide.follow.points or { me, guide.target }, 0, 0
			for k = guide.follow and guide.follow.at + 1 or 2, #path do
				local x, y = at(path[k])
				local out = x * x + y * y > EDGE * EDGE
				if out then
					-- 선분이 테두리 원과 만나는 점
					local ax, ay = x - x0, y - y0
					local A, B, C = ax * ax + ay * ay, x0 * ax + y0 * ay, x0 * x0 + y0 * y0 - EDGE * EDGE
					local t = (-B + math.sqrt(math.max(0, B * B - A * C))) / A
					x, y = x0 + ax * t, y0 + ay * t
				end
				local l = trail.Get()
				l:SetStartPoint("CENTER", m, x0 * half, y0 * half)
				l:SetEndPoint("CENTER", m, x * half, y * half)
				x0, y0 = x, y
				if out then break end
			end
		end
		for _, p in ipairs(zone.pins) do
			if s.set[p.i] and (p.sure or not p.temp) and math.abs(p.n - me.n) < r and math.abs(p.w - me.w) < r then
				local x, y = spot(p)
				if x then dots.Get():Set(zone, p, 7, 0.9 * alpha(zone, p, now), x, y, "CENTER") end
			end
		end
		if guide.target then
			local x, y = spot(guide.target, true)
			goal:ClearAllPoints()
			goal:SetPoint("CENTER", m, "CENTER", x, y)
			goal:Show()
		end
	end
	dots.Trim(); trail.Trim()
end

--[[ 약초 찾기로 미니맵에 뜬 점은 게임이 애드온에 알려 주지 않는다. 대신 마우스가 가리키는 것의 이름은 읽을 수 있으므로,
     미니맵의 점이나 눈앞의 약초를 마우스로 스치면 그 자리를 "확인됨"으로 표시한다. ]]
local function namesIn(data, set)
	local found = {}
	for _, line in ipairs(data and data.lines or {}) do
		local text = line.leftText
		if text and not ns.Secret(text) then
			-- 겹친 점들은 한 줄에 줄바꿈으로 이어져 나온다
			for one in text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|cn[^:]*:", ""):gsub("|r", ""):gmatch("[^\n]+") do
				for i, h in ipairs(ns.ITEMS) do
					-- 광맥은 "작은 토륨 광맥"처럼 뜨고, 은엽수는 아이템 이름(은엽수잎)보다 짧게 뜬다
					local name = h.kind == "ore" and h.name:gsub(" 광석$", "") .. " 광맥" or h.name
					if set[i] and (one:find(name, 1, true) or #one >= 6 and name:find(one, 1, true)) then found[#found + 1] = i end
				end
			end
		end
	end
	return found
end

local function lookAtMinimap(set, me)
	local found = namesIn(C_TooltipInfo.GetMinimapMouseover(), set)
	if not found[1] then return end
	local cx, cy = GetCursorPosition()
	local mx, my = Minimap:GetCenter()
	local scale, half, r = Minimap:GetEffectiveScale(), Minimap:GetWidth() / 2, C_Minimap.GetViewRadius()
	local x, y = (cx / scale - mx) / half * r, (cy / scale - my) / half * r
	local c, n = heading()
	for _, i in ipairs(found) do ns.Spotted(i, { n = me.n + y * c + x * n, w = me.w + y * n - x * c, c = me.c }) end
end

-- 눈앞의 약초는 정확한 거리를 모르므로 내 근처의 아는 자리에만 맞춘다.
local function lookAtWorld(set, me)
	local data = C_TooltipInfo.GetWorldCursor()
	if data and data.type == Enum.TooltipDataType.Object then
		for _, i in ipairs(namesIn(data, set)) do ns.Spotted(i, me, true) end
	end
end

local wait, slow = 0, 0
m:SetScript("OnUpdate", function(_, dt)
	wait, slow = wait + dt, slow + dt
	if wait < 0.05 then return end
	wait = 0
	drawMinimap()
	local s = ns.char and ns.char.session
	if not s or not s.running or not ns.zone then return end
	-- 미니맵은 마우스로 쓱 훑어도 놓치지 않게 자주 본다
	if Minimap:IsMouseOver() then
		local me = ns.Me()
		if me then lookAtMinimap(s.set, me) end
	elseif slow >= 0.25 then
		slow = 0
		local me = ns.Me()
		if me then lookAtWorld(s.set, me) end
	end
end)
