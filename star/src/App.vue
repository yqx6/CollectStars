<template>
  <div class="page">
    <header class="header">
      <h1>⭐ 打卡集星星</h1>
      <div class="stats">
        <div class="stat">一共收集 <b>{{ stats.total }}</b> 颗</div>
        <div class="stat">可兑换 <b>{{ stats.available }}</b> 颗</div>
        <div class="stat">已兑换 <b>{{ stats.rewards }}</b> 次</div>
        <div class="stat bonus-stat">奖励星 <b>{{ stats.bonus || 0 }}</b> 颗</div>
      </div>
      <div class="actions">
        <button class="btn primary" :disabled="stats.checkedToday || loading" @click="openCheckin">
          {{ stats.checkedToday ? '今日已打卡 ✅' : '今日打卡 +1 ⭐' }}
        </button>
        <button class="btn warn" :disabled="stats.available < 1" @click="openRedeem">换取 🎁</button>
        <button class="btn ghost" @click="loadAll">刷新</button>
      </div>
      <p class="tip">规则：每天打卡得 1 颗星星，可选额外奖励 1-3 颗（同格重叠展示） · 有可兑换星星即可点击「换取」（可选择 1 到可用颗数，默认 5 颗，按最早攒下的顺序消耗，剩下的继续累积） · 换取后星星变灰</p>
    </header>

    <main>
      <div v-if="stars.length === 0" class="empty">还没有星星，快点击上方打卡开始收集吧～</div>

      <div v-else class="history-bar">
        <span class="history-label">{{ showHistory ? '全部打卡记录' : '本周打卡' }}</span>
        <button class="btn ghost small" @click="showHistory = !showHistory">
          {{ showHistory ? '收起往期' : `查看往期${historyCount ? `（${historyCount}天）` : ''}` }}
        </button>
      </div>

      <!-- 二维展示：每天一格，奖励星同格重叠，每 5 格一行 -->
      <div v-for="(row, rowIndex) in rows" :key="rowIndex" class="row">
        <div class="stars">
          <div
            v-for="(c, i) in row.slots"
            :key="i"
            class="star cell"
            :class="{ gray: c && c.allRedeemed, empty: !c, 'has-bonus': c && c.bonusCount > 0 && !c.allRedeemed }"
            :title="c ? formatDate(c.date) : '待收集'"
            @click="c && openDetail(c)"
          >
            <template v-if="c">
              <i v-if="c.total > 1" class="count-badge">×{{ c.total }}</i>
              <div class="stack">
                <span
                  v-for="(st, k) in c.stars"
                  :key="st._id || k"
                  class="layer"
                  :class="{ 'layer-bonus': st.isBonus, 'layer-used': st.redeemed }"
                  :style="st.isBonus ? arcPos(c.bonusCount, k - 1) : null"
                >★</span>
              </div>
              <small>{{ shortDate(c.date) }}<em v-if="c.bonusCount > 0" class="bonus-tag">+{{ c.bonusCount }}奖</em></small>
            </template>
            <template v-else>
              <span class="placeholder">☆</span>
            </template>
          </div>
        </div>
        <div class="side">
          <template v-if="row.status === 'redeemed'">
            <span class="badge">已换：{{ row.rewardContent }}</span>
          </template>
          <template v-else>
            <span class="progress">{{ row.filled }}/5格 · {{ row.remainingCount }}颗</span>
          </template>
        </div>
      </div>
    </main>

    <section class="rewards">
      <h2>🎁 换取记录</h2>
      <div v-if="rewards.length === 0" class="empty">暂无兑换记录</div>
      <div v-for="r in visibleRewards" :key="r._id" class="reward-card">
        <div><b>{{ r.content }}</b></div>
        <div class="meta">
          {{ formatDate(r.createdAt) }} · 用掉 {{ r.stars?.length || 5 }} 颗星
          <button class="link-btn" @click="openAdjust(r)">调整数量</button>
        </div>
      </div>
      <div v-if="rewards.length > 3" class="history-bar rewards-more">
        <button class="btn ghost small" @click="showAllRewards = !showAllRewards">
          {{ showAllRewards ? '收起' : `还有 ${rewards.length - 3} 条` }}
        </button>
      </div>
    </section>

    <!-- 打卡格详情：日期 + 本格颗数 -->
    <div v-if="detail" class="mask" @click.self="detail = null">
      <div class="modal">
        <h3>{{ detail.allRedeemed ? '★ 已兑换' : detail.bonusCount > 0 ? '🌟 打卡（含奖励）' : '⭐ 打卡详情' }}</h3>
        <p>日期：{{ formatDate(detail.date) }}</p>
        <p>本格共 {{ detail.total }} 颗（基础 1 + 奖励 {{ detail.bonusCount }}）</p>
        <p>状态：{{ detail.allRedeemed ? '已兑换（灰掉）' : detail.anyRedeemed ? '部分已兑换' : '未兑换' }}</p>
        <p v-if="detail.rewardContent">所属奖励：{{ detail.rewardContent }}</p>
        <button class="btn primary" @click="detail = null">关闭</button>
      </div>
    </div>

    <!-- 打卡弹窗：选择是否给予额外奖励 1-3 颗 -->
    <div v-if="checkinModal" class="mask" @click.self="checkinModal = false">
      <div class="modal">
        <h3>今日打卡 ⭐</h3>
        <p class="modal-tip">基础 +1 颗，是否给予额外奖励？</p>
        <div class="bonus-options">
          <button
            v-for="n in [0, 1, 2, 3]"
            :key="n"
            class="btn bonus-opt"
            :class="{ active: bonusPick === n }"
            @click="bonusPick = n"
          >{{ n === 0 ? '不奖励' : `+${n} 颗` }}</button>
        </div>
        <p class="modal-preview">本次共获得 <b class="hl">{{ 1 + bonusPick }}</b> 颗星星（含奖励 {{ bonusPick }} 颗）</p>
        <div class="modal-actions">
          <button class="btn ghost" @click="checkinModal = false">取消</button>
          <button class="btn primary" :disabled="loading" @click="confirmCheckin">确认打卡</button>
        </div>
      </div>
    </div>

    <!-- 换取弹窗：输入或选择奖励内容 -->
    <div v-if="redeemRow !== null" class="mask" @click.self="redeemRow = null">
      <div class="modal">
        <h3>换取 {{ redeemCount }} 颗星星 🎁</h3>
        <p class="modal-tip">本次消耗最早攒下的 {{ redeemCount }} 颗，兑换后还剩 <b class="hl">{{ redeemLeftover }}</b> 颗继续累积；可手动输入，也可从历史奖励中下拉选择或点标签快速填入</p>
        <div class="redeem-count">
          <span class="redeem-count-label">使用星星数量</span>
          <div class="stepper">
            <button class="step-btn" :disabled="redeemCount <= 1" @click="setRedeemCount(redeemCount - 1)">−</button>
            <input
              class="step-input"
              type="number"
              :min="1"
              :max="redeemRow.available"
              :value="redeemCount"
              @change="onRedeemCountInput"
            />
            <button class="step-btn" :disabled="redeemCount >= redeemRow.available" @click="setRedeemCount(redeemCount + 1)">+</button>
          </div>
          <span class="redeem-count-hint">可选 1 ~ {{ redeemRow.available }} 颗，当前可用 {{ redeemRow.available }} 颗</span>
        </div>
        <div class="combo">
          <input
            v-model="rewardContent"
            placeholder="输入换取的奖励内容，例如：看一场电影"
            @focus="showSuggest = true"
            @input="showSuggest = true"
            @blur="showSuggest = false"
          />
          <ul v-if="showSuggest && suggestOptions.length" class="suggest">
            <li
              v-for="opt in suggestOptions"
              :key="opt.content"
              class="suggest-item"
              :class="{ active: rewardContent.trim() === opt.content }"
              @mousedown.prevent
              @click="pickContent(opt.content)"
            >
              <span>{{ opt.content }}</span>
              <em v-if="opt.count > 1">×{{ opt.count }}</em>
            </li>
          </ul>
        </div>
        <div v-if="suggestOptions.length" class="tags">
          <button
            v-for="opt in suggestOptions.slice(0, 8)"
            :key="opt.content"
            class="tag"
            :class="{ active: rewardContent.trim() === opt.content }"
            @click="pickContent(opt.content)"
          >{{ opt.content }}</button>
        </div>
        <div class="modal-actions">
          <button class="btn ghost" @click="redeemRow = null">取消</button>
          <button class="btn warn" :disabled="!rewardContent.trim()" @click="confirmRedeem">确认换取</button>
        </div>
      </div>
    </div>
    <!-- 调整某次兑换使用的星星数量 -->
    <div v-if="adjustReward !== null" class="mask" @click.self="adjustReward = null">
      <div class="modal">
        <h3>调整星星数量 ⭐</h3>
        <p class="modal-tip">奖励「{{ adjustReward.content }}」当前使用 <b class="hl">{{ adjustReward.stars?.length || 5 }}</b> 颗星；减少会退回多余的星星（保留最早获得的），增加会补入最早的未兑换星星</p>
        <div class="redeem-count">
          <span class="redeem-count-label">使用星星数量</span>
          <div class="stepper">
            <button class="step-btn" :disabled="adjustCount <= 1" @click="setAdjustCount(adjustCount - 1)">−</button>
            <input
              class="step-input"
              type="number"
              :min="1"
              :max="adjustMax"
              :value="adjustCount"
              @change="onAdjustCountInput"
            />
            <button class="step-btn" :disabled="adjustCount >= adjustMax" @click="setAdjustCount(adjustCount + 1)">+</button>
          </div>
          <span class="redeem-count-hint">可选 1 ~ {{ adjustMax }} 颗（当前可用 {{ stats.available }} 颗）</span>
        </div>
        <div class="modal-actions">
          <button class="btn ghost" @click="adjustReward = null">取消</button>
          <button class="btn warn" :disabled="adjustCount === (adjustReward.stars?.length || 5)" @click="confirmAdjust">确认调整</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { devFetch } from './devMock'

// 本地 dev 环境后端接口不可用时用 localStorage 模拟；线上构建始终走真实接口
const apiFetch = (url, options) => (import.meta.env.DEV ? devFetch(url, options) : fetch(url, options))

const stars = ref([])
const rewards = ref([])
const stats = ref({ total: 0, available: 0, redeemed: 0, rewards: 0, bonus: 0, base: 0, checkedToday: false })
const loading = ref(false)
const detail = ref(null)
const redeemRow = ref(null)
const redeemCount = ref(5)
const rewardContent = ref('')
const showSuggest = ref(false)
const checkinModal = ref(false)
const bonusPick = ref(0)
const adjustReward = ref(null)
const adjustCount = ref(1)
const showHistory = ref(false)
const showAllRewards = ref(false)

// 同一次打卡（含奖励）合成一格：按 bonusGroup 聚合，老数据无 bonusGroup 则每颗独立一格
const cells = computed(() => {
  const map = new Map()
  for (const s of stars.value) {
    const key = s.bonusGroup || String(s._id)
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(s)
  }
  return [...map.values()].map(group => {
    const sorted = [...group].sort((a, b) => (a.isBonus ? 1 : -1))
    const bonusCount = sorted.filter(s => s.isBonus).length
    return {
      key: sorted[0].bonusGroup || String(sorted[0]._id),
      stars: sorted,
      date: sorted[0].acquiredAt,
      total: sorted.length,
      bonusCount,
      allRedeemed: sorted.every(s => s.redeemed),
      anyRedeemed: sorted.some(s => s.redeemed),
      rewardContent: sorted.find(s => s.rewardContent)?.rewardContent || ''
    }
  })
})

// 当前周起始时间（周一 00:00）
function startOfWeek(d = new Date()) {
  const start = new Date(d)
  start.setHours(0, 0, 0, 0)
  const day = start.getDay() // 0 周日
  const diff = day === 0 ? 6 : day - 1
  start.setDate(start.getDate() - diff)
  return start
}

// 本周打卡格 / 往期打卡格
const weekCells = computed(() => {
  const start = startOfWeek().getTime()
  return cells.value.filter(c => new Date(c.date).getTime() >= start)
})
const historyCount = computed(() => cells.value.length - weekCells.value.length)
const displayCells = computed(() => (showHistory.value ? cells.value : weekCells.value))

// 换取记录默认只展示最近 3 条
const visibleRewards = computed(() =>
  showAllRewards.value ? rewards.value : rewards.value.slice(0, 3)
)

// 按获得顺序列出所有未兑换星星 id（每次兑换只消耗最早的 5 颗，剩余继续累积）
const unredeemedIds = computed(() =>
  cells.value.flatMap(c => c.stars).filter(s => !s.redeemed).map(s => s._id)
)

// 每 5 格切一行，补空位形成二维展示；
// 「换取」按钮落在第 5 颗未兑换星所在行（累计满 5 颗即可换，不要求该行满格）
const rows = computed(() => {
  const list = displayCells.value
  // 找到第 1 颗未兑换星所在格，进而确定所在行
  let need = 1
  let redeemCellIndex = -1
  for (let i = 0; i < list.length && need > 0; i++) {
    const n = list[i].stars.filter(s => !s.redeemed).length
    if (n >= need) { redeemCellIndex = i; break }
    need -= n
  }
  const redeemRowIndex = redeemCellIndex === -1 ? -1 : Math.floor(redeemCellIndex / 5)
  const out = []
  for (let i = 0; i < list.length; i += 5) {
    const rowIndex = i / 5
    const group = list.slice(i, i + 5)
    const slots = [...group]
    while (slots.length < 5) slots.push(null)
    const allStars = group.flatMap(c => c.stars)
    const remainingCount = allStars.filter(s => !s.redeemed).length
    let status = 'collecting'
    let rewardContent = ''
    if (allStars.length > 0 && remainingCount === 0) {
      status = 'redeemed'
      const contents = [...new Set(allStars.map(s => s.rewardContent).filter(Boolean))]
      rewardContent = contents.length > 1 ? `共${contents.length}次兑换` : (contents[0] || '')
    } else if (rowIndex === redeemRowIndex) {
      status = 'redeemable'
    }
    out.push({
      slots,
      status,
      rewardContent,
      filled: group.length,
      remainingCount
    })
  }
  // 还没满一行时也展示一行进度（如果正好整除则加一个空行提示）
  if (list.length % 5 === 0) {
    out.push({ slots: [null, null, null, null, null], status: 'collecting', rewardContent: '', filled: 0, remainingCount: 0 })
  }
  return out
})

// 历史奖励内容去重（按出现次数排序），用于下拉/标签快速选择
const contentOptions = computed(() => {
  const map = new Map()
  for (const r of rewards.value) {
    const c = String(r.content || '').trim()
    if (!c) continue
    map.set(c, (map.get(c) || 0) + 1)
  }
  return [...map.entries()]
    .map(([content, count]) => ({ content, count }))
    .sort((a, b) => b.count - a.count)
})

// 按当前输入过滤（不区分大小写）
const suggestOptions = computed(() => {
  const q = rewardContent.value.trim().toLowerCase()
  const list = q
    ? contentOptions.value.filter(o => o.content.toLowerCase().includes(q))
    : contentOptions.value
  return list.slice(0, 8)
})

// 弧线展示：打卡星居中，奖励星落在以打卡星中心为圆心、半径 R 的圆上，
// 取右上象限 15°~75° 弧段（x 右正、y 上正）；偏移用 em 随格子字号缩放。
// 注意：偏移写在奖励星自身上，其字号是 BONUS 号，所以换算成自身 em 要除以 BONUS
const BONUS = 0.62  // 奖励星字号（相对打卡星）
const ARC_R = 0.85  // 弧半径（相对打卡星字号，约与星星相切）
function arcPos(m, i) {
  const a = m <= 1 ? 45 : 15 + (60 * i) / (m - 1)
  const rad = (a * Math.PI) / 180
  const k = ARC_R / BONUS
  return {
    left: `calc(50% + ${(k * Math.cos(rad)).toFixed(3)}em)`,
    top: `calc(50% - ${(k * Math.sin(rad)).toFixed(3)}em)`,
    fontSize: BONUS + 'em'
  }
}

function formatDate(d) {
  return new Date(d).toLocaleString('zh-CN', { hour12: false })
}
function shortDate(d) {
  const dt = new Date(d)
  return `${dt.getMonth() + 1}/${dt.getDate()}`
}

async function loadAll() {
  const [s, r, st] = await Promise.all([
    apiFetch('/api/stars').then(r => r.json()),
    apiFetch('/api/rewards').then(r => r.json()),
    apiFetch('/api/stats').then(r => r.json())
  ])
  stars.value = s
  rewards.value = r
  stats.value = st
}

async function checkin() {
  loading.value = true
  try {
    const res = await apiFetch('/api/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bonus: bonusPick.value })
    })
    const data = await res.json()
    if (!res.ok) return alert(data.message)
    checkinModal.value = false
    await loadAll()
  } finally {
    loading.value = false
  }
}

function openCheckin() {
  bonusPick.value = 0
  checkinModal.value = true
}
function confirmCheckin() { return checkin() }

function openDetail(c) { detail.value = c }
const redeemLeftover = computed(() =>
  redeemRow.value ? Math.max(0, redeemRow.value.available - redeemCount.value) : 0
)

function openRedeem() {
  const available = unredeemedIds.value.length
  redeemCount.value = Math.min(5, available)
  redeemRow.value = {
    available
  }
  rewardContent.value = ''
  showSuggest.value = false
}

function clampRedeemCount(n) {
  const available = redeemRow.value?.available || 1
  const num = Math.floor(Number(n))
  if (!Number.isFinite(num)) return Math.min(5, available)
  return Math.max(1, Math.min(available, num))
}
function setRedeemCount(n) {
  redeemCount.value = clampRedeemCount(n)
}
function onRedeemCountInput(e) {
  redeemCount.value = clampRedeemCount(e.target.value)
  e.target.value = redeemCount.value
}
function pickContent(c) {
  rewardContent.value = c
  showSuggest.value = false
}
async function confirmRedeem() {
  const count = clampRedeemCount(redeemCount.value)
  const res = await apiFetch('/api/redeem', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content: rewardContent.value,
      starIds: unredeemedIds.value.slice(0, count)
    })
  })
  const data = await res.json()
  if (!res.ok) return alert(data.message)
  redeemRow.value = null
  await loadAll()
}

const adjustMax = computed(() =>
  adjustReward.value
    ? (adjustReward.value.stars?.length || 5) + (stats.value.available || 0)
    : 1
)
function openAdjust(r) {
  adjustReward.value = r
  adjustCount.value = r.stars?.length || 5
}
function clampAdjust(n) {
  const num = Math.floor(Number(n))
  if (!Number.isFinite(num)) return adjustReward.value ? (adjustReward.value.stars?.length || 5) : 1
  return Math.max(1, Math.min(adjustMax.value, num))
}
function setAdjustCount(n) {
  adjustCount.value = clampAdjust(n)
}
function onAdjustCountInput(e) {
  adjustCount.value = clampAdjust(e.target.value)
  e.target.value = adjustCount.value
}
async function confirmAdjust() {
  const count = clampAdjust(adjustCount.value)
  const res = await apiFetch(`/api/rewards/${adjustReward.value._id}/adjust`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ count })
  })
  const data = await res.json()
  if (!res.ok) return alert(data.message)
  adjustReward.value = null
  await loadAll()
}

onMounted(loadAll)
</script>

<style scoped>
.page { max-width: 860px; margin: 0 auto; padding: 24px 16px calc(60px + env(safe-area-inset-bottom)); width: 100%; }
.header { text-align: center; }
.header h1 { font-size: clamp(20px, 5.5vw, 28px); margin: 0; }
.stats { display: flex; gap: 12px; justify-content: center; margin: 12px 0; flex-wrap: wrap; }
.stat { background: #1e293b; padding: 8px 16px; border-radius: 10px; }
.stat b { color: #facc15; font-size: 20px; }
.actions { display: flex; gap: 10px; justify-content: center; margin-top: 8px; flex-wrap: wrap; }
.tip { color: #94a3b8; font-size: 13px; line-height: 1.6; padding: 0 4px; }
.history-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 16px; }
.rewards-more { justify-content: center; }
.history-label { font-size: 13px; color: #94a3b8; }
.btn.small { min-height: 32px; padding: 6px 12px; font-size: 13px; }
.btn { border: none; border-radius: 10px; padding: 10px 18px; font-size: 15px; min-height: 44px; }
.btn:active { transform: scale(.97); }
.btn.primary { background: #facc15; color: #111; font-weight: bold; }
.btn.primary:disabled { background: #475569; color: #cbd5e1; cursor: not-allowed; }
.btn.warn { background: #f97316; color: #fff; font-weight: bold; }
.btn.warn:disabled { background: #475569; color: #cbd5e1; cursor: not-allowed; }
.btn.ghost { background: #1e293b; color: #e2e8f0; }
.row { display: flex; align-items: center; gap: 12px; background: #1e293b; border-radius: 14px; padding: 14px; margin-top: 12px; min-width: 0; }
.stars { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; flex: 1; min-width: 0; }
.star { width: 100%; min-width: 0; aspect-ratio: 0.9 / 1; min-height: 64px; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: clamp(24px, 7vw, 38px); color: #facc15; text-shadow: 0 0 12px rgba(250,204,21,.6); cursor: pointer; background: #0f172a; border-radius: 12px; padding: 4px 2px; position: relative; overflow: visible; }
.star small { font-size: 11px; color: #94a3b8; text-shadow: none; }
.star.gray { color: #475569; text-shadow: none; filter: grayscale(1); }
.star.empty { color: #334155; cursor: default; }
.star.cell.has-bonus { border: 1px solid rgba(192,132,252,.45); }
.stack { position: relative; display: flex; align-items: center; justify-content: center; width: 100%; height: 54px; }
.layer { position: relative; z-index: 2; margin: 0; width: auto; height: auto; display: inline-block; line-height: 1; color: #facc15; text-shadow: 0 0 12px rgba(250,204,21,.6); }
.layer-bonus { position: absolute; z-index: 1; transform: translate(-50%, -50%); }
.layer-bonus { color: #c084fc; text-shadow: 0 0 14px rgba(192,132,252,.7); }
.star.gray .layer { color: #475569; text-shadow: none; }
.layer.layer-used { color: #475569; text-shadow: none; }
.count-badge { position: absolute; top: -8px; right: -6px; min-width: 22px; height: 22px; padding: 0 5px; border-radius: 11px; background: #f97316; color: #fff; font-size: 12px; font-style: normal; font-weight: bold; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 8px rgba(0,0,0,.4); z-index: 10; }
.bonus-tag { font-style: normal; color: #c084fc; margin-left: 3px; }
.bonus-stat b { color: #c084fc !important; }
.modal-tip { color: #94a3b8; font-size: 14px; margin: 8px 0 0; }
.modal-tip .hl { color: #facc15; font-size: 16px; }
.modal-preview { font-size: 14px; }
.modal-preview .hl { color: #facc15; font-size: 18px; }
.bonus-options { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 12px 0; }
.bonus-opt { background: #0f172a; color: #e2e8f0; border: 1px solid #334155; padding: 10px 4px; font-size: 14px; min-height: 44px; }
.bonus-opt.active { background: #f97316; border-color: #f97316; color: #fff; font-weight: bold; }
.side { width: 150px; flex-shrink: 0; text-align: center; }
.progress { color: #94a3b8; }
.badge { font-size: 13px; color: #86efac; display: inline-block; max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: middle; }
.rewards { margin-top: 28px; }
.rewards h2 { font-size: clamp(17px, 4.5vw, 20px); margin: 0 0 4px; }
.reward-card { background: #1e293b; border-radius: 12px; padding: 12px 16px; margin-top: 8px; word-break: break-all; }
.reward-card .meta { font-size: 12px; color: #94a3b8; margin-top: 4px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.link-btn { background: transparent; border: 1px solid #475569; color: #facc15; border-radius: 6px; padding: 2px 8px; font-size: 12px; cursor: pointer; }
.link-btn:active { transform: scale(.97); }
.empty { text-align: center; color: #94a3b8; margin: 16px 0; }
.mask { position: fixed; inset: 0; background: rgba(0,0,0,.6); display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 50; }
.modal { background: #1e293b; border-radius: 14px; padding: 20px; width: 100%; max-width: 380px; max-height: calc(100dvh - 32px); overflow-y: auto; }
.modal h3 { margin: 0; font-size: clamp(16px, 4.5vw, 18px); }
.modal input { width: 100%; padding: 12px 10px; border-radius: 8px; border: 1px solid #334155; margin: 12px 0; background: #0f172a; color: #fff; font-size: 16px; }
.combo { position: relative; margin-top: 12px; }
.combo input { margin: 0; }
.redeem-count { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
.redeem-count-label { font-size: 14px; color: #cbd5e1; }
.stepper { display: inline-flex; align-items: center; gap: 8px; }
.stepper .step-btn { width: 38px; height: 38px; flex-shrink: 0; border-radius: 8px; border: 1px solid #334155; background: #0f172a; color: #facc15; font-size: 20px; font-weight: bold; line-height: 1; cursor: pointer; }
.stepper .step-btn:disabled { color: #475569; cursor: not-allowed; }
.stepper .step-btn:active:not(:disabled) { transform: scale(.95); }
.stepper .step-input { width: 68px; margin: 0; padding: 8px 6px; text-align: center; font-size: 16px; }
.redeem-count-hint { font-size: 12px; color: #94a3b8; width: 100%; }
.suggest { position: absolute; left: 0; right: 0; top: 100%; z-index: 20; margin: 6px 0 0; padding: 4px; list-style: none; background: #0f172a; border: 1px solid #334155; border-radius: 8px; max-height: 190px; overflow-y: auto; box-shadow: 0 10px 26px rgba(0,0,0,.5); }
.suggest-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px; border-radius: 6px; cursor: pointer; font-size: 14px; color: #e2e8f0; }
.suggest-item:hover, .suggest-item.active { background: #1e293b; color: #facc15; }
.suggest-item em { font-style: normal; color: #94a3b8; font-size: 12px; flex-shrink: 0; }
.tags { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0 0; }
.tag { background: #0f172a; border: 1px solid #334155; color: #cbd5e1; border-radius: 999px; padding: 7px 12px; font-size: 13px; cursor: pointer; }
.tag:active { transform: scale(.97); }
.tag.active { background: #f97316; border-color: #f97316; color: #fff; font-weight: bold; }
.modal-actions { display: flex; gap: 10px; justify-content: flex-end; margin-top: 16px; }
.modal-actions .btn { flex: 1; }
@media (min-width: 641px) {
  .modal-actions .btn { flex: none; }
}

/* 手机端：≤640px */
@media (max-width: 640px) {
  .page { padding: 16px 12px calc(40px + env(safe-area-inset-bottom)); }
  .stats { gap: 8px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .stat { padding: 8px 6px; font-size: 12px; text-align: center; }
  .stat b { font-size: 17px; display: block; margin-top: 2px; }
  .bonus-options { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .actions .btn.primary { flex: 1 1 100%; }
  .actions .btn.ghost { flex: 1; }
  .tip { font-size: 12px; }
  .row { flex-direction: column; align-items: stretch; padding: 12px; gap: 10px; }
  .stars { gap: 6px; }
  .star { border-radius: 10px; min-height: 60px; }
  .stack { height: 44px; }
  .star small { font-size: 10px; transform: scale(.92); }
  .side { width: 100%; }
  .side .btn.warn { width: 100%; padding: 12px; }
  .progress { display: block; text-align: center; font-size: 13px; }
  .badge { max-width: 100%; white-space: normal; display: block; line-height: 1.5; }
  .rewards { margin-top: 20px; }
}

/* 超小屏：≤360px */
@media (max-width: 360px) {
  .stars { gap: 4px; }
  .row { padding: 10px; }
  .btn { font-size: 14px; padding: 10px 14px; }
}
</style>
