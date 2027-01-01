const http = require('http');
const { Pool } = require('pg');

const PORT = process.env.PORT || 3000;
const DATABASE_URL = process.env.DATABASE_URL;
const ALLOWED_ORIGIN = 'https://my.casepeer.com';

// Bearer token gating the /quo-data transcript endpoints. Set in Railway env vars.
// These endpoints are server-to-server only (extract job writes, brief tasks read) —
// never called from a browser, so the token never lands in client code.
const SHARED_SECRET = process.env.SHARED_SECRET;

// Separate token gating the browser-facing dashboard data endpoints (/flags,
// /notes, /contacts, /quo-calls, /junior). Kept DISTINCT from SHARED_SECRET on
// purpose: this token rides along in staff bookmarklets, so a leak of it must not
// expose the encrypted transcript pipeline (which stays on SHARED_SECRET). The
// dashboards send it as `Authorization: Bearer <DASHBOARD_TOKEN>`; the bookmarklet
// sets window.KAL_TOKEN, never the public dashboard HTML. Fail-closed: if this env
// var is unset, every dashboard data endpoint returns 401 (better broken than open).
const DASHBOARD_TOKEN = process.env.DASHBOARD_TOKEN;

// Third token, gating WRITES to /goal only. Everyone with DASHBOARD_TOKEN can
// still read the goal (GET /goal uses requireDashAuth like every other
// browser-facing endpoint) — this token exists so exactly one person can change
// it. It lives only in Moises's personal bookmarklet as window.KAL_ADMIN_TOKEN,
// never in the public dashboard HTML, never in the shared bookmarklets the rest
// of the team uses. Fail-closed: unset means POST /goal always 401s.
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;

// Transcript retention window. Rows older than this are purged on a sweep.
const TRANSCRIPT_TTL_HOURS = 48;

const pool = new Pool({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false } });

// Returns true if the request carries the correct bearer token. Otherwise writes
// a 401 and returns false. Constant-time compare to avoid timing leaks.
function requireAuth(req, res) {
  const header = req.headers['authorization'] || '';
  const presented = header.startsWith('Bearer ') ? header.slice(7) : '';
  const expected = SHARED_SECRET || '';
  const a = Buffer.from(presented);
  const b = Buffer.from(expected);
  const ok = expected.length > 0 && a.length === b.length &&
             require('crypto').timingSafeEqual(a, b);
  if (!ok) {
    res.writeHead(401);
    res.end(JSON.stringify({ error: 'Unauthorized' }));
    return false;
  }
  return true;
}

// Same constant-time check as requireAuth, but against DASHBOARD_TOKEN — the
// browser-facing dashboard endpoints. Separate function so the two secrets can
// never be confused or share a blast radius.
function requireDashAuth(req, res) {
  const header = req.headers['authorization'] || '';
  const presented = header.startsWith('Bearer ') ? header.slice(7) : '';
  const expected = DASHBOARD_TOKEN || '';
  const a = Buffer.from(presented);
  const b = Buffer.from(expected);
  const ok = expected.length > 0 && a.length === b.length &&
             require('crypto').timingSafeEqual(a, b);
  if (!ok) {
    res.writeHead(401);
    res.end(JSON.stringify({ error: 'Unauthorized' }));
    return false;
  }
  return true;
}

// Same constant-time check, but against ADMIN_TOKEN — gates POST /goal only.
// Deliberately does NOT accept DASHBOARD_TOKEN as a fallback: having the
// regular dashboard token must never be enough to change the shared goal.
function requireAdminAuth(req, res) {
  const header = req.headers['authorization'] || '';
  const presented = header.startsWith('Bearer ') ? header.slice(7) : '';
  const expected = ADMIN_TOKEN || '';
  const a = Buffer.from(presented);
  const b = Buffer.from(expected);
  const ok = expected.length > 0 && a.length === b.length &&
             require('crypto').timingSafeEqual(a, b);
  if (!ok) {
    res.writeHead(401);
    res.end(JSON.stringify({ error: 'Unauthorized' }));
    return false;
  }
  return true;
}

// True when the request carries SHARED_SECRET. Writes no response, so a caller can
// fall through to another check. Used for one thing: the nightly Quo job's POST /quo-calls.
function hasSharedSecret(req) {
  const header = req.headers['authorization'] || '';
  const a = Buffer.from(header.startsWith('Bearer ') ? header.slice(7) : '');
  const b = Buffer.from(SHARED_SECRET || '');
  return b.length > 0 && a.length === b.length && require('crypto').timingSafeEqual(a, b);
}

// True when the request carries ADMIN_TOKEN. Writes no response. Same use as hasSharedSecret.
function isAdmin(req) {
  const header = req.headers['authorization'] || '';
  const a = Buffer.from(header.startsWith('Bearer ') ? header.slice(7) : '');
  const b = Buffer.from(ADMIN_TOKEN || '');
  return b.length > 0 && a.length === b.length && require('crypto').timingSafeEqual(a, b);
}

// Monthly goals live in case_notes under "goals::v2" ("goal::plan" before v8.2). Everyone reads the goal
// amounts. Only ADMIN_TOKEN may save or delete them, or see anything else saved with them.
function isGoalKey(k) { return /^goals?::/i.test(String(k).trim()); }
function goalsForTeam(note) { // the amounts and nothing else; null when it can't be read
  try { const p = JSON.parse(note); return p && p.g ? JSON.stringify({ v: p.v, g: p.g }) : null; } catch(e) { return null; }
}

async function initDb() {
  await pool.query(`CREATE TABLE IF NOT EXISTS case_flags (case_name TEXT PRIMARY KEY, flag TEXT NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS case_notes (case_name TEXT PRIMARY KEY, note TEXT NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS case_contacts (case_name TEXT PRIMARY KEY, adjuster_email TEXT, claim_number TEXT, adjuster_name TEXT, adjuster_phone TEXT, fee_amount TEXT, fee_rate TEXT, email_log TEXT, updated_at TIMESTAMPTZ DEFAULT NOW())`);
  // Backfill columns for deployments created before these fields existed.
  await pool.query(`ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS email_log TEXT`);
  await pool.query(`ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS adjuster_name TEXT`);
  await pool.query(`ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS adjuster_phone TEXT`);
  await pool.query(`ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS fee_amount TEXT`);
  await pool.query(`ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS fee_rate TEXT`);
  // Contact Log fields (CM Performance rebuild, 2026-09) — CM call-attempt log + handoff-to-Settlement marker.
  await pool.query(`ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS contact_log TEXT`);
  await pool.query(`ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS handoff_status TEXT`);
  await pool.query(`ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS handoff_at TEXT`);
  // handoff_note: the client has sent this since "not my case?" shipped, but it was
  // never given a column or COLMAP entry -- every save has been silently rejected
  // (400) server-side. Fixing that here (2026-09).
  await pool.query(`ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS handoff_note TEXT`);
  // "Last touched" (2026-09) -- last_touch_action is server-derived (never sent by a
  // client) from which fields a /contacts POST carried; updated_at (already bumped on
  // every write above) is the timestamp half. Together: "what happened, and when" --
  // not just a bare date, which by itself would misleadingly imply real progress.
  await pool.query(`ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS last_touch_action TEXT`);
  // Settlement Queue (2026-10) -- queue_owner is who claimed/was assigned a
  // transferred-or-escalated file in the settlement queue. Null = unclaimed.
  await pool.query(`ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS queue_owner TEXT`);
  await pool.query(`CREATE TABLE IF NOT EXISTS case_junior (case_name TEXT PRIMARY KEY, liability TEXT, health_insurance TEXT, policy_3p TEXT, uim TEXT, note TEXT, treatment TEXT, main_tasks TEXT, updated_at TIMESTAMPTZ DEFAULT NOW())`);
  // Backfill columns for deployments created before these fields existed.
  // The dashboards send note/treatment/mainTasks to /junior; without these
  // columns the values were silently dropped (same bug class as /contacts).
  await pool.query(`ALTER TABLE case_junior ADD COLUMN IF NOT EXISTS note TEXT`);
  await pool.query(`ALTER TABLE case_junior ADD COLUMN IF NOT EXISTS treatment TEXT`);
  await pool.query(`ALTER TABLE case_junior ADD COLUMN IF NOT EXISTS main_tasks TEXT`);
  // Single shared value — everyone reads the same row. id is always 1; there is
  // exactly one goal, not one per case or per user.
  await pool.query(`CREATE TABLE IF NOT EXISTS dashboard_goal (id INT PRIMARY KEY DEFAULT 1, goal NUMERIC NOT NULL DEFAULT 225000, updated_at TIMESTAMPTZ DEFAULT NOW())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS quo_calls (phone TEXT PRIMARY KEY, cm_name TEXT, call_date TEXT, duration_sec INT, updated_at TIMESTAMPTZ DEFAULT NOW())`);
  // Encrypted daily Quo extract. `payload` is a Fernet token (ciphertext) — the
  // server never decrypts it. created_at drives the 48h purge.
  await pool.query(`CREATE TABLE IF NOT EXISTS quo_transcripts (extract_date TEXT PRIMARY KEY, payload TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW())`);
  console.log('DB ready');
}

function setHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Content-Type', 'application/json');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => data += chunk);
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch(e) { reject(e); } });
  });
}

const server = http.createServer(async (req, res) => {
  setHeaders(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const url = req.url.split('?')[0];

  if (req.method === 'GET' && url === '/health') { res.writeHead(200); res.end(JSON.stringify({ status: 'ok' })); return; }

  // Gate the browser-facing data endpoints behind the dashboard token. One check
  // here covers GET/POST/DELETE for all five paths — the OPTIONS preflight already
  // returned above, so this never blocks CORS. /health stays open; /quo-data keeps
  // its own SHARED_SECRET check inside its handlers below.
  const DASH_PROTECTED = ['/flags', '/notes', '/contacts', '/quo-calls', '/junior'];
  // One exception: the nightly Quo job may POST /quo-calls with SHARED_SECRET, which it already
  // holds. The 2026-07-13 lock left that job with no accepted token, so its saves failed until 2026-12-26.
  const quoJobWrite = req.method === 'POST' && url === '/quo-calls' && hasSharedSecret(req);
  // Moises's bookmark also reads and saves /notes with ADMIN_TOKEN, for the goals.
  const adminNotes = url === '/notes' && isAdmin(req);
  if (DASH_PROTECTED.indexOf(url) !== -1 && !quoJobWrite && !adminNotes) {
    if (!requireDashAuth(req, res)) return;
  }

  // FLAGS
  if (req.method === 'GET' && url === '/flags') {
    try {
      const result = await pool.query('SELECT case_name, flag FROM case_flags');
      const flags = {}; result.rows.forEach(r => { flags[r.case_name] = r.flag; });
      res.writeHead(200); res.end(JSON.stringify(flags));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }
  if (req.method === 'POST' && url === '/flags') {
    try {
      const { caseName, flag } = await readBody(req);
      if (!caseName || !flag) { res.writeHead(400); res.end(JSON.stringify({ error: 'caseName and flag required' })); return; }
      await pool.query(`INSERT INTO case_flags (case_name, flag, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (case_name) DO UPDATE SET flag=$2, updated_at=NOW()`, [caseName, flag]);
      res.writeHead(200); res.end(JSON.stringify({ ok: true }));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }
  if (req.method === 'DELETE' && url === '/flags') {
    try {
      const { caseName } = await readBody(req);
      if (!caseName) { res.writeHead(400); res.end(JSON.stringify({ error: 'caseName required' })); return; }
      await pool.query('DELETE FROM case_flags WHERE case_name=$1', [caseName]);
      res.writeHead(200); res.end(JSON.stringify({ ok: true }));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }

  // GOAL — single shared value. GET uses the same DASHBOARD_TOKEN as every
  // other browser-facing endpoint (already checked above via DASH_PROTECTED),
  // so every dashboard sees the same number. POST requires ADMIN_TOKEN instead
  // — DASHBOARD_TOKEN alone is NOT sufficient to write this one. That's the
  // whole point: everyone reads, only the admin-token holder writes.
  if (req.method === 'GET' && url === '/goal') {
    if (!requireDashAuth(req, res)) return;
    try {
      const result = await pool.query('SELECT goal FROM dashboard_goal WHERE id = 1');
      const goal = result.rows.length ? Number(result.rows[0].goal) : 225000;
      res.writeHead(200); res.end(JSON.stringify({ goal: goal }));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }
  if (req.method === 'POST' && url === '/goal') {
    if (!requireAdminAuth(req, res)) return;
    try {
      const { goal } = await readBody(req);
      const num = Number(goal);
      if (!goal || isNaN(num) || num <= 0) { res.writeHead(400); res.end(JSON.stringify({ error: 'goal must be a positive number' })); return; }
      await pool.query(`INSERT INTO dashboard_goal (id, goal, updated_at) VALUES (1, $1, NOW()) ON CONFLICT (id) DO UPDATE SET goal=$1, updated_at=NOW()`, [num]);
      res.writeHead(200); res.end(JSON.stringify({ ok: true, goal: num }));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }

  // NOTES
  if (req.method === 'GET' && url === '/notes') {
    try {
      const result = await pool.query('SELECT case_name, note FROM case_notes');
      const notes = {};
      result.rows.forEach(r => {
        const note = isGoalKey(r.case_name) && !adminNotes ? goalsForTeam(r.note) : r.note;
        if (note !== null) notes[r.case_name] = note;
      });
      res.writeHead(200); res.end(JSON.stringify(notes));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }
  if (req.method === 'POST' && url === '/notes') {
    try {
      const { caseName, note } = await readBody(req);
      if (!caseName || !note) { res.writeHead(400); res.end(JSON.stringify({ error: 'caseName and note required' })); return; }
      if (isGoalKey(caseName) && !adminNotes) { res.writeHead(403); res.end(JSON.stringify({ error: 'Only the admin bookmark can change goals' })); return; }
      await pool.query(`INSERT INTO case_notes (case_name, note, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (case_name) DO UPDATE SET note=$2, updated_at=NOW()`, [caseName, note]);
      res.writeHead(200); res.end(JSON.stringify({ ok: true }));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }
  if (req.method === 'DELETE' && url === '/notes') {
    try {
      const { caseName } = await readBody(req);
      if (!caseName) { res.writeHead(400); res.end(JSON.stringify({ error: 'caseName required' })); return; }
      if (isGoalKey(caseName) && !adminNotes) { res.writeHead(403); res.end(JSON.stringify({ error: 'Only the admin bookmark can change goals' })); return; }
      await pool.query('DELETE FROM case_notes WHERE case_name=$1', [caseName]);
      res.writeHead(200); res.end(JSON.stringify({ ok: true }));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }

  // CONTACTS
  if (req.method === 'GET' && url === '/contacts') {
    try {
      const result = await pool.query('SELECT case_name, adjuster_email, claim_number, adjuster_name, adjuster_phone, fee_amount, fee_rate, email_log, contact_log, handoff_status, handoff_at, handoff_note, queue_owner, updated_at, last_touch_action FROM case_contacts');
      const contacts = {};
      result.rows.forEach(r => {
        contacts[r.case_name] = {
          adjusterEmail: r.adjuster_email,
          claimNumber: r.claim_number,
          adjusterName: r.adjuster_name,
          adjusterPhone: r.adjuster_phone,
          feeAmount: r.fee_amount,
          feeRate: r.fee_rate,
          emailLog: r.email_log ? JSON.parse(r.email_log) : null,
          contactLog: r.contact_log ? JSON.parse(r.contact_log) : [],
          handoffStatus: r.handoff_status,
          handoffAt: r.handoff_at,
          handoffNote: r.handoff_note,
          queueOwner: r.queue_owner,
          // "Last touched" -- updated_at is bumped on every write to this row
          // regardless of which fields changed; last_touch_action (below) says which.
          lastTouchedAt: r.updated_at ? r.updated_at.toISOString() : null,
          lastTouchedAction: r.last_touch_action || null
        };
      });
      res.writeHead(200); res.end(JSON.stringify(contacts));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }
  if (req.method === 'POST' && url === '/contacts') {
    try {
      const body = await readBody(req);
      const caseName = body.caseName;
      if (!caseName) { res.writeHead(400); res.end(JSON.stringify({ error: 'caseName required' })); return; }

      // Map incoming JSON keys -> DB columns. Whitelisted: column names never come
      // from user input, so this is injection-safe. Only keys actually present in
      // the body are written. A key present with null clears that column; an absent
      // key leaves it unchanged. This is what makes single-field saves (e.g. just
      // adjusterName) not wipe the other fields, and lets the fee-override clear
      // button (feeAmount: null) actually clear.
      const COLMAP = {
        adjusterEmail: 'adjuster_email',
        claimNumber:   'claim_number',
        adjusterName:  'adjuster_name',
        adjusterPhone: 'adjuster_phone',
        feeAmount:     'fee_amount',
        feeRate:       'fee_rate',
        emailLog:      'email_log',
        contactLog:    'contact_log',
        handoffStatus: 'handoff_status',
        handoffAt:     'handoff_at',
        handoffNote:   'handoff_note',
        queueOwner:    'queue_owner'
      };

      // Reject unknown fields loudly instead of silently dropping them (same guard as /junior).
      // clearTouch and sentBackToCM are directives, not columns -- allowed through here, handled below.
      const unknown = Object.keys(body).filter(k => k !== 'caseName' && k !== 'clearTouch' && k !== 'sentBackToCM' && !Object.prototype.hasOwnProperty.call(COLMAP, k));
      if (unknown.length) { res.writeHead(400); res.end(JSON.stringify({ error: 'Unknown field(s): ' + unknown.join(', ') + '. Add the key to COLMAP + a column in server.js before sending this field.' })); return; }

      // "Last touched" label -- derived here from which fields THIS write actually
      // carried, never sent by the client. Priority order matters: a transfer/escalate
      // call sends handoffStatus+handoffAt together, so handoffStatus is checked before
      // the generic info-fields case. Unrecognized/empty writes leave the prior label
      // alone (COALESCE below) rather than clobbering a good label with null.
      //
      // clearTouch (2026-09-28): the CM-Dashboard contact-log undo sends contactLog
      // (the shortened log) AND clearTouch:true together -- without this check the
      // contactLog branch below would relabel an undo as a fresh "Logged attempt".
      // clearTouch means "actually clear the chip", so it skips COALESCE entirely
      // (see updateSet below) instead of just leaving the prior label alone.
      // sentBackToCM (2026-09-30): Settlement's "Send back to CM" button sends
      // handoffStatus:null + handoffAt:null (same shape as the CM's own Undo) plus
      // sentBackToCM:true, so it needs to out-rank the generic handoffStatus branch
      // below (which would otherwise label this a plain "Undo") -- the CM should see
      // that Settlement sent it back, not that they undid their own click.
      const clearTouch = body.clearTouch === true;
      const sentBackToCM = body.sentBackToCM === true;
      let touchLabel = null;
      if (clearTouch) touchLabel = null;
      else if (sentBackToCM) touchLabel = 'Returned by Settlement';
      else if (Object.prototype.hasOwnProperty.call(body, 'contactLog')) touchLabel = 'Logged attempt';
      else if (Object.prototype.hasOwnProperty.call(body, 'handoffNote')) touchLabel = 'Note updated';
      else if (Object.prototype.hasOwnProperty.call(body, 'handoffStatus')) {
        const hs = body.handoffStatus;
        touchLabel = hs === 'transferred' ? 'Transferred' : hs === 'escalated' ? 'Escalated' : 'Undo';
      }
      else if (['adjusterEmail','adjusterName','adjusterPhone','claimNumber'].some(k => Object.prototype.hasOwnProperty.call(body, k))) touchLabel = 'Info updated';
      else if (Object.prototype.hasOwnProperty.call(body, 'queueOwner')) touchLabel = body.queueOwner ? ('Claimed by ' + body.queueOwner) : 'Released';

      const cols = [], vals = [];
      Object.keys(COLMAP).forEach(key => {
        if (!Object.prototype.hasOwnProperty.call(body, key)) return; // absent -> leave unchanged
        let v = body[key];
        if (v === null || v === undefined) v = null;
        else if (key === 'emailLog' || key === 'contactLog') v = JSON.stringify(v);
        else v = String(v);
        cols.push(COLMAP[key]);
        vals.push(v);
      });

      if (cols.length === 0) {
        // No data fields sent — just ensure the row exists.
        await pool.query(`INSERT INTO case_contacts (case_name, updated_at) VALUES ($1, NOW()) ON CONFLICT (case_name) DO UPDATE SET updated_at = NOW()`, [caseName]);
        res.writeHead(200); res.end(JSON.stringify({ ok: true })); return;
      }

      const touchIdx = cols.length + 2; // $ index for the touchLabel param
      const insertCols = ['case_name'].concat(cols).concat(['updated_at', 'last_touch_action']);
      const insertVals = ['$1'].concat(cols.map((_, i) => '$' + (i + 2))).concat(['NOW()', '$' + touchIdx]);
      const updateSet  = cols.map((c, i) => c + ' = $' + (i + 2))
        .concat(['updated_at = NOW()', 'last_touch_action = ' + (clearTouch ? 'NULL' : ('COALESCE($' + touchIdx + ', case_contacts.last_touch_action)'))])
        .join(', ');

      await pool.query(
        `INSERT INTO case_contacts (${insertCols.join(', ')}) VALUES (${insertVals.join(', ')})
         ON CONFLICT (case_name) DO UPDATE SET ${updateSet}`,
        [caseName].concat(vals).concat([touchLabel])
      );
      res.writeHead(200); res.end(JSON.stringify({ ok: true }));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }
  if (req.method === 'DELETE' && url === '/contacts') {
    try {
      const { caseName } = await readBody(req);
      if (!caseName) { res.writeHead(400); res.end(JSON.stringify({ error: 'caseName required' })); return; }
      await pool.query('DELETE FROM case_contacts WHERE case_name=$1', [caseName]);
      res.writeHead(200); res.end(JSON.stringify({ ok: true }));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }

  // QUO CALLS — CM intro call tracking, keyed by client phone number
  if (req.method === 'GET' && url === '/quo-calls') {
    try {
      const result = await pool.query('SELECT phone, cm_name, call_date, duration_sec FROM quo_calls');
      const data = {};
      result.rows.forEach(r => {
        data[r.phone] = { cm: r.cm_name, date: r.call_date, duration_sec: r.duration_sec };
      });
      res.writeHead(200); res.end(JSON.stringify(data));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }
  if (req.method === 'POST' && url === '/quo-calls') {
    try {
      const { phone, cm, date, duration_sec } = await readBody(req);
      if (!phone) { res.writeHead(400); res.end(JSON.stringify({ error: 'phone required' })); return; }
      // Only upsert if this call is more recent than what's stored
      await pool.query(`
        INSERT INTO quo_calls (phone, cm_name, call_date, duration_sec, updated_at)
        VALUES ($1, $2, $3, $4, NOW())
        ON CONFLICT (phone) DO UPDATE SET
          cm_name      = CASE WHEN $3::text > quo_calls.call_date THEN $2::text ELSE quo_calls.cm_name END,
          duration_sec = CASE WHEN $3::text > quo_calls.call_date THEN $4::int  ELSE quo_calls.duration_sec END,
          call_date    = CASE WHEN $3::text > quo_calls.call_date THEN $3::text ELSE quo_calls.call_date END,
          updated_at   = NOW()
      `, [phone, cm, date, duration_sec || 0]);
      res.writeHead(200); res.end(JSON.stringify({ ok: true }));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }

  // JUNIOR FIELDS (liability, health_insurance, policy_3p, uim)
  if (req.method === 'GET' && url === '/junior') {
    try {
      const result = await pool.query('SELECT case_name, liability, health_insurance, policy_3p, uim, note, treatment, main_tasks FROM case_junior');
      const data = {};
      result.rows.forEach(r => {
        data[r.case_name] = { liability: r.liability, healthInsurance: r.health_insurance, policy3p: r.policy_3p, uim: r.uim, note: r.note, treatment: r.treatment, mainTasks: r.main_tasks };
      });
      res.writeHead(200); res.end(JSON.stringify(data));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }
  if (req.method === 'POST' && url === '/junior') {
    try {
      const body = await readBody(req);
      // Reject unknown fields loudly instead of silently dropping them. This is the
      // guard against the /junior + /contacts data-loss bug class: a dashboard that
      // POSTs a field with no column here now gets a 400 the first time it's tested,
      // not weeks of silent loss. Add a column + handler before adding a field.
      const ALLOWED = ['caseName','liability','healthInsurance','policy3p','uim','note','treatment','mainTasks'];
      const unknown = Object.keys(body).filter(k => !ALLOWED.includes(k));
      if (unknown.length) { res.writeHead(400); res.end(JSON.stringify({ error: 'Unknown field(s): ' + unknown.join(', ') + '. Add a column + GET/POST handler in server.js before sending this field.' })); return; }
      const { caseName, liability, healthInsurance, policy3p, uim, note, treatment, mainTasks } = body;
      if (!caseName) { res.writeHead(400); res.end(JSON.stringify({ error: 'caseName required' })); return; }
      await pool.query(`
        INSERT INTO case_junior (case_name, liability, health_insurance, policy_3p, uim, note, treatment, main_tasks, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
        ON CONFLICT (case_name) DO UPDATE SET
          liability        = CASE WHEN $2::text IS NOT NULL THEN $2::text ELSE case_junior.liability END,
          health_insurance = CASE WHEN $3::text IS NOT NULL THEN $3::text ELSE case_junior.health_insurance END,
          policy_3p        = CASE WHEN $4::text IS NOT NULL THEN $4::text ELSE case_junior.policy_3p END,
          uim              = CASE WHEN $5::text IS NOT NULL THEN $5::text ELSE case_junior.uim END,
          note             = CASE WHEN $6::text IS NOT NULL THEN $6::text ELSE case_junior.note END,
          treatment        = CASE WHEN $7::text IS NOT NULL THEN $7::text ELSE case_junior.treatment END,
          main_tasks       = CASE WHEN $8::text IS NOT NULL THEN $8::text ELSE case_junior.main_tasks END,
          updated_at = NOW()
      `, [caseName,
          liability !== undefined ? liability : null,
          healthInsurance !== undefined ? healthInsurance : null,
          policy3p !== undefined ? policy3p : null,
          uim !== undefined ? uim : null,
          note !== undefined ? note : null,
          treatment !== undefined ? treatment : null,
          mainTasks !== undefined ? mainTasks : null]);
      res.writeHead(200); res.end(JSON.stringify({ ok: true }));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }
  if (req.method === 'DELETE' && url === '/junior') {
    try {
      const { caseName } = await readBody(req);
      if (!caseName) { res.writeHead(400); res.end(JSON.stringify({ error: 'caseName required' })); return; }
      await pool.query('DELETE FROM case_junior WHERE case_name=$1', [caseName]);
      res.writeHead(200); res.end(JSON.stringify({ ok: true }));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }

  // QUO TRANSCRIPTS — encrypted daily extract. Bearer-auth, server-to-server only.
  // POST: extract job stores the encrypted payload for a date.
  // GET:  brief tasks fetch the encrypted payload to decrypt locally.
  if (req.method === 'POST' && url === '/quo-data') {
    if (!requireAuth(req, res)) return;
    try {
      const { date, payload } = await readBody(req);
      if (!date || !payload) { res.writeHead(400); res.end(JSON.stringify({ error: 'date and payload required' })); return; }
      await pool.query(`INSERT INTO quo_transcripts (extract_date, payload, created_at) VALUES ($1, $2, NOW()) ON CONFLICT (extract_date) DO UPDATE SET payload=$2, created_at=NOW()`, [date, payload]);
      res.writeHead(200); res.end(JSON.stringify({ ok: true, bytes: payload.length }));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }
  if (req.method === 'GET' && url === '/quo-data') {
    if (!requireAuth(req, res)) return;
    try {
      const qs = new URLSearchParams(req.url.split('?')[1] || '');
      const date = qs.get('date');
      if (!date) { res.writeHead(400); res.end(JSON.stringify({ error: 'date query param required' })); return; }
      const result = await pool.query('SELECT extract_date, payload, created_at FROM quo_transcripts WHERE extract_date=$1', [date]);
      if (result.rows.length === 0) { res.writeHead(404); res.end(JSON.stringify({ error: 'not found', date })); return; }
      const row = result.rows[0];
      res.writeHead(200); res.end(JSON.stringify({ date: row.extract_date, payload: row.payload, created_at: row.created_at }));
    } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB error' })); }
    return;
  }

  res.writeHead(404); res.end(JSON.stringify({ error: 'Not found' }));
});

// Purge transcript rows older than the retention window. Runs at boot and hourly.
async function purgeOldTranscripts() {
  try {
    const r = await pool.query(`DELETE FROM quo_transcripts WHERE created_at < NOW() - INTERVAL '${TRANSCRIPT_TTL_HOURS} hours'`);
    if (r.rowCount) console.log(`Purged ${r.rowCount} expired transcript row(s)`);
  } catch(e) { console.error('Transcript purge failed:', e.message); }
}
setInterval(purgeOldTranscripts, 60 * 60 * 1000);
setTimeout(purgeOldTranscripts, 15000);

server.listen(PORT, () => console.log(`KAL Ops server running on port ${PORT}`));

async function initDbWithRetry(attempts) {
  for (let i = 0; i < attempts; i++) {
    try { await initDb(); return; }
    catch(err) {
      console.error(`DB init attempt ${i+1} failed:`, err.message);
      if (i < attempts - 1) await new Promise(r => setTimeout(r, 3000));
    }
  }
  console.error('DB init failed after all attempts');
}

initDbWithRetry(10);
