-- 세계 지도와 미니맵에 자리와 길을 그린다. 게임 지도는 읽기만 하고, 그림은 모두 이 애드온의 프레임에 둔다.
local _, ns = ...
local Model, guide = ns.Model, ns.guide

local RING = "Interface\\AddOns\\ForeverHerb\\ring"
local NOW, THEN = { 1, 0.82, 0.2, 0.9 }, { 0.7, 0.85, 1, 0.6 } -- 지금 가는 길은 금색, 그다음 길은 옅은 하늘색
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

--[[ 세계 지도의 자리 표시. 나올 만한 자리는 종류별 색 점으로, 확인된 자리는 금색 테두리의 아이콘으로 그려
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
-- 자리 툴팁: 자리 표시에 마우스를 올리면 그 자리에서 캔 기록을 보여 준다
---------------------------------------------------------------------------

local tip = CreateFrame("GameTooltip", "ForeverHerbTooltip", UIParent, "GameTooltipTemplate")

local function ago(at)
	local m = math.max(0, math.floor((time() - at) / 60))
	return m < 1 and "방금" or m < 60 and m .. "분 전" or m < 1440 and math.floor(m / 60) .. "시간 전" or math.floor(m / 1440) .. "일 전"
end

-- near: { { 자리, 구역, 화면 거리 }, … }. 가까운 것부터 세 곳까지. 없으면 감춘다.
local function showTip(owner, anchor, near)
	if not near[1] then
		if tip.owner == owner then tip.owner = nil; tip:Hide() end
		return
	end
	table.sort(near, function(a, b) return a[3] < b[3] end)
	tip.owner = owner
	tip:SetOwner(owner, anchor)
	for k = 1, math.min(3, #near) do
		local p, zone = near[k][1], near[k][2]
		local r, c = ns.Record(p), Model.Color(zone, p.i)
		if k > 1 then tip:AddLine(" ") end
		tip:AddDoubleLine(("|T%s:16|t %s"):format(icon(p.i), ns.ITEMS[p.i].name), p.sure and "실제로 나와 있음" or
			("나올 확률 %d%%"):format(math.max(1, Model.Chance(zone, p, GetTime()) * 100 + 0.5)), c[1], c[2], c[3], 1, 0.82, 0.2)
		if r and r[1] > 0 then
			tip:AddLine(("%d번 와서 %d번 캠, 모두 %d개"):format(r[1] + r[3], r[1], r[2]), 1, 1, 1)
			tip:AddLine("마지막으로 캔 때: " .. ago(r[4]), 0.6, 0.6, 0.6)
		elseif r and r[3] > 0 then
			tip:AddLine(("%d번 왔지만 비어 있었음"):format(r[3]), 1, 1, 1)
		else
			tip:AddLine("아직 캔 기록이 없습니다", 0.6, 0.6, 0.6)
		end
	end
	tip:Show()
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
	local lines = pool(function() return o:CreateLine(nil, "BORDER") end)
	local function newRing(color)
		local t = o:CreateTexture(nil, "OVERLAY")
		t:SetTexture(RING)
		t:SetVertexColor(color[1], color[2], color[3])
		return t
	end
	local ring, ring2 = newRing(NOW), newRing(THEN)

	local shown = {} -- 지금 그려 둔 자리 { 자리, 구역 }
	local function draw(map)
		shown = {}
		local w, h = canvas:GetWidth(), canvas:GetHeight()
		local scale = canvas:GetEffectiveScale() / UIParent:GetEffectiveScale()
		pins.Reset(); lines.Reset(); ring:Hide(); ring2:Hide()
		for _, zone in ipairs(ns.db.pins and Model.Parts(map) or {}) do
			-- 채집하는 동안에는 같은 지도의 다른 구역은 감춘다
			local active = ns.char.session and ns.zone
			local hide = active and active ~= zone and active.map == map
			local set, now = hide and {} or shownSet(zone.key, zone), GetTime()
			for _, p in ipairs(zone.pins) do
				if set[p.i] and (p.sure or not p.temp) then
					pins.Get():Set(zone, p, 10 / scale, alpha(zone, p, now), p.x * w, -p.y * h, "TOPLEFT")
					shown[#shown + 1] = { p, zone }
				end
			end
			if zone == ns.zone and guide.target then
				local me, at = ns.Me(), guide.target
				local function circle(t, p, size)
					t:SetSize(size / scale, size / scale)
					t:ClearAllPoints()
					t:SetPoint("CENTER", o, "TOPLEFT", p.x * w, -p.y * h)
					t:Show()
				end
				local function route(path, first, color, thick)
					local x0, y0
					for k = first, #path do
						local x, y = Model.ToMap(map, path[k].n, path[k].w)
						if x0 then
							local l = lines.Get()
							l:SetColorTexture(unpack(color))
							l:SetThickness(thick / scale)
							l:SetStartPoint("TOPLEFT", o, x0 * w, -y0 * h)
							l:SetEndPoint("TOPLEFT", o, x * w, -y * h)
						end
						x0, y0 = x, y
					end
				end
				local after = guide.after
				if after and after.p then
					circle(ring2, after.p, 20)
					route(after.points or { at, after.p }, 1, THEN, LINE - 1)
				end
				circle(ring, at, 26)
				route(guide.follow and guide.follow.points or me and me.c == zone.cont and { me, at } or {}, guide.follow and guide.follow.at or 1, NOW, LINE)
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
		local near = {}
		if (WorldMapFrame.ScrollContainer or WorldMapFrame):IsMouseOver() then
			local cx, cy = GetCursorPosition()
			local scale, left, top = canvas:GetEffectiveScale(), canvas:GetLeft(), canvas:GetTop()
			local reach = 9 * UIParent:GetEffectiveScale()
			for _, e in ipairs(shown) do
				local dx, dy = (left + e[1].x * canvas:GetWidth()) * scale - cx, (top - e[1].y * canvas:GetHeight()) * scale - cy
				local d = math.sqrt(dx * dx + dy * dy)
				if d < reach then near[#near + 1] = { e[1], e[2], d } end
			end
		end
		showTip(o, "ANCHOR_CURSOR_RIGHT", near)
	end)
	o:SetScript("OnHide", function() showTip(o, nil, {}) end)

	local b = CreateFrame("Button", nil, WorldMapFrame, "UIPanelButtonTemplate")
	b:SetSize(110, 22)
	b:SetPoint("TOPRIGHT", WorldMapFrame.ScrollContainer or WorldMapFrame, "TOPRIGHT", -44, -6)
	b:SetFrameLevel(o:GetFrameLevel() + 50)
	b:SetText("약초 길잡이")
	b:SetScript("OnClick", function() ns.Toggle() end)

	-- 세계 지도의 자리와 길을 켜고 끈다. 처음에는 꺼져 있고, 고른 대로 기억한다. 미니맵 안내는 그대로 둔다
	local eye = CreateFrame("Button", nil, WorldMapFrame, "UIPanelButtonTemplate")
	eye:SetSize(110, 22)
	eye:SetPoint("RIGHT", b, "LEFT", -6, 0)
	eye:SetFrameLevel(b:GetFrameLevel())
	local function label() eye:SetText(ns.db.pins and "약초 표시 끄기" or "약초 표시 켜기") end
	function ns.TogglePins()
		ns.db.pins = not ns.db.pins
		label()
		ns.Changed()
	end
	eye:SetScript("OnClick", function() ns.TogglePins() end)
	label()
end

---------------------------------------------------------------------------
-- 미니맵
---------------------------------------------------------------------------

local m = CreateFrame("Frame", nil, Minimap)
m:SetAllPoints(Minimap)
m:SetFrameLevel(Minimap:GetFrameLevel() + 3)
--[[ 미니맵의 자리는 속이 빈 도넛이다. 약초 찾기로 뜬 진짜 아이콘은 게임이 이 아래에 그리므로 가운데로 들여다보인다.
     나올 만한 자리는 종류별 색, 확인된 자리는 조금 큰 금색 ]]
local DONUT, FOUND = 10, 13
local dots = pool(function()
	local t = m:CreateTexture(nil, "ARTWORK")
	t:SetTexture(RING)
	return t
end)
local trail = pool(function() return m:CreateLine(nil, "BORDER") end)
local function goalRing(color, size)
	local t = m:CreateTexture(nil, "OVERLAY")
	t:SetTexture(RING)
	t:SetVertexColor(color[1], color[2], color[3])
	t:SetSize(size, size)
	t:Hide()
	return t
end
local goal, goal2 = goalRing(NOW, 16), goalRing(THEN, 14)

local function heading()
	local f = C_CVar.GetCVar("rotateMinimap") == "1" and GetPlayerFacing() or 0
	return math.cos(f), math.sin(f)
end

local over = {} -- 지금 그려 둔 도넛 { 자리, 구역, x, y }
local function drawMinimap()
	local s, zone = ns.char and ns.char.session, ns.zone
	local me = s and s.running and zone and ns.Me()
	dots.Reset(); trail.Reset(); goal:Hide(); goal2:Hide()
	over = {}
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
		local target, after = guide.target, guide.after
		-- 도넛 안의 진짜 아이콘을 덮지 않도록 자리 둘레에는 선을 긋지 않는다
		local holes = {}
		for _, p in ipairs({ target, target and after and after.p }) do holes[#holes + 1] = { at(p) } end
		local HOLE = DONUT / 2 / half
		local function line(x0, y0, ax, ay, t1, t2, color, thick, k)
			for i = k, #holes do
				local hx, hy = x0 - holes[i][1], y0 - holes[i][2]
				local A, B, C = ax * ax + ay * ay, hx * ax + hy * ay, hx * hx + hy * hy - HOLE * HOLE
				local D = B * B - A * C
				if D > 0 then
					local root = math.sqrt(D)
					local h1, h2 = (-B - root) / A, (-B + root) / A
					if h1 < t2 and h2 > t1 then
						if h1 > t1 then line(x0, y0, ax, ay, t1, h1, color, thick, i + 1) end
						if h2 < t2 then line(x0, y0, ax, ay, h2, t2, color, thick, i + 1) end
						return
					end
				end
			end
			local l = trail.Get()
			l:SetColorTexture(unpack(color))
			l:SetThickness(thick)
			l:SetStartPoint("CENTER", m, (x0 + ax * t1) * half, (y0 + ay * t1) * half)
			l:SetEndPoint("CENTER", m, (x0 + ax * t2) * half, (y0 + ay * t2) * half)
		end
		-- 길에서 미니맵 원 안에 드는 부분만 그린다. (x0, y0)은 출발점
		local function route(x0, y0, path, first, color, thick)
			for k = first, #path do
				local x, y = at(path[k])
				local ax, ay = x - x0, y - y0
				local A, B, C = ax * ax + ay * ay, x0 * ax + y0 * ay, x0 * x0 + y0 * y0 - EDGE * EDGE
				local D = B * B - A * C
				if A > 0 and D > 0 then
					-- 선분이 원 안에 있는 구간 t1..t2
					local root = math.sqrt(D)
					local t1, t2 = math.max(0, (-B - root) / A), math.min(1, (-B + root) / A)
					if t1 < t2 then line(x0, y0, ax, ay, t1, t2, color, thick, 1) end
				end
				x0, y0 = x, y
			end
		end
		if target and after and after.p then
			local path = after.points or { target, after.p }
			local x, y = at(path[1])
			route(x, y, path, 2, THEN, 1.5)
		end
		if target then
			local follow = guide.follow
			route(0, 0, follow and follow.points or { target }, follow and follow.at + 1 or 1, NOW, 2)
		end
		-- 확인된 자리와 안내하는 자리를 먼저 놓고, 이미 놓은 도넛과 거의 겹치는 예상 자리는 생략한다
		local placed = {}
		local function donut(p, always)
			local x, y = spot(p)
			if not x then return end
			for _, q in ipairs(always and {} or placed) do
				if (q[1] - x) ^ 2 + (q[2] - y) ^ 2 < 16 then return end
			end
			placed[#placed + 1] = { x, y }
			over[#over + 1] = { p, zone, x, y }
			local t, c, size = dots.Get(), p.sure and NOW or Model.Color(zone, p.i), p.sure and FOUND or DONUT
			t:SetVertexColor(c[1], c[2], c[3])
			t:SetSize(size, size)
			t:SetAlpha(0.9 * alpha(zone, p, now))
			t:ClearAllPoints()
			t:SetPoint("CENTER", m, "CENTER", x, y)
		end
		local rest, second = {}, target and after and after.p
		if target then donut(target, true) end
		if second then donut(second, true) end
		for _, p in ipairs(zone.pins) do
			if s.set[p.i] and (p.sure or not p.temp) and p ~= target and p ~= second and math.abs(p.n - me.n) < r and math.abs(p.w - me.w) < r then
				if p.sure then donut(p, true) else rest[#rest + 1] = p end
			end
		end
		for _, p in ipairs(rest) do donut(p) end
		local function circle(t, p, clamp)
			local x, y = spot(p, clamp)
			if not x then return end
			t:ClearAllPoints()
			t:SetPoint("CENTER", m, "CENTER", x, y)
			t:Show()
		end
		if target then circle(goal, target, true) end
		if target and after and after.p then circle(goal2, after.p) end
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

-- 미니맵의 도넛 위에 마우스가 있으면 그 자리의 기록. 게임의 툴팁은 마우스 옆에 뜨므로 이것은 미니맵 왼쪽에 띄운다.
local function hoverMinimap()
	local near = {}
	if #over > 0 and Minimap:IsMouseOver() then
		local cx, cy = GetCursorPosition()
		local mx, my = Minimap:GetCenter()
		local scale = Minimap:GetEffectiveScale()
		for _, e in ipairs(over) do
			local dx, dy = cx / scale - mx - e[3], cy / scale - my - e[4]
			local d = math.sqrt(dx * dx + dy * dy)
			if d < 8 then near[#near + 1] = { e[1], e[2], d } end
		end
	end
	showTip(m, "ANCHOR_LEFT", near)
end

m:SetScript("OnHide", function() showTip(m, nil, {}) end)
local wait, slow = 0, 0
m:SetScript("OnUpdate", function(_, dt)
	wait, slow = wait + dt, slow + dt
	if wait < 0.05 then return end
	wait = 0
	drawMinimap()
	hoverMinimap()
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
