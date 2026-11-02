const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/nav_app';

app.use(cors());
app.use(express.json());

const siteSchema = new mongoose.Schema({
  key: { type: String, unique: true, sparse: true },
  path: { type: String, required: true, trim: true },
  icon: { type: String, default: '🌐' },
  name: { type: String, required: true, trim: true },
  desc: { type: String, default: '' },
  order: { type: Number, default: 0 },
  hidden: { type: Boolean, default: false }
}, { timestamps: true });
const Site = mongoose.model('Site', siteSchema);

const DEFAULTS = [
  { key: 'main',  path: '/',       icon: '🏠', name: '主站',       desc: '8002 · 默认站点',   order: 1 },
  { key: 'sms',   path: '/sms',    icon: '💬', name: 'SMS',        desc: '单页应用 sms.html', order: 2 },
  { key: 'game1', path: '/game1/', icon: '🎮', name: 'Game1',      desc: '静态小游戏',        order: 3 },
  { key: 'mi',    path: '/mi/',    icon: '📦', name: 'MI',         desc: '8090 · mistatic 服务', order: 4 },
  { key: 'site',  path: '/site/',  icon: '🌐', name: 'Site',       desc: '8090 · mistatic 服务', order: 5 },
  { key: 'star',  path: '/star/',  icon: '⭐', name: '打卡集星星', desc: 'Vue3 + Express + Mongo', order: 6 },
  { key: 'nav',   path: '/nav/',   icon: '🧭', name: '站点导航',   desc: '本站 · 当前页面',    order: 7 }
];

async function ensureSeed() {
  const n = await Site.countDocuments();
  if (n === 0) await Site.insertMany(DEFAULTS);
}

function clean({ path, icon, name, desc, hidden }) {
  const out = {};
  if (path !== undefined) out.path = String(path).trim();
  if (icon !== undefined) out.icon = String(icon).trim() || '🌐';
  if (name !== undefined) out.name = String(name).trim();
  if (desc !== undefined) out.desc = String(desc).trim();
  if (hidden !== undefined) out.hidden = !!hidden;
  return out;
}

const fs = require('fs');
const pathLib = require('path');
const SNIPPET_DIR = process.env.SNIPPET_DIR || '/snippets';
const HTML_DIR = process.env.HTML_DIR || '/html';
const GUESS_ICON = [
  [/star|集星|打卡/, '⭐'], [/nav|导航/, '🧭'], [/paiban|排班/, '🗓️'],
  [/game|游戏|猜数字/, '🎮'], [/sms|短信|英语/, '💬'], [/skill/, '🧰'],
  [/clip|剪贴/, '📋'], [/mi\b/, '📦'], [/./, '🌐']
];
function guessIcon(name, path) {
  const s = `${name} ${path}`;
  for (const [re, icon] of GUESS_ICON) if (re.test(s)) return icon;
  return '🌐';
}

function scanSnippets() {
  if (!fs.existsSync(SNIPPET_DIR)) return { paths: [], mounted: false };
  const found = new Map();
  for (const f of fs.readdirSync(SNIPPET_DIR)) {
    if (!f.endsWith('.conf')) continue;
    const text = fs.readFileSync(pathLib.join(SNIPPET_DIR, f), 'utf8');
    const re = /location\s+(=\s*)?(\S+)\s*\{([^}]*)\}/g;
    let m;
    while ((m = re.exec(text))) {
      const exact = !!m[1];
      const loc = m[2];
      const body = m[3];
      if (loc.includes('api')) continue;
      if (exact) {
        if (/alias\s+\S+/.test(body) && !/return\s+301/.test(body)) {
          found.set(loc, { path: loc, kind: 'file' });
        }
        continue;
      }
      if (!loc.endsWith('/')) continue;
      found.set(loc, { path: loc, kind: /proxy_pass/.test(body) ? 'proxy' : 'static' });
    }
  }
  return { paths: [...found.values()], mounted: true };
}

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.get('/api/sites', async (req, res) => {
  const q = req.query.hidden === '1' ? { hidden: true } : { hidden: { $ne: true } };
  res.json(await Site.find(q).sort({ order: 1, createdAt: 1 }).lean());
});

app.post('/api/sites', async (req, res) => {
  const data = clean(req.body || {});
  if (!data.name) return res.status(400).json({ message: '名称不能为空' });
  if (!data.path) return res.status(400).json({ message: '路径不能为空' });
  if (!data.path.startsWith('/')) return res.status(400).json({ message: '路径须以 / 开头' });
  const maxOrder = await Site.findOne().sort({ order: -1 }).select('order').lean();
  const site = await Site.create({ ...data, order: (maxOrder?.order ?? 0) + 1 });
  res.status(201).json(site);
});

app.put('/api/sites/order', async (req, res) => {
  try {
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ message: 'ids 不能为空' });
    if (ids.length > 200) return res.status(400).json({ message: '一次最多 200 个' });
    const cleanIds = [...new Set(ids.map(String))].filter(id => /^[a-f0-9]{24}$/i.test(id));
    if (!cleanIds.length) return res.status(400).json({ message: 'ids 不合法' });
    const ops = cleanIds.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { $set: { order: i } } } }));
    const r = await Site.bulkWrite(ops, { ordered: false });
    res.json({ ok: true, matched: r.matchedCount });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

app.put('/api/sites/:id', async (req, res) => {
  const data = clean(req.body || {});
  if (data.name !== undefined && !data.name) return res.status(400).json({ message: '名称不能为空' });
  if (data.path !== undefined) {
    if (!data.path) return res.status(400).json({ message: '路径不能为空' });
    if (!data.path.startsWith('/')) return res.status(400).json({ message: '路径须以 / 开头' });
  }
  const site = await Site.findByIdAndUpdate(req.params.id, data, { new: true, runValidators: true });
  if (!site) return res.status(404).json({ message: '站点不存在' });
  res.json(site);
});

app.delete('/api/sites/:id', async (req, res) => {
  if (req.query.hard === '1') {
    const site = await Site.findByIdAndDelete(req.params.id);
    if (!site) return res.status(404).json({ message: '站点不存在' });
    return res.json({ ok: true, hard: true });
  }
  const site = await Site.findByIdAndUpdate(req.params.id, { hidden: true }, { new: true });
  if (!site) return res.status(404).json({ message: '站点不存在' });
  res.json({ ok: true, hidden: true });
});

app.post('/api/scan', async (req, res) => {
  try {
    const { paths, mounted } = scanSnippets();
    if (!mounted) return res.json({ ok: true, added: [], skipped: 0, message: '未挂载扫描目录（SNIPPET_DIR），跳过' });
    const existing = await Site.find().select('path').lean();
    const have = new Set(existing.map(s => s.path));
    const maxOrder = await Site.findOne().sort({ order: -1 }).select('order').lean();
    let order = (maxOrder?.order ?? 0) + 1;
    let skipped = 0;
    const added = [];
    for (const p of paths) {
      if (have.has(p.path)) { skipped++; continue; }
      const name = p.path.replace(/\//g, '') || '主站';
      const site = await Site.create({
        path: p.path,
        name,
        icon: guessIcon(name, p.path),
        desc: `扫描收录 · ${p.kind}`,
        order: order++,
      });
      added.push({ _id: site._id, path: site.path, name: site.name });
    }
    res.json({ ok: true, added, skipped });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

app.post('/api/reset', async (req, res) => {
  await Site.deleteMany({});
  await Site.insertMany(DEFAULTS);
  res.json({ ok: true });
});

mongoose.connect(MONGO_URI).then(async () => {
  await ensureSeed();
  console.log('MongoDB connected');
  app.listen(PORT, () => console.log(`nav-backend listening on ${PORT}`));
}).catch(err => {
  console.error('Mongo connect failed:', err.message);
  process.exit(1);
});
