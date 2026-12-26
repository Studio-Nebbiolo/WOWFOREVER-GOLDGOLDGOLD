--[[ 캔 약초를 연금술로 만들어 팔면 얼마인지. 사이트의 물약 조합 계산(planner.js)과 같은 규칙이다.
     캔 약초를 적어도 한 가지는 쓰고, 나머지 재료는 상인이나 경매장에서 산다. 약초로 그냥 파는 값보다 더 남는 것만 만든다. ]]
local _, ns = ...
local Model = ns.Model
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
		for _, e in ipairs(h.extra) do stock[e[1]] = (stock[e[1]] or 0) + nodes * e[2] * hours end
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
