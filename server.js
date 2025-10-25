 
import express from 'express';
import cors from 'cors';
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors());
app.use(express.json());

// Simple cookie parser
function getCookies(req){
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach(pair=>{
    const [k,v] = pair.split('=');
    if(!k) return;
    out[decodeURIComponent(k.trim())] = decodeURIComponent((v||'').trim());
  });
  return out;
}

// Gate HTML pages behind onboarding
app.use((req,res,next)=>{
  // Always allow API routes and asset requests
  if (req.path.startsWith('/api/')) return next();
  if (req.method !== 'GET') return next();

  const accept = req.headers['accept'] || '';
  const ua = (req.headers['user-agent'] || '').toLowerCase();
  const isBot = /(googlebot|bingbot|baiduspider|yandex|duckduckbot|slurp)/.test(ua);
  const isHtml = accept.includes('text/html') || req.path === '/' || req.path.endsWith('.html');
  // Allow onboarding page and assets without cookie
  const allowList = new Set(['/onboarding.html']);
  const isAsset = /\.(css|js|svg|png|jpg|jpeg|gif|webp|ico|json|txt)$/i.test(req.path);
  if (!isHtml || isAsset || allowList.has(req.path) || isBot) return next();

  const cookies = getCookies(req);
  if (cookies.onboarded === '1') return next();
  return res.redirect('/onboarding.html');
});

const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');
const UPLOADS_DIR = path.join(__dirname, 'public', 'uploads');

// Multer storage for team logos (after paths are defined)
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    const name = `${Date.now()}_${safe}`;
    cb(null, name);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 3 * 1024 * 1024 }, // 3MB
  fileFilter: (req, file, cb) => {
    if (!/^image\/(png|jpe?g|gif|webp|svg\+xml)$/i.test(file.mimetype)) {
      return cb(new Error('Only image uploads allowed'));
    }
    cb(null, true);
  }
});
async function ensureDataFile() {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.mkdir(UPLOADS_DIR, { recursive: true });
    await fs.access(DATA_FILE);
  } catch {
    const init = { teams: [], matches: [] };
    await fs.writeFile(DATA_FILE, JSON.stringify(init, null, 2));
  }
}

async function readDB() {
  await ensureDataFile();
  const raw = await fs.readFile(DATA_FILE, 'utf-8');
  return JSON.parse(raw);
}

async function writeDB(db) {
  await fs.writeFile(DATA_FILE, JSON.stringify(db, null, 2));
}

function computeLeaderboard(db) {
  const table = db.teams.map(t => ({
    id: t.id,
    name: t.name,
    logo: t.logo || null,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    gf: 0,
    ga: 0,
    gd: 0,
    points: 0
  }));
  const byId = new Map(table.map(t => [t.id, t]));

  for (const m of db.matches) {
    const home = byId.get(m.homeId);
    const away = byId.get(m.awayId);
    if (!home || !away) continue;
    home.played++; away.played++;
    home.gf += m.homeGoals; home.ga += m.awayGoals; home.gd = home.gf - home.ga;
    away.gf += m.awayGoals; away.ga += m.homeGoals; away.gd = away.gf - away.ga;
    if (m.homeGoals > m.awayGoals) { home.won++; away.lost++; home.points += 3; }
    else if (m.homeGoals < m.awayGoals) { away.won++; home.lost++; away.points += 3; }
    else { home.drawn++; away.drawn++; home.points++; away.points++; }
  }

  table.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.gd !== a.gd) return b.gd - a.gd;
    if (b.gf !== a.gf) return b.gf - a.gf;
    return a.name.localeCompare(b.name);
  });
  return table;
}

app.get('/api/teams', async (req, res) => {
  const db = await readDB();
  res.json(db.teams);
});

app.post('/api/teams', upload.single('logo'), async (req, res) => {
  const { name } = req.body || {};
  if (!name || !name.trim()) return res.status(400).json({ error: 'Team name required' });
  const db = await readDB();
  const exists = db.teams.find(t => t.name.toLowerCase() === name.trim().toLowerCase());
  if (exists) return res.status(409).json({ error: 'Team already exists' });
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const fileUrl = req.file ? `/uploads/${req.file.filename}` : null;
  const team = { id, name: name.trim(), logo: fileUrl };
  db.teams.push(team);
  await writeDB(db);
  res.status(201).json(team);
});

// Delete a team and any matches involving it
app.delete('/api/teams/:id', async (req, res) => {
  const { id } = req.params;
  const db = await readDB();
  const before = db.teams.length;
  db.teams = db.teams.filter(t => t.id !== id);
  if (db.teams.length === before) return res.status(404).json({ error: 'Team not found' });
  db.matches = db.matches.filter(m => m.homeId !== id && m.awayId !== id);
  await writeDB(db);
  res.json({ ok: true });
});

app.get('/api/matches', async (req, res) => {
  const db = await readDB();
  res.json(db.matches);
});

app.post('/api/matches', async (req, res) => {
  const { homeId, awayId, homeGoals, awayGoals } = req.body || {};
  if (!homeId || !awayId || homeId === awayId) return res.status(400).json({ error: 'Select two different teams' });
  const hg = Number(homeGoals);
  const ag = Number(awayGoals);
  if (!Number.isInteger(hg) || !Number.isInteger(ag) || hg < 0 || ag < 0) return res.status(400).json({ error: 'Goals must be non-negative integers' });
  const db = await readDB();
  const home = db.teams.find(t => t.id === homeId);
  const away = db.teams.find(t => t.id === awayId);
  if (!home || !away) return res.status(404).json({ error: 'Team not found' });
  const match = { id: Date.now().toString(36)+Math.random().toString(36).slice(2,6), homeId, awayId, homeGoals: hg, awayGoals: ag, playedAt: new Date().toISOString() };
  db.matches.push(match);
  await writeDB(db);
  res.status(201).json(match);
});

app.get('/api/leaderboard', async (req, res) => {
  const db = await readDB();
  res.json(computeLeaderboard(db));
});

// Health check endpoint for deployment platforms
app.get('/healthz', (req, res) => {
  res.status(200).json({ ok: true });
});

app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
