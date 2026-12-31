// 仅本地开发（pnpm run dev / vite dev）使用的 localStorage 模拟后端，线上构建不会走这里
const STARS_KEY = 'star_dev_mock_stars'
const REWARDS_KEY = 'star_dev_mock_rewards'
const GIFTS_KEY = 'star_dev_mock_gifts'

// devMock 仅在本地 DEV 使用：步长取 2 方便预览效果（线上构建固定 100，且不走 devMock）
const GIFT_STEP = 2
const GIFT_PHOTO_MAX = 6
const GIFT_PHOTO_TOTAL_MAX = 12 * 1024 * 1024

function read(key) {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    // localStorage 空间不足（多为照片过大）
    return false
  }
}
function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}
function jsonRes(data, ok = true) {
  return {
    ok,
    status: ok ? 200 : 400,
    json: async () => data
  }
}
function fail(message) {
  return jsonRes({ message }, false)
}
function dayRange(d = new Date()) {
  const start = new Date(d)
  start.setHours(0, 0, 0, 0)
  const end = new Date(d)
  end.setHours(23, 59, 59, 999)
  return { start: start.getTime(), end: end.getTime() }
}

function handleGetStars() {
  const stars = read(STARS_KEY).sort((a, b) => new Date(a.acquiredAt) - new Date(b.acquiredAt))
  const rewards = read(REWARDS_KEY)
  const rewardMap = Object.fromEntries(rewards.map(r => [String(r._id), r]))
  return jsonRes(stars.map(s => ({
    ...s,
    rewardContent: s.rewardId ? (rewardMap[String(s.rewardId)]?.content || '') : ''
  })))
}

function handleGetRewards() {
  const rewards = read(REWARDS_KEY).map(r => ({
    ...r,
    stars: (r.stars || []).map(id => ({ _id: id }))
  }))
  rewards.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  return jsonRes(rewards)
}

function handleGetStats() {
  const stars = read(STARS_KEY)
  const rewards = read(REWARDS_KEY)
  const total = stars.length
  const redeemed = stars.filter(s => s.redeemed).length
  const bonus = stars.filter(s => s.isBonus).length
  const { start, end } = dayRange()
  const checkedToday = stars.some(s => {
    const t = new Date(s.acquiredAt).getTime()
    return t >= start && t <= end
  })
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  const { start: yStart, end: yEnd } = dayRange(yesterday)
  const checkedYesterday = stars.some(s => {
    const t = new Date(s.acquiredAt).getTime()
    return t >= yStart && t <= yEnd
  })
  return jsonRes({
    total,
    redeemed,
    available: total - redeemed,
    rewards: rewards.length,
    bonus,
    base: total - bonus,
    checkedToday,
    checkedYesterday
  })
}

// body.date 支持 'yesterday' 表示补打卡，仅支持补前一天
function handleCheckin(body) {
  let bonus = 0
  if (body && body.bonus !== undefined) {
    bonus = Number(body.bonus)
    if (!Number.isInteger(bonus) || bonus < 0 || bonus > 3) {
      return fail('额外奖励只能是 0-3 颗')
    }
  }
  const dateParam = body && body.date
  if (dateParam !== undefined && dateParam !== 'today' && dateParam !== 'yesterday') {
    return fail('仅支持补打卡前一天')
  }
  const isMakeup = dateParam === 'yesterday'
  const stars = read(STARS_KEY)
  const target = new Date()
  if (isMakeup) target.setDate(target.getDate() - 1)
  const { start, end } = dayRange(target)
  const existed = stars.some(s => {
    const t = new Date(s.acquiredAt).getTime()
    return t >= start && t <= end
  })
  if (existed) return fail(isMakeup ? '昨天已经打过卡了，无需补卡' : '今天已经打过卡了，明天再来吧')
  const nowDate = new Date()
  if (isMakeup) nowDate.setDate(nowDate.getDate() - 1)
  const now = nowDate.toISOString()
  const bonusGroup = genId()
  const docs = [{ _id: genId(), acquiredAt: now, redeemed: false, rewardId: null, isBonus: false, bonusGroup }]
  for (let i = 0; i < bonus; i++) {
    docs.push({ _id: genId(), acquiredAt: now, redeemed: false, rewardId: null, isBonus: true, bonusGroup })
  }
  write(STARS_KEY, [...stars, ...docs])
  return jsonRes({ stars: docs, base: 1, bonus })
}

function handleRedeem(body) {
  const { content, starIds } = body || {}
  if (!content || !String(content).trim()) return fail('请输入奖励内容')
  const stars = read(STARS_KEY)
  let picked
  if (Array.isArray(starIds)) {
    if (starIds.length < 1) return fail('至少需要1颗星星才能兑换')
    picked = stars.filter(s => starIds.includes(s._id) && !s.redeemed)
    if (picked.length !== starIds.length) return fail('所选星星中有已兑换的，请刷新重试')
  } else {
    picked = stars
      .filter(s => !s.redeemed)
      .sort((a, b) => new Date(a.acquiredAt) - new Date(b.acquiredAt))
      .slice(0, 5)
    if (picked.length < 1) return fail('可用星星不足1颗')
  }
  const reward = {
    _id: genId(),
    content: String(content).trim(),
    createdAt: new Date().toISOString(),
    stars: picked.map(s => s._id)
  }
  const pickedIds = new Set(picked.map(s => s._id))
  const nextStars = stars.map(s =>
    pickedIds.has(s._id) ? { ...s, redeemed: true, rewardId: reward._id } : s
  )
  write(STARS_KEY, nextStars)
  write(REWARDS_KEY, [...read(REWARDS_KEY), reward])
  return jsonRes(reward)
}

function handleAdjustReward(rewardId, body) {
  const count = Number(body && body.count)
  if (!Number.isInteger(count) || count < 1) return fail('星星数量至少为1颗')
  const rewards = read(REWARDS_KEY)
  const idx = rewards.findIndex(r => String(r._id) === String(rewardId))
  if (idx === -1) return fail('兑换记录不存在')
  const reward = rewards[idx]
  const allStars = read(STARS_KEY)
  const starMap = new Map(allStars.map(s => [s._id, s]))
  const currentStars = (reward.stars || [])
    .map(id => starMap.get(id))
    .filter(Boolean)
    .sort((a, b) => new Date(a.acquiredAt) - new Date(b.acquiredAt))
  let nextStars = currentStars
  if (count < currentStars.length) {
    const keep = currentStars.slice(0, count)
    const releaseIds = new Set(currentStars.slice(count).map(s => s._id))
    for (const s of allStars) {
      if (releaseIds.has(s._id)) {
        s.redeemed = false
        s.rewardId = null
      }
    }
    nextStars = keep
  } else if (count > currentStars.length) {
    const need = count - currentStars.length
    const extra = allStars
      .filter(s => !s.redeemed)
      .sort((a, b) => new Date(a.acquiredAt) - new Date(b.acquiredAt))
      .slice(0, need)
    if (extra.length < need) {
      return fail(`可用星星不足，最多只能调整到 ${currentStars.length + extra.length} 颗`)
    }
    for (const s of extra) {
      s.redeemed = true
      s.rewardId = reward._id
    }
    nextStars = [...currentStars, ...extra].sort((a, b) => new Date(a.acquiredAt) - new Date(b.acquiredAt))
  }
  reward.stars = nextStars.map(s => s._id)
  rewards[idx] = reward
  write(STARS_KEY, allStars)
  write(REWARDS_KEY, rewards)
  return jsonRes(reward)
}

// 按当前总星数补全已达成的大礼物（每满 100 颗一个）
function ensureGifts() {
  const stars = read(STARS_KEY)
  const reached = Math.floor(stars.length / GIFT_STEP)
  const gifts = read(GIFTS_KEY)
  if (reached < 1) return gifts
  const have = new Set(gifts.map(g => g.milestone))
  let changed = false
  for (let i = 1; i <= reached; i++) {
    const m = i * GIFT_STEP
    if (have.has(m)) continue
    const sorted = [...stars].sort((a, b) => new Date(a.acquiredAt) - new Date(b.acquiredAt))
    gifts.push({
      _id: genId(),
      milestone: m,
      content: '',
      photos: [],
      achievedAt: sorted[m - 1] ? sorted[m - 1].acquiredAt : new Date().toISOString()
    })
    changed = true
  }
  if (changed) {
    gifts.sort((a, b) => a.milestone - b.milestone)
    write(GIFTS_KEY, gifts)
  }
  return gifts
}

function handleGetGifts() {
  const gifts = ensureGifts().sort((a, b) => a.milestone - b.milestone)
  const total = read(STARS_KEY).length
  const nextMilestone = (Math.floor(total / GIFT_STEP) + 1) * GIFT_STEP
  return jsonRes({
    total,
    step: GIFT_STEP,
    nextMilestone,
    remaining: nextMilestone - total,
    gifts
  })
}

function handleUpdateGift(giftId, body) {
  const gifts = read(GIFTS_KEY)
  const idx = gifts.findIndex(g => String(g._id) === String(giftId))
  if (idx === -1) return fail('大礼物记录不存在')
  const gift = gifts[idx]
  if (body && body.content !== undefined) gift.content = String(body.content).trim().slice(0, 500)
  if (body && body.photos !== undefined) {
    if (!Array.isArray(body.photos)) return fail('photos 必须是数组')
    if (body.photos.length > GIFT_PHOTO_MAX) return fail(`最多保存 ${GIFT_PHOTO_MAX} 张照片`)
    const bad = body.photos.some(p => typeof p !== 'string' || !/^data:image\/(png|jpe?g|webp|gif);base64,/.test(p))
    if (bad) return fail('照片格式不支持')
    const totalLen = body.photos.reduce((n, p) => n + p.length, 0)
    if (totalLen > GIFT_PHOTO_TOTAL_MAX) return fail('照片总大小过大，请减少数量后重试')
    gift.photos = body.photos
  }
  gift.updatedAt = new Date().toISOString()
  gifts[idx] = gift
  if (!write(GIFTS_KEY, gifts)) return fail('本地存储空间不足，请减少照片数量后重试')
  return jsonRes(gift)
}

export async function devFetch(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase()
  let body = null
  if (options.body) {
    try {
      body = JSON.parse(options.body)
    } catch {
      body = null
    }
  }
  if (url === '/api/health') return jsonRes({ ok: true })
  if (url === '/api/stars' && method === 'GET') return handleGetStars()
  if (url === '/api/rewards' && method === 'GET') return handleGetRewards()
  if (url === '/api/stats' && method === 'GET') return handleGetStats()
  if (url === '/api/checkin' && method === 'POST') return handleCheckin(body)
  if (url === '/api/redeem' && method === 'POST') return handleRedeem(body)
  if (url === '/api/gifts' && method === 'GET') return handleGetGifts()
  const giftMatch = url.match(/^\/api\/gifts\/([^/]+)$/)
  if (giftMatch && method === 'POST') return handleUpdateGift(giftMatch[1], body)
  const adjustMatch = url.match(/^\/api\/rewards\/([^/]+)\/adjust$/)
  if (adjustMatch && method === 'POST') return handleAdjustReward(adjustMatch[1], body)
  if (url === '/api/reset' && method === 'DELETE') {
    write(STARS_KEY, [])
    write(REWARDS_KEY, [])
    write(GIFTS_KEY, [])
    return jsonRes({ ok: true })
  }
  return jsonRes({ message: `未匹配的模拟接口: ${method} ${url}` }, false)
}
