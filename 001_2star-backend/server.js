const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/star_app';

app.use(cors());
// 大礼物照片以 dataURL 形式随 JSON 提交，放宽请求体限制
app.use(express.json({ limit: '15mb' }));

// 每累计收集满 GIFT_STEP 颗星，达成一个「大礼物」里程碑
const GIFT_STEP = 100;
const GIFT_PHOTO_MAX = 6;              // 每个大礼物最多保存 6 张照片
const GIFT_PHOTO_TOTAL_MAX = 12 * 1024 * 1024; // 照片 dataURL 总长度上限（约 9MB 原图）

// ---------- Models ----------
const starSchema = new mongoose.Schema({
  acquiredAt: { type: Date, default: Date.now },
  redeemed: { type: Boolean, default: false },
  rewardId: { type: mongoose.Schema.Types.ObjectId, ref: 'Reward', default: null },
  isBonus: { type: Boolean, default: false },
  bonusGroup: { type: String, default: null }
});
const Star = mongoose.model('Star', starSchema);

const rewardSchema = new mongoose.Schema({
  content: { type: String, required: true, trim: true },
  createdAt: { type: Date, default: Date.now },
  stars: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Star' }]
});
const Reward = mongoose.model('Reward', rewardSchema);

// 大礼物：总量每满 100 颗星自动达成一个里程碑，可填写礼物内容并保存照片
const giftSchema = new mongoose.Schema({
  milestone: { type: Number, required: true, unique: true }, // 100, 200, 300 ...
  content: { type: String, default: '', trim: true },        // 大礼物内容/说明
  photos: [{ type: String }],                               // 照片 dataURL 列表
  achievedAt: { type: Date, default: Date.now },             // 达成时间（第 milestone 颗星的获得时间）
  updatedAt: { type: Date, default: Date.now }
});
const Gift = mongoose.model('Gift', giftSchema);

// 按当前总星数补全已达成的大礼物记录（幂等）
async function ensureGifts() {
  const total = await Star.countDocuments();
  const reached = Math.floor(total / GIFT_STEP);
  const existing = await Gift.find().sort({ milestone: 1 });
  if (reached < 1) return existing;
  const have = new Set(existing.map(g => g.milestone));
  const missing = [];
  for (let i = 1; i <= reached; i++) {
    const m = i * GIFT_STEP;
    if (have.has(m)) continue;
    const star = await Star.find().sort({ acquiredAt: 1 }).skip(m - 1).limit(1).lean();
    missing.push({ milestone: m, achievedAt: star[0] ? star[0].acquiredAt : new Date() });
  }
  if (missing.length) {
    try {
      await Gift.insertMany(missing, { ordered: false });
    } catch (e) {
      // 并发下唯一索引冲突忽略即可
      if (e.code !== 11000) throw e;
    }
    return Gift.find().sort({ milestone: 1 });
  }
  return existing;
}

// ---------- Helpers ----------
function dayRange(d = new Date()) {
  const start = new Date(d);
  start.setHours(0, 0, 0, 0);
  const end = new Date(d);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

// ---------- Routes ----------
app.get('/api/health', (req, res) => res.json({ ok: true }));

// 所有星星（含日期、是否灰掉、所属奖励）
app.get('/api/stars', async (req, res) => {
  const stars = await Star.find().sort({ acquiredAt: 1 }).lean();
  const rewards = await Reward.find().lean();
  const rewardMap = Object.fromEntries(rewards.map(r => [String(r._id), r]));
  res.json(stars.map(s => ({
    ...s,
    rewardContent: s.rewardId ? (rewardMap[String(s.rewardId)]?.content || '') : ''
  })));
});

// 打卡：每天限 1 次，基础 1 颗 + 可选额外奖励 0-3 颗
// body.date 支持 'yesterday' 表示补打卡，仅支持补前一天
app.post('/api/checkin', async (req, res) => {
  let bonus = 0;
  if (req.body && req.body.bonus !== undefined) {
    bonus = Number(req.body.bonus);
    if (!Number.isInteger(bonus) || bonus < 0 || bonus > 3) {
      return res.status(400).json({ message: '额外奖励只能是 0-3 颗' });
    }
  }
  const dateParam = req.body && req.body.date;
  if (dateParam !== undefined && dateParam !== 'today' && dateParam !== 'yesterday') {
    return res.status(400).json({ message: '仅支持补打卡前一天' });
  }
  const isMakeup = dateParam === 'yesterday';
  const target = new Date();
  if (isMakeup) target.setDate(target.getDate() - 1);
  const now = new Date();
  // 补打卡时把打卡时间落在前一天同一时刻，保证归入前一天格子
  if (isMakeup) now.setDate(now.getDate() - 1);
  const { start, end } = dayRange(target);
  const existed = await Star.findOne({ acquiredAt: { $gte: start, $lte: end } });
  if (existed) {
    return res.status(400).json({ message: isMakeup ? '昨天已经打过卡了，无需补卡' : '今天已经打过卡了，明天再来吧' });
  }
  const bonusGroup = new mongoose.Types.ObjectId().toString();
  const docs = [{ acquiredAt: now, isBonus: false, bonusGroup }];
  for (let i = 0; i < bonus; i++) {
    docs.push({ acquiredAt: now, isBonus: true, bonusGroup });
  }
  const stars = await Star.insertMany(docs);
  res.json({ stars, base: 1, bonus });
});

// 兑换：前端传 starIds（可选 1 ~ 可用颗数）+ content；若不传 starIds 则自动取最早的 5 颗未兑换
app.post('/api/redeem', async (req, res) => {
  const { content, starIds } = req.body;
  if (!content || !String(content).trim()) {
    return res.status(400).json({ message: '请输入奖励内容' });
  }
  let stars;
  if (Array.isArray(starIds)) {
    if (starIds.length < 1) return res.status(400).json({ message: '至少需要1颗星星才能兑换' });
    stars = await Star.find({ _id: { $in: starIds }, redeemed: false });
    if (stars.length !== starIds.length) return res.status(400).json({ message: '所选星星中有已兑换的，请刷新重试' });
  } else {
    stars = await Star.find({ redeemed: false }).sort({ acquiredAt: 1 }).limit(5);
    if (stars.length < 1) return res.status(400).json({ message: '可用星星不足1颗' });
  }
  const reward = await Reward.create({
    content: String(content).trim(),
    stars: stars.map(s => s._id)
  });
  await Star.updateMany(
    { _id: { $in: stars.map(s => s._id) } },
    { $set: { redeemed: true, rewardId: reward._id } }
  );
  res.json(reward);
});

// 奖励列表
app.get('/api/rewards', async (req, res) => {
  const rewards = await Reward.find().sort({ createdAt: -1 }).populate('stars');
  res.json(rewards);
});

// 调整某次兑换使用的星星数量：减少则退回多余的星星（按获得时间保留最早的），增加则补入最早的未兑换星星
app.post('/api/rewards/:id/adjust', async (req, res) => {
  const count = Number(req.body && req.body.count);
  if (!Number.isInteger(count) || count < 1) {
    return res.status(400).json({ message: '星星数量至少为1颗' });
  }
  const reward = await Reward.findById(req.params.id);
  if (!reward) return res.status(404).json({ message: '兑换记录不存在' });
  const currentIds = reward.stars.map(s => String(s));
  const currentStars = await Star.find({ _id: { $in: currentIds } }).sort({ acquiredAt: 1 });
  let nextStars = currentStars;
  if (count < currentStars.length) {
    // 退回多余的星星（保留最早获得的 count 颗）
    const keep = currentStars.slice(0, count);
    const release = currentStars.slice(count);
    await Star.updateMany(
      { _id: { $in: release.map(s => s._id) } },
      { $set: { redeemed: false, rewardId: null } }
    );
    nextStars = keep;
  } else if (count > currentStars.length) {
    const need = count - currentStars.length;
    const extra = await Star.find({ redeemed: false }).sort({ acquiredAt: 1 }).limit(need);
    if (extra.length < need) {
      return res.status(400).json({ message: `可用星星不足，最多只能调整到 ${currentStars.length + extra.length} 颗` });
    }
    await Star.updateMany(
      { _id: { $in: extra.map(s => s._id) } },
      { $set: { redeemed: true, rewardId: reward._id } }
    );
    nextStars = [...currentStars, ...extra].sort((a, b) => new Date(a.acquiredAt) - new Date(b.acquiredAt));
  }
  reward.stars = nextStars.map(s => s._id);
  await reward.save();
  res.json(reward);
});

// 统计：一共收集多少颗
app.get('/api/stats', async (req, res) => {
  const total = await Star.countDocuments();
  const redeemed = await Star.countDocuments({ redeemed: true });
  const bonus = await Star.countDocuments({ isBonus: true });
  const rewards = await Reward.countDocuments();
  const { start, end } = dayRange();
  const checkedToday = await Star.exists({ acquiredAt: { $gte: start, $lte: end } });
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yd = dayRange(yesterday);
  const checkedYesterday = await Star.exists({ acquiredAt: { $gte: yd.start, $lte: yd.end } });
  res.json({
    total,                    // 一共收集了多少颗
    redeemed,                 // 已兑换（灰掉）的数量
    available: total - redeemed, // 可用于兑换的数量
    rewards,                  // 兑换次数
    bonus,                    // 奖励星总数
    base: total - bonus,       // 基础打卡星总数
    milestones: Math.floor(total / GIFT_STEP), // 已达成的大礼物数
    checkedToday: !!checkedToday,
    checkedYesterday: !!checkedYesterday
  });
});

// 大礼物里程碑列表：每满 100 颗自动生成一条，返回进度与各里程碑内容/照片
app.get('/api/gifts', async (req, res) => {
  const gifts = await ensureGifts();
  const total = await Star.countDocuments();
  const nextMilestone = (Math.floor(total / GIFT_STEP) + 1) * GIFT_STEP;
  res.json({
    total,
    step: GIFT_STEP,
    nextMilestone,
    remaining: nextMilestone - total,
    gifts
  });
});

// 更新某个大礼物的内容与照片（photos 传完整列表，传 [] 即清空）
app.post('/api/gifts/:id', async (req, res) => {
  const body = req.body || {};
  let gift;
  try {
    gift = await Gift.findById(req.params.id);
  } catch (e) {
    return res.status(404).json({ message: '大礼物记录不存在' });
  }
  if (!gift) return res.status(404).json({ message: '大礼物记录不存在' });
  if (body.content !== undefined) {
    gift.content = String(body.content).trim().slice(0, 500);
  }
  if (body.photos !== undefined) {
    if (!Array.isArray(body.photos)) return res.status(400).json({ message: 'photos 必须是数组' });
    if (body.photos.length > GIFT_PHOTO_MAX) {
      return res.status(400).json({ message: `最多保存 ${GIFT_PHOTO_MAX} 张照片` });
    }
    const bad = body.photos.some(p => typeof p !== 'string' || !/^data:image\/(png|jpe?g|webp|gif);base64,/.test(p));
    if (bad) return res.status(400).json({ message: '照片格式不支持' });
    const totalLen = body.photos.reduce((n, p) => n + p.length, 0);
    if (totalLen > GIFT_PHOTO_TOTAL_MAX) {
      return res.status(400).json({ message: '照片总大小过大，请减少数量后重试' });
    }
    gift.photos = body.photos;
  }
  gift.updatedAt = new Date();
  await gift.save();
  res.json(gift);
});

// 仅开发/演示用：清空
app.delete('/api/reset', async (req, res) => {
  await Star.deleteMany({});
  await Reward.deleteMany({});
  await Gift.deleteMany({});
  res.json({ ok: true });
});

mongoose.connect(MONGO_URI).then(() => {
  console.log('MongoDB connected');
  app.listen(PORT, () => console.log(`Backend listening on ${PORT}`));
}).catch(err => {
  console.error('Mongo connect failed:', err.message);
  process.exit(1);
});
