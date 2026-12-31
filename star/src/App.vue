<template>
  <div class="page">
    <header class="header">
      <h1>⭐ 打卡集星星</h1>
      <div class="stats">
        <div class="stat">一共收集 <b>{{ stats.total }}</b> 颗</div>
        <div class="stat">可兑换 <b>{{ stats.available }}</b> 颗</div>
        <div class="stat redeemed-stat">已兑换 <b>{{ stats.rewards }}</b> 次</div>
        <div class="stat bonus-stat">奖励星 <b>{{ stats.bonus || 0 }}</b> 颗</div>
      </div>
      <div class="actions">
        <button class="btn primary" :disabled="stats.checkedToday || loading" @click="openCheckin('today')">
          {{ stats.checkedToday ? '今日已打卡 ✅' : '今日打卡 +1 ⭐' }}
        </button>
        <button class="btn warn" :disabled="stats.available < 1" @click="openRedeem">换取 🎁</button>
      </div>
    </header>

    <main>
      <h2 class="module-title">📅 打卡记录</h2>
      <div v-if="stars.length === 0" class="empty">还没有星星，快点击上方打卡开始收集吧～</div>

      <div v-else class="history-bar">
        <span class="history-label">{{ showHistory ? '全部打卡记录' : '本周打卡' }}</span>
        <button v-if="!yesterdayInWeek && !stats.checkedYesterday" class="btn ghost small" @click="openCheckin('yesterday')">
          补打卡（昨天）
        </button>
        <button class="btn ghost small" @click="showHistory = !showHistory">
          {{ showHistory ? '收起往期' : `查看往期（还有${historyCount}期）` }}
        </button>
      </div>

      <!-- 二维展示：本周与往期都按周一~周日对齐，每行 7 格 -->
      <div v-for="(row, rowIndex) in rows" :key="rowIndex" class="row">
        <div class="stars-col">
          <div v-if="row.weekGrid" class="week-header">
            <span
              v-for="(d, di) in weekDays"
              :key="d"
              :class="{ today: isTodaySlot(row, di) }"
            >{{ d }}<em v-if="isTodaySlot(row, di)" class="today-tag">今天</em></span>
          </div>
          <div class="stars" :class="{ 'week-grid': row.weekGrid }">
          <div
            v-for="(c, i) in row.slots"
            :key="i"
            class="star cell"
            :class="{ gray: c && c.allRedeemed, empty: !c, 'has-bonus': c && c.bonusCount > 0 && !c.allRedeemed }"
            :title="c ? formatDate(c.date) : '待收集'"
            @click="c && openDetail(c)"
          >
            <template v-if="c">
              <i v-if="c.total > 1" class="count-badge">{{ c.total }}</i>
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
            <template v-else-if="isYesterdaySlot(row, i) && !stats.checkedYesterday">
              <button class="makeup-btn" :disabled="loading" @click.stop="openCheckin('yesterday')">补打卡</button>
            </template>
            <template v-else>
              <span class="placeholder">☆</span>
            </template>
          </div>
        </div>
        </div>
        <div class="side">
          <template v-if="row.status === 'redeemed'">
            <span class="badge">已换：{{ row.rewardContent }}</span>
          </template>
          <template v-else>
            <span class="progress">{{ row.filled }}/{{ row.slots.length }}格 · {{ row.remainingCount }}颗</span>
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

    <!-- 大礼物：总量每满 100 颗星达成一个里程碑，可填写礼物内容并保存照片 -->
    <section class="gifts">
      <h2>🏆 大礼物（每满 {{ GIFT_STEP }} 颗）</h2>
      <div class="gift-progress">
        <div class="progress-track"><i :style="{ width: giftProgress + '%' }"></i></div>
        <span class="progress-text">
          已收集 <b>{{ stats.total }}</b> 颗，距累计 <b>{{ nextMilestone }}</b> 颗的大礼物还差 <b class="hl">{{ remainingToGift }}</b> 颗
        </span>
      </div>
      <div v-if="gifts.length === 0" class="empty">还没攒满 {{ GIFT_STEP }} 颗，继续加油～</div>
      <div v-for="g in gifts" :key="g._id" class="gift-card">
        <div class="gift-head">
          <div class="gift-title">
            <b>🎁 累计 {{ g.milestone }} 颗大礼物</b>
            <span class="gift-date">{{ formatDate(g.achievedAt) }}</span>
          </div>
          <button class="link-btn" @click="openGiftEdit(g)">编辑 / 存照片</button>
        </div>
        <div class="gift-content" :class="{ placeholder: !g.content }">
          {{ g.content || '还没有填写礼物内容，点击「编辑 / 存照片」写下来吧' }}
        </div>
        <div v-if="g.photos && g.photos.length" class="gift-photos">
          <img
            v-for="(p, i) in g.photos"
            :key="i"
            :src="p"
            class="gift-photo"
            alt="大礼物照片"
            @click="giftPreview = p"
          />
        </div>
      </div>
    </section>

    <p class="tip">规则：每天打卡得 1 颗星星，可选额外奖励 1-3 颗（同格重叠展示） · 有可兑换星星即可点击「换取」（可选择 1 到可用颗数，默认 5 颗，按最早攒下的顺序消耗，剩下的继续累积） · 换取后星星变灰</p>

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
        <h3>{{ checkinDate === 'yesterday' ? '补打卡（昨天）⭐' : '今日打卡 ⭐' }}</h3>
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
    <!-- 编辑大礼物：填写内容 + 上传/删除照片 -->
    <div v-if="giftEdit !== null" class="mask" @click.self="giftEdit = null">
      <div class="modal">
        <h3>🎁 累计 {{ giftEdit.milestone }} 颗大礼物</h3>
        <p class="modal-tip">写下这份大礼物是什么（比如：一顿大餐、一趟旅行）</p>
        <textarea
          v-model="giftContent"
          class="gift-textarea"
          rows="3"
          maxlength="500"
          placeholder="例如：攒满 100 颗，奖励自己一场说走就走的旅行"
        ></textarea>
        <div class="gift-photos gift-edit-photos">
          <div v-for="(p, i) in giftPhotos" :key="i" class="gift-photo-wrap">
            <img :src="p" alt="大礼物照片" @click="giftPreview = p" />
            <button class="photo-del" @click.stop="giftPhotos.splice(i, 1)">×</button>
          </div>
          <label v-if="giftPhotos.length < GIFT_PHOTO_MAX" class="gift-add">
            <input type="file" accept="image/*" multiple @change="onGiftPhotosPick" />
            <span>＋ 照片</span>
          </label>
        </div>
        <p class="modal-tip">最多 {{ GIFT_PHOTO_MAX }} 张，图片会自动压缩后保存</p>
        <div class="modal-actions">
          <button class="btn ghost" @click="giftEdit = null">取消</button>
          <button class="btn primary" :disabled="giftSaving" @click="saveGift">
            {{ giftSaving ? '保存中…' : '保存' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 照片大图预览 -->
    <div v-if="giftPreview" class="mask" @click="giftPreview = null">
      <img :src="giftPreview" class="preview-img" alt="大礼物照片" />
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { devFetch } from './devMock'

// 本地 dev 环境后端接口不可用时用 localStorage 模拟；线上构建始终走真实接口
// 接口前缀跟随构建基路径：根路径部署为 ''（→ /api/...），子路径部署（如 /star/）为 '/star'
const API_BASE = import.meta.env.BASE_URL.replace(/\/$/, '')
const apiFetch = (url, options) => (import.meta.env.DEV ? devFetch(url, options) : fetch(API_BASE + url, options))

const stars = ref([])
const rewards = ref([])
const stats = ref({ total: 0, available: 0, redeemed: 0, rewards: 0, bonus: 0, base: 0, checkedToday: false, checkedYesterday: false })
const loading = ref(false)
const detail = ref(null)
const redeemRow = ref(null)
const redeemCount = ref(5)
const rewardContent = ref('')
const showSuggest = ref(false)
const checkinModal = ref(false)
const checkinDate = ref('today')
const bonusPick = ref(0)
const adjustReward = ref(null)
const adjustCount = ref(1)
const showHistory = ref(false)
const showAllRewards = ref(false)
const weekDays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

// 大礼物：总量每满 100 颗星达成一个里程碑，可填写内容并保存照片
// 本地开发（DEV）时步长用 2 方便预览效果；线上构建固定为 100，不受影响
const GIFT_STEP = import.meta.env.DEV ? 2 : 100
const GIFT_PHOTO_MAX = 6
const gifts = ref([])
const giftEdit = ref(null)
const giftContent = ref('')
const giftPhotos = ref([])
const giftSaving = ref(false)
const giftPreview = ref(null)

const nextMilestone = computed(() => (Math.floor((stats.value.total || 0) / GIFT_STEP) + 1) * GIFT_STEP)
const remainingToGift = computed(() => nextMilestone.value - (stats.value.total || 0))
const giftProgress = computed(() => (((stats.value.total || 0) % GIFT_STEP) / GIFT_STEP) * 100)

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

function dateKey(d) {
  const dt = new Date(d)
  return `${dt.getFullYear()}-${dt.getMonth() + 1}-${dt.getDate()}`
}

// 昨天（仅支持补打卡前一天）
const yesterdayKey = computed(() => {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return dateKey(d)
})
// 昨天是否落在本周格子里（周一打开页面时昨天属于上一周）
const yesterdayInWeek = computed(() => {
  const [y, m, day] = yesterdayKey.value.split('-').map(Number)
  return new Date(y, m - 1, day).getTime() >= startOfWeek().getTime()
})
// 判断某一行第 i 个格子是否就是昨天
function isYesterdaySlot(row, i) {
  if (!row.weekStart) return false
  const d = new Date(row.weekStart)
  d.setDate(d.getDate() + i)
  return dateKey(d) === yesterdayKey.value
}
// 今天（用于星期表头标识）：仅本周那一行显示
const todayKey = computed(() => dateKey(new Date()))
function isTodaySlot(row, i) {
  if (!row.weekStart) return false
  const d = new Date(row.weekStart)
  d.setDate(d.getDate() + i)
  return dateKey(d) === todayKey.value
}

// 本周按周一~周日生成 7 个槽位，打卡记录落在对应星期上（未打卡的星期留空）
const weekSlots = computed(() => {
  const start = startOfWeek()
  const map = new Map()
  for (const s of stars.value) {
    const t = new Date(s.acquiredAt)
    if (t.getTime() < start.getTime() || t.getTime() >= start.getTime() + 7 * 24 * 3600 * 1000) continue
    const key = dateKey(s.acquiredAt)
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(s)
  }
  const slots = []
  for (let i = 0; i < 7; i++) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    const group = map.get(dateKey(d)) || []
    if (group.length === 0) {
      slots.push(null)
      continue
    }
    const sorted = [...group].sort((a, b) => (a.isBonus ? 1 : -1))
    slots.push({
      key: sorted[0].bonusGroup || String(sorted[0]._id),
      stars: sorted,
      date: sorted[0].acquiredAt,
      total: sorted.length,
      bonusCount: sorted.filter(s => s.isBonus).length,
      allRedeemed: sorted.every(s => s.redeemed),
      anyRedeemed: sorted.some(s => s.redeemed),
      rewardContent: sorted.find(s => s.rewardContent)?.rewardContent || ''
    })
  }
  return slots
})

// 换取记录默认只展示最近 3 条
const visibleRewards = computed(() =>
  showAllRewards.value ? rewards.value : rewards.value.slice(0, 3)
)

// 按获得顺序列出所有未兑换星星 id（每次兑换只消耗最早的 5 颗，剩余继续累积）
const unredeemedIds = computed(() =>
  cells.value.flatMap(c => c.stars).filter(s => !s.redeemed).map(s => s._id)
)

// 往期按周一~周日对齐，每周一行 7 格；
// 「换取」状态落在第 1 颗未兑换星所在的周
const rows = computed(() => {
  if (!showHistory.value) {
    const slots = weekSlots.value
    const weekStars = slots.filter(Boolean).flatMap(c => c.stars)
    return [{
      slots,
      status: 'collecting',
      rewardContent: '',
      filled: slots.filter(Boolean).length,
      remainingCount: weekStars.filter(s => !s.redeemed).length,
      weekGrid: true,
      weekStart: startOfWeek().getTime()
    }]
  }
  const list = cells.value
  // 找到第 1 颗未兑换星所在格，进而确定所在周
  let need = 1
  let redeemCell = null
  for (const c of list) {
    const n = c.stars.filter(s => !s.redeemed).length
    if (n >= need) { redeemCell = c; break }
    need -= n
  }
  const redeemWeekStart = redeemCell ? startOfWeek(new Date(redeemCell.date)).getTime() : -1
  // 按周一为起点把打卡格分到各周
  const weekMap = new Map()
  for (const c of list) {
    const ws = startOfWeek(new Date(c.date)).getTime()
    if (!weekMap.has(ws)) weekMap.set(ws, [])
    weekMap.get(ws).push(c)
  }
  const weekKeys = [...weekMap.keys()].sort((a, b) => a - b)
  const out = []
  for (const ws of weekKeys) {
    const group = weekMap.get(ws)
    // 同一天可能存在多条历史记录（老数据无 bonusGroup），合并到同一格，避免互相覆盖
    const dayMap = new Map()
    for (const c of group) {
      const k = dateKey(c.date)
      const exist = dayMap.get(k)
      if (!exist) {
        dayMap.set(k, c)
        continue
      }
      const merged = [...exist.stars, ...c.stars].sort((a, b) => (a.isBonus ? 1 : -1))
      dayMap.set(k, {
        ...exist,
        stars: merged,
        total: merged.length,
        bonusCount: merged.filter(s => s.isBonus).length,
        allRedeemed: merged.every(s => s.redeemed),
        anyRedeemed: merged.some(s => s.redeemed),
        rewardContent: exist.rewardContent || c.rewardContent
      })
    }
    const slots = []
    for (let i = 0; i < 7; i++) {
      const d = new Date(ws)
      d.setDate(d.getDate() + i)
      slots.push(dayMap.get(dateKey(d)) || null)
    }
    const allStars = group.flatMap(c => c.stars)
    const remainingCount = allStars.filter(s => !s.redeemed).length
    let status = 'collecting'
    let rewardContent = ''
    if (allStars.length > 0 && remainingCount === 0) {
      status = 'redeemed'
      const contents = [...new Set(allStars.map(s => s.rewardContent).filter(Boolean))]
      rewardContent = contents.length > 1 ? `共${contents.length}次兑换` : (contents[0] || '')
    } else if (ws === redeemWeekStart) {
      status = 'redeemable'
    }
    out.push({
      slots,
      status,
      rewardContent,
      filled: dayMap.size,
      remainingCount,
      weekGrid: true,
      weekStart: ws
    })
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
  const [s, r, st, g] = await Promise.all([
    apiFetch('/api/stars').then(r => r.json()),
    apiFetch('/api/rewards').then(r => r.json()),
    apiFetch('/api/stats').then(r => r.json()),
    apiFetch('/api/gifts').then(r => r.json())
  ])
  stars.value = s
  rewards.value = r
  stats.value = st
  gifts.value = g.gifts || []
}

async function checkin() {
  loading.value = true
  try {
    const res = await apiFetch('/api/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bonus: bonusPick.value, date: checkinDate.value })
    })
    const data = await res.json()
    if (!res.ok) return alert(data.message)
    checkinModal.value = false
    await loadAll()
  } finally {
    loading.value = false
  }
}

function openCheckin(date = 'today') {
  checkinDate.value = date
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
  // 选择了换取记录中的条目：用该记录消耗的星星数量填充「使用星星数量」
  const target = String(c).trim()
  const matched = rewards.value
    .filter(r => String(r.content || '').trim() === target)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0]
  if (matched) setRedeemCount(matched.stars?.length || 5)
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

// 将图片压缩为 JPEG dataURL（最长边 1280px），避免原图过大
function compressImage(file, maxSide = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('图片加载失败'))
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        canvas.getContext('2d').drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/jpeg', quality))
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

function openGiftEdit(g) {
  giftEdit.value = g
  giftContent.value = g.content || ''
  giftPhotos.value = [...(g.photos || [])]
}

async function onGiftPhotosPick(e) {
  const files = [...(e.target.files || [])]
  e.target.value = ''
  for (const f of files) {
    if (!f.type || !f.type.startsWith('image/')) continue
    if (giftPhotos.value.length >= GIFT_PHOTO_MAX) {
      alert(`最多保存 ${GIFT_PHOTO_MAX} 张照片`)
      break
    }
    try {
      const dataUrl = await compressImage(f)
      giftPhotos.value.push(dataUrl)
    } catch {
      alert(`图片处理失败：${f.name}`)
    }
  }
}

async function saveGift() {
  giftSaving.value = true
  try {
    const res = await apiFetch(`/api/gifts/${giftEdit.value._id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: giftContent.value.trim(), photos: giftPhotos.value })
    })
    const data = await res.json()
    if (!res.ok) return alert(data.message)
    giftEdit.value = null
    await loadAll()
  } finally {
    giftSaving.value = false
  }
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
.tip { color: #94a3b8; font-size: 13px; line-height: 1.6; padding: 14px 4px 0; margin-top: 20px; border-top: 1px dashed #334155; text-align: center; }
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
.row { display: flex; align-items: center; gap: 14px; background: #1e293b; border-radius: 14px; padding: 16px; margin-top: 16px; min-width: 0; }
.stars { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; flex: 1; min-width: 0; align-items: start; }
.stars-col { flex: 1; min-width: 0; }
.week-header { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; text-align: center; font-size: 12px; color: #94a3b8; }
.week-header span.today { color: #fbbf24; font-weight: 700; }
.week-header .today-tag { display: inline-block; margin-left: 3px; padding: 0 4px; border-radius: 6px; background: rgba(245,158,11,.2); border: 1px solid rgba(245,158,11,.5); color: #fbbf24; font-size: 10px; font-style: normal; line-height: 1.5; vertical-align: 1px; }
.stars.week-grid { grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 10px; }
.star { width: 100%; min-width: 0; box-sizing: border-box; aspect-ratio: 0.9 / 1; min-height: 64px; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: clamp(24px, 7vw, 38px); color: #facc15; text-shadow: 0 0 12px rgba(250,204,21,.6); cursor: pointer; background: #0f172a; border-radius: 12px; padding: 4px 2px; position: relative; overflow: visible; }
.star.cell:not(.empty) { justify-content: flex-end; padding-top: 4px; padding-bottom: 14px; }
.star small { display: block; max-width: 100%; font-size: 11px; color: #94a3b8; text-shadow: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.star.gray { color: #d4b73c; text-shadow: none; opacity: .72; }
.star.empty { color: #334155; cursor: default; margin: 0; }
.makeup-btn { font-size: 11px; line-height: 1.2; padding: 4px 6px; border-radius: 8px; border: 1px dashed #f59e0b; background: rgba(245,158,11,.12); color: #fbbf24; cursor: pointer; white-space: nowrap; }
.makeup-btn:hover { background: rgba(245,158,11,.22); }
.makeup-btn:disabled { opacity: .5; cursor: not-allowed; }
.star.cell.has-bonus { box-shadow: inset 0 0 0 1px rgba(192,132,252,.2); }
.stack { position: relative; display: flex; align-items: center; justify-content: center; width: 100%; height: 54px; flex-shrink: 0; }
.layer { position: relative; z-index: 2; margin: 0; width: auto; height: auto; display: inline-block; line-height: 1; color: #facc15; text-shadow: 0 0 12px rgba(250,204,21,.6); }
.layer-bonus { position: absolute; z-index: 1; transform: translate(-50%, -50%); }
.layer-bonus { color: #a78bfa; opacity: .5; text-shadow: none; }
.star.gray .layer { color: #d4b73c; text-shadow: none; }
.star.gray .layer-bonus { color: #d4b73c; }
.layer.layer-used { color: #d4b73c; opacity: .7; text-shadow: none; }
.layer.layer-bonus.layer-used { color: #d4b73c; }
.count-badge { position: absolute; top: -7px; right: -6px; height: 12px; padding: 1px 5px; border-radius: 11px; background: #f97316; color: #fff; font-size: 12px; font-style: normal; font-weight: bold; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 8px rgba(0, 0, 0, .4); z-index: 10; }
.bonus-tag { font-style: normal; color: #9d8bc4; opacity: .7; margin-left: 3px; }
.bonus-stat b { color: #b9a6e0 !important; }
.redeemed-stat b { color: #b9a6e0 !important; }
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
/* 模块分区：打卡 / 换取记录 / 大礼物 各自独立面板，标题带色条，彼此明显区分 */
main, .rewards, .gifts { background: #131c2e; border: 1px solid #2a3a55; border-radius: 16px; padding: 16px; margin-top: 20px; }
.module-title, .rewards h2, .gifts h2 { font-size: clamp(16px, 4.5vw, 19px); margin: 0 0 10px; padding-left: 10px; border-left: 4px solid #facc15; line-height: 1.25; }
.gift-progress { background: #1e293b; border-radius: 12px; padding: 12px 16px; }
.progress-track { height: 10px; border-radius: 999px; background: #0f172a; overflow: hidden; }
.progress-track i { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, #f97316, #facc15); transition: width .3s ease; }
.progress-text { display: block; margin-top: 8px; font-size: 13px; color: #94a3b8; line-height: 1.6; }
.progress-text b { color: #facc15; }
.progress-text .hl { color: #f97316; font-size: 15px; }
.gift-card { background: #1e293b; border-radius: 12px; padding: 12px 16px; margin-top: 8px; }
.gift-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.gift-title { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; min-width: 0; }
.gift-title b { color: #facc15; }
.gift-date { font-size: 12px; color: #94a3b8; }
.gift-content { margin-top: 6px; font-size: 14px; color: #e2e8f0; white-space: pre-wrap; word-break: break-word; }
.gift-content.placeholder { color: #64748b; font-size: 13px; }
.gift-photos { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.gift-photo { width: 84px; height: 84px; object-fit: cover; border-radius: 8px; border: 1px solid #334155; cursor: zoom-in; background: #0f172a; }
.gift-edit-photos { margin-top: 12px; }
.gift-photo-wrap { position: relative; }
.gift-photo-wrap img { width: 84px; height: 84px; object-fit: cover; border-radius: 8px; border: 1px solid #334155; cursor: zoom-in; display: block; background: #0f172a; }
.photo-del { position: absolute; top: -6px; right: -6px; width: 22px; height: 22px; border-radius: 50%; border: none; background: #ef4444; color: #fff; font-size: 14px; line-height: 1; cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0; }
.gift-add { width: 84px; height: 84px; border-radius: 8px; border: 1px dashed #475569; display: flex; align-items: center; justify-content: center; color: #94a3b8; font-size: 13px; cursor: pointer; background: #0f172a; box-sizing: border-box; }
.modal .gift-add input { display: none; margin: 0; padding: 0; }
.gift-textarea { width: 100%; box-sizing: border-box; margin-top: 12px; padding: 10px; border-radius: 8px; border: 1px solid #334155; background: #0f172a; color: #fff; font-size: 15px; resize: vertical; font-family: inherit; line-height: 1.5; }
.preview-img { max-width: 100%; max-height: 100%; border-radius: 10px; box-shadow: 0 10px 40px rgba(0,0,0,.6); }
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
  .page { padding: 12px 12px calc(40px + env(safe-area-inset-bottom)); }
  .stats { gap: 6px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin: 8px 0; }
  .stat { padding: 5px 2px; font-size: 11px; text-align: center; border-radius: 8px; line-height: 1.3; }
  .stat b { font-size: 15px; display: block; margin-top: 1px; }
  .bonus-options { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .actions { flex-wrap: nowrap; gap: 6px; margin-top: 6px; }
  .actions .btn { flex: 1 1 0; min-width: 0; padding: 8px 4px; font-size: 13px; min-height: 40px; white-space: nowrap; }
  .tip { font-size: 12px; margin-top: 18px; }
  .row { flex-direction: column; align-items: stretch; padding: 12px; gap: 12px; margin-top: 12px; }
  .stars { gap: 6px; }
  .week-header { gap: 6px; font-size: 11px; margin-bottom: 10px; }
  .stars.week-grid { gap: 6px; }
  .stars.week-grid .star { min-height: 54px; font-size: clamp(16px, 5vw, 24px); }
  .stars.week-grid .star.cell:not(.empty) { padding-top: 2px; padding-bottom: 4px; }
  .stars.week-grid .stack { height: 30px; }
  .star { border-radius: 10px; min-height: 60px; }
  .stack { height: 44px; }
  .star small { font-size: 10px; transform: scale(.92); }
  .side { width: 100%; }
  .side .btn.warn { width: 100%; padding: 12px; }
  .progress { display: block; text-align: center; font-size: 13px; }
  .badge { max-width: 100%; white-space: normal; display: block; line-height: 1.5; }
  main, .rewards, .gifts { padding: 12px; margin-top: 14px; }
}

/* 超小屏：≤360px */
@media (max-width: 360px) {
  .stars { gap: 4px; }
  .row { padding: 10px; }
  .btn { font-size: 14px; padding: 10px 14px; }
}
</style>
