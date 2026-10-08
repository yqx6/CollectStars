const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/paiban_app';

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// ---------- 班种常量（与图片一致） ----------
const SHIFTS = [
  { key: 'A',      name: 'A班', times: ['8:00-20:00'],                 color: '#ef4444' },
  { key: 'P',      name: 'P班', times: ['8:00-12:00', '14:30-18:00'],   color: '#3b82f6' },
  { key: 'P1',     name: 'P1班', times: ['8:00-18:00'],                color: '#06b6d4' },
  { key: 'OFFICE', name: '办公', times: ['8:00-12:00', '14:00-17:30'], color: '#22c55e' },
  { key: 'ZW',     name: '总务', times: ['8:00-12:00', '14:30-18:00'], color: '#f97316' },
  { key: 'XZ',     name: '行政', times: ['8:00-12:00', '14:00-17:30'], color: '#a855f7' },
  { key: 'N1',     name: 'N1班', times: ['0:00-8:00'],                 color: '#1d4ed8' },
  { key: 'N2',     name: 'N2班', times: ['18:00-24:00'],                color: '#7c3aed' },
  { key: 'DN',     name: '大夜', times: ['20:00-2:00', '6:00-8:00'],    color: '#b45309' },
  { key: 'XIU',    name: '休', times: ['全天休息'],                     color: '#64748b' }
];
const SHIFT_KEYS = SHIFTS.map(s => s.key);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function todayStr() {
  const d = new Date();
  return toStr(d);
}
function toStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function addDays(str, n) {
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + n);
  return toStr(dt);
}
function isValidDate(s) {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

// ---------- Models ----------
const scheduleSchema = new mongoose.Schema({
  date: { type: String, required: true, unique: true, match: DATE_RE },
  shift: { type: String, required: true, enum: SHIFT_KEYS },
  note: { type: String, default: '' }
}, { timestamps: true });
const Schedule = mongoose.model('Schedule', scheduleSchema);

// 图片导入幂等账本：同一 contentHash 只入库一次，重复上传直接返回上次结果
const importSchema = new mongoose.Schema({
  hash: { type: String, required: true, unique: true },
  count: { type: Number, default: 0 },
  dates: { type: [String], default: [] },
  source: { type: String, default: '' }
}, { timestamps: true });
const SchedImport = mongoose.model('SchedImport', importSchema);

// ---------- Routes ----------
app.get('/api/health', (req, res) => res.json({ ok: true }));

app.get('/api/shifts', (req, res) => res.json(SHIFTS));

app.get('/api/schedules', async (req, res) => {
  try {
    let { from, to } = req.query;
    if (!from || !isValidDate(from)) from = todayStr();
    if (!to || !isValidDate(to)) to = addDays(from, 29);
    if (from > to) return res.status(400).json({ message: 'from 不能晚于 to' });
    const list = await Schedule.find({ date: { $gte: from, $lte: to } }).sort({ date: 1 }).lean();
    res.json(list);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

app.put('/api/schedules/:date', async (req, res) => {
  try {
    const { date } = req.params;
    const { shift, note } = req.body || {};
    if (!isValidDate(date)) return res.status(400).json({ message: '日期格式须为 YYYY-MM-DD' });
    if (!SHIFT_KEYS.includes(shift)) return res.status(400).json({ message: '班种不合法' });
    const doc = await Schedule.findOneAndUpdate(
      { date },
      { $set: { shift, note: String(note || '').slice(0, 100) } },
      { new: true, upsert: true, runValidators: true }
    );
    res.json(doc);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

app.delete('/api/schedules/:date', async (req, res) => {
  try {
    const { date } = req.params;
    if (!isValidDate(date)) return res.status(400).json({ message: '日期格式须为 YYYY-MM-DD' });
    await Schedule.findOneAndDelete({ date });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

app.get('/api/imports/:hash', async (req, res) => {
  try {
    const doc = await SchedImport.findOne({ hash: req.params.hash }).lean();
    if (!doc) return res.json({ exists: false });
    res.json({ exists: true, import: doc });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

app.post('/api/schedules/batch', async (req, res) => {
  try {
    const { items, contentHash, source } = req.body || {};
    if (!Array.isArray(items) || items.length === 0)
      return res.status(400).json({ message: 'items 不能为空' });
    if (items.length > 93)
      return res.status(400).json({ message: '单次最多 93 条' });
    const hash = String(contentHash || '').slice(0, 128);
    if (hash) {
      const prev = await SchedImport.findOne({ hash }).lean();
      if (prev) return res.json({ duplicate: true, import: prev, message: '该图已导入过，已幂等跳过' });
    }
    const norm = [];
    for (const it of items) {
      const date = String(it && it.date || '');
      const rawShift = String((it && it.shift) || '').toUpperCase();
      const isDelete = it.action === 'delete' || rawShift === '__DELETE__' || rawShift === 'DELETE';
      if (!isValidDate(date)) return res.status(400).json({ message: `日期不合法: ${date}` });
      if (isDelete) { norm.push({ date, action: 'delete' }); continue; }
      if (!SHIFT_KEYS.includes(rawShift)) return res.status(400).json({ message: `班种不合法: ${date} ${it.shift}` });
      norm.push({ date, shift: rawShift, note: String((it && it.note) || '').slice(0, 100) });
    }
    const dates = norm.map(n => n.date);
    const existing = await Schedule.find({ date: { $in: dates } }).lean();
    const existMap = {};
    existing.forEach(d => { existMap[d.date] = d.shift; });
    let skipped = 0;
    const ops = [];
    for (const n of norm) {
      if (n.action === 'delete') {
        if (!existMap[n.date]) skipped++;
        else ops.push({ deleteOne: { filter: { date: n.date } } });
      } else if (existMap[n.date] === n.shift) {
        skipped++;
      } else {
        ops.push({
          updateOne: {
            filter: { date: n.date },
            update: { $set: { shift: n.shift, note: n.note || '' } },
            upsert: true
          }
        });
      }
    }
    let upserted = 0, deleted = 0;
    if (ops.length) {
      const r = await Schedule.bulkWrite(ops, { ordered: false });
      upserted = (r.upsertedCount || 0) + (r.modifiedCount || 0);
      deleted = r.deletedCount || 0;
    }
    let record = null;
    if (hash) {
      try {
        record = await SchedImport.create({ hash, count: norm.length, dates, source: String(source || '').slice(0, 50) });
      } catch (e) {
        if (e && e.code === 11000) {
          const prev = await SchedImport.findOne({ hash }).lean();
          return res.json({ duplicate: true, import: prev, message: '该图已导入过，已幂等跳过' });
        }
        throw e;
      }
    }
    res.json({ duplicate: false, total: norm.length, upserted, deleted, skipped, import: record });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

mongoose.connect(MONGO_URI).then(() => {
  console.log('MongoDB connected');
  app.listen(PORT, () => console.log(`paiban-backend listening on ${PORT}`));
}).catch(err => {
  console.error('Mongo connect failed:', err.message);
  process.exit(1);
});
