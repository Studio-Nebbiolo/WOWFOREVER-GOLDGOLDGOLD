-- 채집 준비·진행 창
local _, ns = ...
local Model, guide = ns.Model, ns.guide

local WIDTH = 304
local GOLD, GRAY, GREEN, WHITE = { 1, 0.82, 0.2 }, { 0.62, 0.62, 0.62 }, { 0.5, 0.85, 0.36 }, { 1, 1, 1 }
local OLD = { 1, 0.6, 0.36 }
local MOUNTS = { { 1, "도보" }, { 1.6, "탈것 60%" }, { 2, "탈것 100%" } }
local MINUTES = { 30, 60, 90, 120 }

local win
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
	r.check:SetScript("OnClick", function(self) if r.potion then ns.Recipe(r.potion.spell, self:GetChecked()) else ns.Pick(r.i, self:GetChecked()) end end)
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
	r:SetScript("OnEnter", function() if r.potion then ns.PotionTip(r, r.potion, r.plan) end end)
	r:SetScript("OnLeave", function() ns.PotionTip(r) end)
	rows[k] = r
	return r
end

-- dot은 지도에 찍히는 점 색. 지도에 없는 것은 비운다
local function fill(k, y, id, name, value, color, dot, check)
	local r = row(k)
	r:ClearAllPoints()
	r:SetPoint("TOPLEFT", 12, y)
	r.potion, r.plan = nil, nil
	r:EnableMouse(false)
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

-- 물약 툴팁: 개당 시세와 들어가는 재료, 사야 할 것
function ns.PotionTip(owner, r, made)
	local tip = ForeverHerbTooltip
	if not r then
		if tip.owner == owner then tip.owner = nil; tip:Hide() end
		return
	end
	local sale = Model.Sale(r.id)
	local function icon(id) return ("|T%s:16|t "):format(C_Item.GetItemIconByID(id) or 134400) end
	tip.owner = owner
	tip:SetOwner(owner, "ANCHOR_LEFT")
	tip:AddLine(icon(r.id) .. r.name, unpack(GOLD))
	if sale then
		tip:AddDoubleLine("지금 최저가", "개당 " .. Model.Money(sale[2]), 1, 1, 1, 1, 0.82, 0.2)
		if sale[1] < sale[2] then tip:AddDoubleLine("평소 시세(7일)로 계산", "개당 " .. Model.Money(sale[1]), 1, 0.6, 0.36, 1, 0.6, 0.36) end
		local month = select(5, Model.Market(r.id))
		if month then tip:AddDoubleLine(Model.MonthLabel(), "개당 " .. Model.Money(month), 1, 1, 1, 0.62, 0.62, 0.62) end
		tip:AddDoubleLine("경매장에 올라온 수", ("%d개"):format(sale[3]), 0.62, 0.62, 0.62, 0.62, 0.62, 0.62)
	end
	tip:AddLine(" ")
	tip:AddLine(("재료 (연금술 %d)"):format(r.skill), unpack(GOLD))
	for _, x in ipairs(r) do
		local each, _, vendor = Model.Buy(x[1])
		tip:AddDoubleLine(("%s%s %d개"):format(icon(x[1]), ns.NAMES[x[1]] or "?", x[2]), each and (vendor and "상인 " or "경매장 ") .. Model.Money(each) or "매물 없음", 1, 1, 1, 0.62, 0.62, 0.62)
	end
	if made then
		tip:AddLine(" ")
		tip:AddLine(("%d개 만들려면"):format(made.n), unpack(GOLD))
		local cost = 0
		for _, x in ipairs(r) do
			local own, buy = made.used[x[1]], made.shop[x[1]]
			if own then tip:AddDoubleLine(ns.NAMES[x[1]] or "?", ("캔 것 %d개"):format(own), 1, 1, 1, 0.5, 0.85, 0.36) end
			if buy then
				local sum = buy * Model.Buy(x[1])
				cost = cost + sum
				tip:AddDoubleLine(ns.NAMES[x[1]] or "?", ("살 것 %d개, %s"):format(buy, Model.Money(sum)), 1, 1, 1, 1, 0.6, 0.36)
			end
		end
		tip:AddDoubleLine("다 팔면(수수료·재료비 뺌)", Model.Money(made.n * made.sale[1] * Model.AH_KEEP - cost), 1, 1, 1, 1, 0.82, 0.2)
		tip:AddDoubleLine("약초로 파는 것보다", "+" .. Model.Money(made.gain), 1, 1, 1, 0.5, 0.85, 0.36)
	end
	tip:Show()
end

-- 만들어 팔 물약 목록. off는 도안이 없다고 꺼 둔 물약(준비 화면에서만)
local BLUE, MOST = { 0.7, 0.85, 1 }, 3
local function drawBrew(n, y, brew, draft, off)
	local some = #brew.made > 0 or #off > 0
	win.brewHead:SetShown(some); win.brewEach:SetShown(some)
	if not some then return n, y end
	win.brewHead:SetText(#brew.made > MOST and ("연금술로 만들어 팔 것 (%d가지 중 %d)"):format(#brew.made, MOST) or "연금술로 만들어 팔 것")
	win.brewHead:SetPoint("TOPLEFT", 12, y - 6)
	win.brewEach:SetPoint("TOPRIGHT", -12, y - 6)
	y = y - 22
	local function add(r, made, color)
		n = n + 1
		local sale, on = Model.Sale(r.id), nil
		if draft then on = made ~= nil end
		y = fill(n, y, r.id, made and ("%s %d개"):format(r.name, made.n) or r.name, made and Model.Money(sale[1]) or "도안 없음", color, nil, on)
		rows[n].potion, rows[n].plan = r, made
		rows[n]:EnableMouse(true)
	end
	for k = 1, math.min(MOST, #brew.made) do add(brew.made[k].r, brew.made[k], BLUE) end
	for _, r in ipairs(off) do add(r, nil, GRAY) end
	return n, y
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
	local other = ns.Other()
	win.other:SetShown(other ~= nil)
	if other then win.other:SetText(other.part .. " 보기") end
	win.start:SetShown(d ~= nil); win.harvest:SetShown(d ~= nil); win.advise:SetShown(d ~= nil); win.minutes:SetShown(d ~= nil); win.mount:SetShown(d ~= nil)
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
		rows[n].i = i
	end
	local hours, brew = ns.db.minutes / 60, nil
	if d.est and next(d.set) then
		local stock, off = Model.Haul(d.est.per, hours), {}
		brew = Model.Brew(stock, hours * 3600)
		for _, r in ipairs(ns.RECIPES) do
			local uses = false
			for _, x in ipairs(r) do if (stock[x[1]] or 0) >= 1 then uses = true end end
			-- 직접 끈 것만 다시 켤 수 있게 보여 준다. 연금술 창에서 안 배운 것으로 읽은 도안까지 적으면 목록이 너무 길다
			if uses and ns.char.noRecipe[r.spell] == "off" then off[#off + 1] = r end
		end
		n, y = drawBrew(n, y, brew, true, off)
	end
	win.minutes:SetText(ns.db.minutes .. "분")
	win.harvest:SetText(("낭만 %d점"):format(ns.char.harvest or 0))
	for _, m in ipairs(MOUNTS) do if m[1] == ns.db.mount then win.mount:SetText(m[2]) end end
	local ready = d.est and next(d.set)
	win.start:SetEnabled(ready and true or false)
	win.note:SetText(n == 0 and "숙련도에 맞는 것이 이 지역에 없습니다." or not next(d.set) and "캘 것을 하나 이상 고르세요."
		or not d.est and "계산하는 중…" or ("%d분 동안 캐서 약초로 팔면 |cffffd133%s|r\n연금술로 팔면 |cffffd133%s|r\n미리 살 재료 %s (위 금액에서 이미 뺌)"):format(ns.db.minutes, Model.Money(d.est.gold * hours), Model.Money(brew.total), Model.Money(brew.cost)))
	return n, y
end

-- 진행 화면
local function drawSession()
	local s, zone, y = ns.char.session, Model.Zone(ns.char.session.map), -76
	win.other:Hide(); win.start:Hide(); win.harvest:Hide(); win.advise:Hide(); win.minutes:Hide(); win.mount:Hide()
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
	win.brew = ns.Brewed()
	n, y = drawBrew(n, y, win.brew, false, {})
	return n, y
end

local function chance(p)
	return p.sure and " · |cff80d95c실제로 나와 있음|r" or (" · 나올 확률 |cffffd133%d%%|r"):format(math.max(1, Model.Chance(ns.zone, p, GetTime()) * 100 + 0.5))
end

-- 다음에 갈 곳 한 줄
local function nextLine(s)
	if not s.running then return "" end
	if guide.idle then return "|cffffd133움직이면 이어서 셉니다|r" end
	local p = guide.target
	if guide.state or not p then return "|cff9a9a9a" .. (guide.state or "다음 자리를 찾는 중…") .. "|r" end
	return ("다음: |cffffffff%s|r %s%s%s"):format(ns.ITEMS[p.i].name, guide.near and "이 근처" or ("%dm"):format(guide.left or 0),
		chance(p), guide.hostile and "\n|cffff6650상대 진영 마을을 지나는 길|r" or "")
end

-- 미리 찾아 둔 그다음 자리 한 줄
local function afterLine(s)
	if not s.running or guide.idle or guide.state or not guide.target then return nil end
	local a = guide.after
	if not a or not a.p then return "|cff9a9a9a그다음: 찾는 중…|r" end
	return ("그다음: |cffb3d9ff%s|r %dm%s"):format(ns.ITEMS[a.p.i].name, a.follow and a.follow.left[1] or Model.Dist(guide.target, a.p), chance(a.p))
end

-- 목표 금액은 줄이 넘치지 않게 10골드부터 골드까지만 적는다
local function goal(c) return Model.Money(c >= 1e5 and math.floor(c / 1e4 + 0.5) * 1e4 or c) end

-- 0.5초마다 바뀌는 글자
local function drawClock()
	local s = ns.char.session
	if not s then return end
	local earned = ns.Earned()
	win.sub:SetText(("%s / %s  ·  %s%s"):format(clock(s.elapsed), clock(s.seconds), win.done or "", s.done and "  ·  끝" or not s.running and "  ·  멈춤" or guide.idle and "  ·  |cffffd133자동 멈춤|r" or ""))
	win.bar:SetValue(s.elapsed / s.seconds)
	local lines = { nextLine(s) }
	lines[#lines + 1] = afterLine(s)
	lines[#lines + 1] = ("약초로 팔면 |cffffd133%s|r / 목표 %s"):format(Model.Money(earned), goal(s.goalGold))
	lines[#lines + 1] = ("연금술로 팔면 |cffffd133%s|r%s"):format(Model.Money(win.brew.total), s.goalBrew and " / 목표 " .. goal(s.goalBrew) or "")
	-- 처음 몇 분은 속도가 크게 흔들리므로 3분부터 보여 준다
	if s.elapsed >= 180 then
		local pace, want = earned / s.elapsed * 3600, s.goalGold / s.seconds * 3600
		lines[#lines + 1] = ("지금 속도 |cff%s시간당 %s|r (예상의 %d%%)"):format(pace >= want and "80d95c" or "ff9a5c", Model.Money(pace), want > 0 and pace / want * 100 or 0)
	end
	win.note:SetText(table.concat(lines, "\n"))
	-- 상대 진영 마을 경고가 붙으면 한 줄 늘린다
	win:SetHeight(win.list + (s.running and guide.target and not guide.idle and not guide.state and guide.hostile and 188 or 172))
end

function ns.Refresh()
	if not win or not win:IsShown() then return end
	win.brewHead:Hide(); win.brewEach:Hide()
	local n, y = (ns.char.session and drawSession or drawDraft)()
	for k = n + 1, #rows do rows[k]:Hide() end
	win.note:ClearAllPoints()
	win.note:SetPoint("TOPLEFT", 12, y - 6)
	win.list = -y
	win:SetHeight(-y + 164)
	drawClock()
	win.legend:ClearAllPoints()
	win.legend:SetPoint("BOTTOMLEFT", 12, ns.char.session and 66 or 92)
	-- 두 시간 넘게 지난 시세는 주황색으로 적는다
	win.date:SetTextColor(unpack(ns.PriceAge() >= 2 and OLD or GRAY))
	win.legend:SetShown(n > 0)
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
	win.brewHead = text(win, nil, GOLD)
	win.brewEach = text(win, nil, GOLD)
	win.brewEach:SetText("1개당")
	win.legend = text(win, nil, GRAY)
	win.legend:SetText("색 점·도넛: 나올 만한 자리  ·  금색: 실제로 나옴")

	win.minutes = button(win, "", 62, function() ns.db.minutes = cycle(MINUTES, ns.db.minutes); ns.Changed() end)
	win.mount = button(win, "", 92, function() ns.db.mount = cycle(MOUNTS, ns.db.mount)[1]; ns.Reckon() end)
	win.other = button(win, "", 78, function() ns.Switch() end)
	win.other:SetPoint("TOPRIGHT", -12, -30)
	win.advise = button(win, "추천대로", WIDTH - 24 - 62 - 92 - 16, function() ns.Advise() end)
	win.harvest = button(win, "", 80, function()
		ns.char.harvest = ((ns.char.harvest or 0) + 1) % 6
		ns.Reckon()
	end)
	win.harvest:SetPoint("BOTTOMLEFT", 12, 36)
	win.harvest:SetScript("OnEnter", function(self)
		local tip = ForeverHerbTooltip
		tip.owner = self
		tip:SetOwner(self, "ANCHOR_LEFT")
		tip:AddLine("낭만 점수: 풍족한 수확", unpack(GOLD))
		tip:AddLine("유산 특전에 넣은 점수입니다. 누르면 0~5점으로 바뀝니다.", 1, 1, 1)
		tip:AddLine("1점마다 희귀 재료(주름진 이끼, 장미갓, 가시덩굴)가 20%씩 더 나옵니다.", 1, 1, 1)
		tip:Show()
	end)
	win.harvest:SetScript("OnLeave", function(self) ns.PotionTip(self) end)
	win.start = button(win, "채집 시작", WIDTH - 24 - 88, function() ns.Start() end)
	win.start:SetPoint("LEFT", win.harvest, "RIGHT", 8, 0)
	win.minutes:SetPoint("BOTTOMLEFT", 12, 62)
	win.mount:SetPoint("LEFT", win.minutes, "RIGHT", 8, 0)
	win.advise:SetPoint("LEFT", win.mount, "RIGHT", 8, 0)

	win.pause = button(win, "멈춤", (WIDTH - 40) / 3, function() ns.Pause() end)
	win.skip = button(win, "여기 없음", (WIDTH - 40) / 3, function() ns.Skip() end)
	win.finish = button(win, "끝내기", (WIDTH - 40) / 3, function() ns.Finish() end)
	win.pause:SetPoint("BOTTOMLEFT", 12, 36)
	win.skip:SetPoint("LEFT", win.pause, "RIGHT", 8, 0)
	win.finish:SetPoint("LEFT", win.skip, "RIGHT", 8, 0)

	win.prices = button(win, "경매장 시세 불러오기", WIDTH - 24, function() ns.LoadPrices() end)
	win.prices:SetPoint("BOTTOMLEFT", 12, 10)
	win.prices:SetScript("OnEnter", function(self)
		local tip = ForeverHerbTooltip
		tip.owner = self
		tip:SetOwner(self, "ANCHOR_LEFT")
		tip:AddLine("경매장 시세 불러오기", unpack(GOLD))
		tip:AddLine(("지금 시세: %s (%s)"):format(ns.PRICE_DATE, ns.PriceAge() > 0 and ns.PriceAge() .. "시간 전" or "1시간 이내"), 1, 1, 1)
		tip:AddLine("이 PC가 받아 둔 가장 새 시세를 읽습니다.", 1, 1, 1)
		tip:AddLine("화면을 다시 불러오며(/reload), 채집 기록은 그대로 이어집니다.", 1, 1, 1)
		tip:Show()
	end)
	win.prices:SetScript("OnLeave", function(self) ns.PotionTip(self) end)
	win.date = text(win, nil, GRAY)
	win.date:SetPoint("TOPRIGHT", -34, -13)
	win.date:SetText("시세 " .. ns.PRICE_DATE)

	win:SetShown(ns.db.shown == true)
	ns.db.arrowAt = nil -- 예전 판의 화살표 위치
	local slow = 0
	ns.frame:HookScript("OnUpdate", function(_, dt)
		slow = slow + dt
		if slow >= 0.5 then
			slow = 0
			if win:IsShown() and ns.char.session then
				win.skip:SetEnabled(ns.char.session.running and guide.target ~= nil)
				drawClock()
			end
		end
	end)
end
