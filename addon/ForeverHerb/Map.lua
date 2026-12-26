-- 세계 지도와 미니맵에 자리와 길을 그린다. 게임 지도는 읽기만 하고, 그림은 모두 이 애드온의 프레임에 둔다.
local _, ns = ...
local Model, guide = ns.Model, ns.guide

local RING = "Interface\\AddOns\\ForeverHerb\\ring"
local PIN, LINE = 13, 3 -- 화면에서 보이는 크기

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

	local pins = pool(function() local t = o:CreateTexture(nil, "ARTWORK"); t:SetTexCoord(0.08, 0.92, 0.08, 0.92); return t end)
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
				if set[p.i] then
					local t = pins.Get()
					t:SetTexture(icon(p.i))
					t:SetSize(PIN / scale, PIN / scale)
					t:ClearAllPoints()
					t:SetPoint("CENTER", o, "TOPLEFT", p.x * w, -p.y * h)
					t:SetAlpha(alpha(zone, p, now))
				end
			end
			if zone == ns.zone and guide.target then
				local me, at = ns.Me(), guide.target
				ring:SetSize(PIN * 2 / scale, PIN * 2 / scale)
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
local dots = pool(function() local t = m:CreateTexture(nil, "ARTWORK"); t:SetTexCoord(0.08, 0.92, 0.08, 0.92); return t end)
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
	dots.Reset(); goal:Hide()
	if me and me.c == zone.cont then
		local r, half, now = C_Minimap.GetViewRadius(), Minimap:GetWidth() / 2, GetTime()
		local c, n = heading()
		local function place(t, p, clamp)
			local dn, dw = p.n - me.n, p.w - me.w
			local x, y = (dn * n - dw * c) / r, (dn * c + dw * n) / r
			local d = math.sqrt(x * x + y * y)
			if d > 0.92 then
				if not clamp then return false end
				x, y = x / d * 0.92, y / d * 0.92
			end
			t:ClearAllPoints()
			t:SetPoint("CENTER", m, "CENTER", x * half, y * half)
			return true
		end
		for _, p in ipairs(zone.pins) do
			if s.set[p.i] and math.abs(p.n - me.n) < r and math.abs(p.w - me.w) < r then
				local t = dots.Get()
				if place(t, p) then
					t:SetTexture(icon(p.i))
					t:SetSize(9, 9)
					t:SetAlpha(0.75 * alpha(zone, p, now))
				else
					t:SetAlpha(0)
				end
			end
		end
		if guide.target then place(goal, guide.target, true); goal:Show() end
	end
	dots.Trim()
end

--[[ 약초 찾기로 미니맵에 뜬 점은 게임이 애드온에 알려 주지 않는다. 대신 점에 마우스를 올리면 나오는 이름을 읽고,
     마우스 위치로 어디쯤인지 계산해 가장 가까운 자리에 "확인됨"을 표시한다. ]]
local function readMinimap()
	local s = ns.char and ns.char.session
	if not s or not s.running or not Minimap:IsMouseOver() or not GameTooltip:IsShown() then return end
	local found
	for k = 1, math.min(GameTooltip:NumLines() or 0, 8) do
		local line = _G["GameTooltipTextLeft" .. k]
		local text = line and line:GetText()
		if text and not ns.Secret(text) then
			-- 겹친 점들은 한 줄에 줄바꿈으로 이어져 나온다
			for one in text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gmatch("[^\n]+") do
				for i, h in ipairs(ns.ITEMS) do
					-- 광맥은 "작은 토륨 광맥"처럼 뜨고, 은엽수는 아이템 이름(은엽수잎)보다 짧게 뜬다
					local name = h.kind == "ore" and h.name:gsub(" 광석$", "") .. " 광맥" or h.name
					if s.set[i] and (one:find(name, 1, true) or #one >= 6 and name:find(one, 1, true)) then found = found or i end
				end
			end
		end
	end
	local me = found and ns.Me()
	if not me then return end
	local cx, cy = GetCursorPosition()
	local mx, my = Minimap:GetCenter()
	local scale, half, r = Minimap:GetEffectiveScale(), Minimap:GetWidth() / 2, C_Minimap.GetViewRadius()
	local x, y = (cx / scale - mx) / half * r, (cy / scale - my) / half * r
	local c, n = heading()
	ns.Spotted(found, { n = me.n + y * c + x * n, w = me.w + y * n - x * c, c = me.c })
end

local wait, slow = 0, 0
m:SetScript("OnUpdate", function(_, dt)
	wait, slow = wait + dt, slow + dt
	if wait >= 0.05 then wait = 0; drawMinimap() end
	if slow >= 0.25 then slow = 0; readMinimap() end
end)
