-- 채집 준비·진행 창과 길 안내 화살표
local _, ns = ...
local Model, guide = ns.Model, ns.guide

local WIDTH = 286
local GOLD, GRAY, GREEN, WHITE = { 1, 0.82, 0.2 }, { 0.62, 0.62, 0.62 }, { 0.5, 0.85, 0.36 }, { 1, 1, 1 }
local MOUNTS = { { 1, "도보" }, { 1.6, "탈것 60%" }, { 2, "탈것 100%" } }
local MINUTES = { 30, 60, 90, 120 }

local win, arrow
local rows = {}

local function text(parent, font, color)
	local t = parent:CreateFontString(nil, "OVERLAY", font or "GameFontHighlightSmall")
	if color then t:SetTextColor(unpack(color)) end
	t:SetJustifyH("LEFT")
	t:SetWordWrap(false)
	return t
end

local function button(parent, label, width, click)
	local b = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
	b:SetSize(width, 22)
	b:SetText(label)
	b:SetScript("OnClick", click)
	return b
end

local function movable(f, key, x, y)
	f:SetMovable(true)
	f:EnableMouse(true)
	f:SetClampedToScreen(true)
	f:RegisterForDrag("LeftButton")
	f:SetScript("OnDragStart", f.StartMoving)
	f:SetScript("OnDragStop", function(self)
		self:StopMovingOrSizing()
		local point, _, rel, px, py = self:GetPoint(1)
		ns.db[key] = { point, rel, px, py }
	end)
	local p = ns.db[key]
	if p then f:SetPoint(p[1], UIParent, p[2], p[3], p[4]) else f:SetPoint("CENTER", UIParent, "CENTER", x, y) end
end

-- 목록에서 다음 값으로 넘어간다
local function cycle(list, now)
	for k, v in ipairs(list) do
		if (type(v) == "table" and v[1] or v) == now then return list[k % #list + 1] end
	end
	return list[1]
end

local function row(k)
	if rows[k] then return rows[k] end
	local r = CreateFrame("Frame", nil, win)
	r:SetSize(WIDTH - 24, 20)
	r.check = CreateFrame("CheckButton", nil, r, "UICheckButtonTemplate")
	r.check:SetSize(20, 20)
	r.check:SetPoint("LEFT", -2, 0)
	r.check:SetScript("OnClick", function(self) ns.Pick(r.i, self:GetChecked()) end)
	r.icon = r:CreateTexture(nil, "ARTWORK")
	r.icon:SetSize(16, 16)
	r.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
	r.dot = r:CreateTexture(nil, "ARTWORK")
	r.dot:SetTexture(ns.DISC)
	r.dot:SetSize(8, 8)
	r.dot:SetPoint("LEFT", r.icon, "RIGHT", 5, 0)
	r.name = text(r)
	r.name:SetPoint("LEFT", r.icon, "RIGHT", 18, 0)
	r.value = text(r)
	r.value:SetPoint("RIGHT", 0, 0)
	r.value:SetJustifyH("RIGHT")
	r.name:SetPoint("RIGHT", r.value, "LEFT", -4, 0)
	rows[k] = r
	return r
end

-- dot은 지도에 찍히는 점 색. 지도에 없는 것은 비운다
local function fill(k, y, id, name, value, color, dot, check)
	local r = row(k)
	r:ClearAllPoints()
	r:SetPoint("TOPLEFT", 12, y)
	r.check:SetShown(check ~= nil)
	if check ~= nil then r.check:SetChecked(check) end
	r.icon:ClearAllPoints()
	r.icon:SetPoint("LEFT", check ~= nil and 20 or 0, 0)
	r.icon:SetTexture(C_Item.GetItemIconByID(id) or 134400)
	r.dot:SetShown(dot ~= nil)
	if dot then r.dot:SetVertexColor(unpack(dot)) end
	r.name:SetText(name)
	r.value:SetText(value)
	r.name:SetTextColor(unpack(color))
	r.value:SetTextColor(unpack(color))
	r:Show()
	return y - 20
end

local function byValue(set)
	local list = {}
	for i in pairs(set) do list[#list + 1] = i end
	table.sort(list, function(a, b)
		local x, y = Model.NodeValue(a), Model.NodeValue(b)
		if x ~= y then return x > y end
		return a < b
	end)
	return list
end

local function clock(sec) return ("%d:%02d"):format(math.floor(sec / 60), math.floor(sec % 60)) end

-- 준비 화면
local function drawDraft()
	local d, y = ns.draft, -58
	win.bar:Hide()
	win.pause:Hide(); win.skip:Hide(); win.finish:Hide()
	win.start:SetShown(d ~= nil); win.advise:SetShown(d ~= nil); win.minutes:SetShown(d ~= nil); win.mount:SetShown(d ~= nil)
	if not d then
		win.head:SetText("채집 준비")
		win.sub:SetText("이 지역에는 채집 자리 자료가 없습니다.")
		win.note:SetText("약초나 광석이 나는 야외 지역으로 가면 목록이 뜹니다.")
		return 0, y
	end
	win.head:SetText(d.zone.name)
	win.sub:SetText(d.skill.guess and "배운 채집 기술이 없어 약초 300 기준으로 보여 줍니다" or
		(d.skill.herb and "약초채집 " .. d.skill.herb or "") .. (d.skill.herb and d.skill.ore and " · " or "") .. (d.skill.ore and "채광 " .. d.skill.ore or ""))
	local n = 0
	local all = {}
	for i in pairs(d.zone.up) do if Model.Can(i, d.skill) then all[i] = true end end
	for _, i in ipairs(byValue(all)) do
		local h, on = ns.ITEMS[i], d.set[i] or false
		local per = on and d.est and d.est.per[i]
		n = n + 1
		y = fill(n, y, h.id, h.name .. (h.water and " (물속)" or ""), (per and ("시간당 %d개 · "):format(per * h.per + 0.5) or "") .. Model.Money(Model.Price(h.id) or 0), on and WHITE or GRAY, on and Model.Color(d.zone, i) or nil, on)
	end
	local hours = ns.db.minutes / 60
	win.minutes:SetText(ns.db.minutes .. "분")
	for _, m in ipairs(MOUNTS) do if m[1] == ns.db.mount then win.mount:SetText(m[2]) end end
	local ready = d.est and next(d.set)
	win.start:SetEnabled(ready and true or false)
	win.note:SetText(n == 0 and "숙련도에 맞는 것이 이 지역에 없습니다." or not next(d.set) and "캘 것을 하나 이상 고르세요."
		or not d.est and "계산하는 중…" or ("%d분 예상 |cffffd133%s|r"):format(ns.db.minutes, Model.Money(d.est.gold * hours)))
	return n, y
end

-- 진행 화면
local function drawSession()
	local s, zone, y = ns.char.session, Model.Zone(ns.char.session.map), -76
	win.start:Hide(); win.advise:Hide(); win.minutes:Hide(); win.mount:Hide()
	win.pause:Show(); win.skip:Show(); win.finish:Show(); win.bar:Show()
	win.pause:SetText(s.done and "30분 더" or s.running and "멈춤" or "계속")
	win.skip:SetEnabled(s.running and guide.target ~= nil)
	win.head:SetText("채집: " .. ns.ZONES[s.map].name)
	local n, done, listed = 0, 0, {}
	local list = byValue(s.goals)
	for _, i in ipairs(list) do
		local h, want = ns.ITEMS[i], s.goals[i]
		local got = s.counts[h.id] or 0
		listed[h.id] = true
		if got >= want then done = done + 1 end
		n = n + 1
		y = fill(n, y, h.id, h.name, ("%d / %d"):format(got, want), got >= want and GREEN or WHITE, zone and Model.Color(zone, i))
	end
	-- 목표에 없던 덤(희귀 재료, 보석, 고르지 않은 약초)
	local extra = {}
	for id, got in pairs(s.counts) do if not listed[id] then extra[#extra + 1] = { id, got } end end
	table.sort(extra, function(a, b) return (Model.Price(a[1]) or 0) * a[2] > (Model.Price(b[1]) or 0) * b[2] end)
	for _, e in ipairs(extra) do
		n = n + 1
		y = fill(n, y, e[1], "+ " .. (ns.NAMES[e[1]] or "?"), e[2] .. "개", GOLD)
	end
	win.done = ("목표 %d/%d"):format(done, #list)
	return n, y
end

-- 1초마다 바뀌는 글자
local function drawClock()
	local s = ns.char.session
	if not s then return end
	local earned = ns.Earned()
	win.sub:SetText(("%s / %s  ·  %s%s"):format(clock(s.elapsed), clock(s.seconds), win.done or "", s.done and "  ·  끝" or not s.running and "  ·  멈춤" or ""))
	win.bar:SetValue(s.elapsed / s.seconds)
	local lines = { ("번 금액 |cffffd133%s|r / 목표 %s"):format(Model.Money(earned), Model.Money(s.goalGold)) }
	-- 처음 몇 분은 속도가 크게 흔들리므로 3분부터 보여 준다
	if s.elapsed >= 180 then
		local pace, want = earned / s.elapsed * 3600, s.goalGold / s.seconds * 3600
		lines[#lines + 1] = ("지금 속도 |cff%s시간당 %s|r (예상의 %d%%)"):format(pace >= want and "80d95c" or "ff9a5c", Model.Money(pace), want > 0 and pace / want * 100 or 0)
	end
	win.note:SetText(table.concat(lines, "\n"))
end

function ns.Refresh()
	if not win or not win:IsShown() then return end
	local n, y = (ns.char.session and drawSession or drawDraft)()
	for k = n + 1, #rows do rows[k]:Hide() end
	win.note:ClearAllPoints()
	win.note:SetPoint("TOPLEFT", 12, y - 6)
	drawClock()
	win.legend:ClearAllPoints()
	win.legend:SetPoint("BOTTOMLEFT", 12, ns.char.session and 40 or 66)
	win.legend:SetShown(n > 0)
	win:SetHeight(-y + (ns.char.session and 96 or 106))
end

function ns.Changed()
	ns.revision = (ns.revision or 0) + 1
	ns.Refresh()
end

function ns.WindowShown() return win and win:IsShown() end

function ns.Toggle()
	if not win then return end
	win:SetShown(not win:IsShown())
	ns.db.shown = win:IsShown()
	if win:IsShown() then if ns.char.session then ns.Refresh() else ns.Prepare() end end
end

---------------------------------------------------------------------------
-- 화살표
---------------------------------------------------------------------------

local function drawArrow()
	local s, p = ns.char.session, guide.target
	if not s or not s.running then return arrow:Hide() end
	arrow:Show()
	if guide.state or not p then
		arrow.pic:Hide(); arrow.icon:Hide()
		arrow.name:SetText(guide.state or "다음 자리를 찾는 중…")
		arrow.info:SetText("")
		return
	end
	local me, facing = ns.Me(), GetPlayerFacing()
	local aim = guide.aim or p
	arrow.icon:Show()
	arrow.icon:SetTexture(C_Item.GetItemIconByID(ns.ITEMS[p.i].id) or 134400)
	if me and facing and not ns.Secret(facing) and not guide.near then
		local turn = math.atan2(aim.w - me.w, aim.n - me.n) - facing
		local off = math.abs((turn + math.pi) % (2 * math.pi) - math.pi) / math.pi -- 0 정면, 1 뒤
		arrow.pic:Show()
		arrow.pic:SetRotation(turn)
		arrow.pic:SetVertexColor(math.min(1, 0.45 + off * 1.4), math.max(0.35, 0.9 - off * 0.6), 0.3)
	else
		arrow.pic:Hide()
	end
	arrow.name:SetText(ns.ITEMS[p.i].name .. (guide.near and " — 이 근처입니다" or ""))
	local chance = p.sure and "|cff80d95c실제로 나와 있음|r" or ("나올 확률 %d%%"):format(math.max(1, Model.Chance(ns.zone, p, GetTime()) * 100 + 0.5))
	arrow.info:SetText(("%dm · %s\n%s"):format(guide.left or Model.Dist(me or p, p), chance,
		guide.hostile and "|cffff6650상대 진영 마을을 지납니다|r" or guide.follow and "|cff9a9a9a지형을 따라가는 길|r" or "|cff9a9a9a직선 방향|r"))
end

---------------------------------------------------------------------------
-- 만들기
---------------------------------------------------------------------------

function ns.BuildWindow()
	win = CreateFrame("Frame", "ForeverHerbWindow", UIParent, "BackdropTemplate")
	win:SetSize(WIDTH, 200)
	win:SetBackdrop({ bgFile = "Interface\\Buttons\\WHITE8X8", edgeFile = "Interface\\Buttons\\WHITE8X8", edgeSize = 1 })
	win:SetBackdropColor(0.05, 0.05, 0.06, 0.9)
	win:SetBackdropBorderColor(0.45, 0.37, 0.16, 1)
	movable(win, "windowAt", 420, 120)
	win.head = text(win, "GameFontNormal")
	win.head:SetPoint("TOPLEFT", 12, -12)
	win.sub = text(win, nil, GRAY)
	win.sub:SetPoint("TOPLEFT", 12, -34)
	win.sub:SetPoint("RIGHT", -12, 0)
	local x = CreateFrame("Button", nil, win, "UIPanelCloseButton")
	x:SetPoint("TOPRIGHT", 2, 2)
	x:SetScript("OnClick", function() ns.Toggle() end)

	win.bar = CreateFrame("StatusBar", nil, win)
	win.bar:SetSize(WIDTH - 24, 6)
	win.bar:SetPoint("TOPLEFT", 12, -56)
	win.bar:SetStatusBarTexture("Interface\\Buttons\\WHITE8X8")
	win.bar:SetStatusBarColor(unpack(GOLD))
	win.bar:SetMinMaxValues(0, 1)
	local back = win.bar:CreateTexture(nil, "BACKGROUND")
	back:SetAllPoints()
	back:SetColorTexture(1, 1, 1, 0.12)

	win.note = text(win)
	win.note:SetWordWrap(true)
	win.note:SetWidth(WIDTH - 24)
	win.note:SetSpacing(3)
	win.legend = text(win, nil, GRAY)
	win.legend:SetText("색 점: 나올 만한 자리  ·  아이콘: 실제로 나온 자리")

	win.minutes = button(win, "", 62, function() ns.db.minutes = cycle(MINUTES, ns.db.minutes); ns.Changed() end)
	win.mount = button(win, "", 92, function() ns.db.mount = cycle(MOUNTS, ns.db.mount)[1]; ns.Reckon() end)
	win.advise = button(win, "추천대로", 92, function() ns.Advise() end)
	win.start = button(win, "채집 시작", WIDTH - 24, function() ns.Start() end)
	win.start:SetPoint("BOTTOMLEFT", 12, 10)
	win.minutes:SetPoint("BOTTOMLEFT", 12, 36)
	win.mount:SetPoint("LEFT", win.minutes, "RIGHT", 8, 0)
	win.advise:SetPoint("LEFT", win.mount, "RIGHT", 8, 0)

	win.pause = button(win, "멈춤", 82, function() ns.Pause() end)
	win.skip = button(win, "건너뛰기", 82, function() ns.Skip() end)
	win.finish = button(win, "끝내기", 82, function() ns.Finish() end)
	win.pause:SetPoint("BOTTOMLEFT", 12, 10)
	win.skip:SetPoint("LEFT", win.pause, "RIGHT", 8, 0)
	win.finish:SetPoint("LEFT", win.skip, "RIGHT", 8, 0)

	local date = text(win, nil, GRAY)
	date:SetPoint("TOPRIGHT", -34, -13)
	date:SetText("시세 " .. ns.PRICE_DATE)

	arrow = CreateFrame("Frame", "ForeverHerbArrow", UIParent)
	arrow:SetSize(170, 120)
	movable(arrow, "arrowAt", 0, 220)
	arrow.pic = arrow:CreateTexture(nil, "ARTWORK")
	arrow.pic:SetSize(56, 56)
	arrow.pic:SetPoint("TOP", 0, 0)
	arrow.pic:SetTexture("Interface\\AddOns\\ForeverHerb\\arrow")
	arrow.name = text(arrow, "GameFontNormal")
	arrow.name:SetPoint("TOP", 0, -62)
	arrow.icon = arrow:CreateTexture(nil, "ARTWORK")
	arrow.icon:SetSize(16, 16)
	arrow.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
	arrow.icon:SetPoint("RIGHT", arrow.name, "LEFT", -5, 0)
	arrow.info = text(arrow)
	arrow.info:SetPoint("TOP", 0, -80)
	arrow.info:SetJustifyH("CENTER")
	arrow.info:SetWordWrap(true)
	arrow.info:SetSpacing(2)
	arrow:Hide()

	win:SetShown(ns.db.shown == true)
	local fast, slow = 0, 0
	ns.frame:HookScript("OnUpdate", function(_, dt)
		fast, slow = fast + dt, slow + dt
		if fast >= 0.03 then fast = 0; drawArrow() end
		if slow >= 0.5 then
			slow = 0
			if win:IsShown() and ns.char.session then
				win.skip:SetEnabled(ns.char.session.running and guide.target ~= nil)
				drawClock()
			end
		end
	end)
end
