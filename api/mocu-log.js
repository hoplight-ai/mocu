// /api/mocu-log — GET the dose log, POST one slot's entry, DELETE one slot's entry.
// Server-side read/write of
// public.mocu_log. Holds
// SUPABASE_SERVICE_KEY server-side, with an honest 503 when env is absent.
//
// DELIBERATELY PUBLIC — no auth gate on the page or this route: a locked-out sitter at 7am
// with a diabetic cat is a worse outcome than a stranger reading a cat's feeding schedule.
// There are no credentials, no money and no client data here.
//
// THE TOKEN IS OBFUSCATION, NOT AUTHENTICATION, and saying so plainly is the point of this
// paragraph. The page holds the same string in its source, so anyone who opens the page has it.
// It stops a drive-by POST and a crawler. It stops nothing else, and a future reader who mistakes
// it for a credential will make a worse decision because of that mistake.
//
// If MOCU_APP_TOKEN is unset the route ACCEPTS writes and says so in the response. That is a
// deliberate trade and it runs the opposite way to owed.js: refusing would make the log unusable
// for a sitter standing in the kitchen because an env var was never set, and an unlogged dose is
// the failure this whole page exists to prevent.
//
// THE DEFAULT IS UNSET: anonymous posts are accepted unless you set MOCU_APP_TOKEN. For a
// household tool that is a deliberate trade; set the token if your deployment needs the
// drive-by guard.
//
// SHAPE, per supabase/migrations/0001_mocu_log.sql: one row per (log_date, slot, entry_type). entry_type is 'food' or
// 'dose'. A food row carries food_what (wet food / dry food / churu), ate, and given_by meaning
// WHO SAW HIM EAT. A dose row carries dose (given / skipped / unsure) and given_by meaning WHO
// GAVE IT. They are separate rows because they happen at different times, by different people,
// and the page locks the shot card until the food row exists.
//
// Env vars set on the host (names only, never values in this file):
//   SUPABASE_URL           your Supabase project URL
//   SUPABASE_SERVICE_KEY   service_role key for that project
//   MOCU_APP_TOKEN         optional; must equal the token the page sends if set

export const config = { runtime: 'edge' };

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

function say(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

const SLOTS = ['am', 'pm'];
const DOSES = ['given', 'skipped', 'unsure'];
// Added for food entries. A slot holds at most one food row and at most one dose row, and the
// unique index (log_date, slot, entry_type) is what makes a second dose an overwrite rather than a
// second dose. Widening this list without widening that index would break the guard.
const TYPES = ['dose', 'food'];
const FOODS = ['wet food', 'dry food', 'churu'];

export default async function handler(req) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    return say({
      error: 'mocu log disabled: set SUPABASE_URL and SUPABASE_SERVICE_KEY in Vercel env',
    }, 503);
  }

  const expected = process.env.MOCU_APP_TOKEN;
  if (expected && req.headers.get('x-mocu-token') !== expected) {
    return say({ error: 'bad token' }, 403);
  }

  const base = url.replace(/\/$/, '') + '/rest/v1/mocu_log';
  const auth = { apikey: key, Authorization: 'Bearer ' + key };

  if (req.method === 'GET') {
    let res;
    try {
      res = await fetch(base + '?select=*&order=occurred_at.desc&limit=200', { headers: auth });
    } catch (e) {
      return say({ error: 'upstream fetch failed: ' + e.message }, 502);
    }
    if (!res.ok) return say({ error: 'Supabase HTTP ' + res.status, detail: await res.text() }, 502);
    return say(await res.json());
  }

  if (req.method === 'POST') {
    let body;
    try { body = await req.json(); } catch { return say({ error: 'bad JSON' }, 400); }

    // Validated rather than trusted. The table's own CHECK constraints would catch these too,
    // but a 400 naming the field is readable and a Postgres constraint error is not.
    if (!body || typeof body.log_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.log_date)) {
      return say({ error: 'log_date must be YYYY-MM-DD' }, 400);
    }
    if (!SLOTS.includes(body.slot)) return say({ error: "slot must be 'am' or 'pm'" }, 400);
    if (body.dose != null && !DOSES.includes(body.dose)) {
      return say({ error: "dose must be given, skipped or unsure" }, 400);
    }
    const entryType = body.entry_type ?? 'dose';
    if (!TYPES.includes(entryType)) return say({ error: "entry_type must be 'dose' or 'food'" }, 400);
    if (body.food_what != null && !FOODS.includes(body.food_what)) {
      return say({ error: 'food_what must be wet food, dry food or churu' }, 400);
    }
    // A dose row carrying a food type, or a food row carrying a dose, means the caller has
    // confused the two shapes. Refusing here is cheaper than a log that reads as both.
    if (entryType === 'food' && body.dose != null) {
      return say({ error: 'a food entry cannot carry a dose' }, 400);
    }
    if (entryType === 'dose' && body.food_what != null) {
      return say({ error: 'a dose entry cannot carry a food type' }, 400);
    }

    const row = {
      log_date: body.log_date,
      slot: body.slot,
      entry_type: entryType,
      food_what: body.food_what ?? null,
      ate: typeof body.ate === 'boolean' ? body.ate : null,
      dose: body.dose ?? null,
      given_by: typeof body.given_by === 'string' ? body.given_by.slice(0, 80) : null,
      note: typeof body.note === 'string' ? body.note.slice(0, 2000) : null,
      occurred_at: typeof body.occurred_at === 'string' ? body.occurred_at : new Date().toISOString(),
    };

    // Upsert on (log_date, slot, entry_type). The unique index is the mechanical guard against two
    // people in the house logging the same slot twice; merge-duplicates makes a correction
    // overwrite rather than duplicate, which is what the brief asks for.
    let res;
    try {
      res = await fetch(base + '?on_conflict=log_date,slot,entry_type', {
        method: 'POST',
        headers: {
          ...auth,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=representation',
        },
        body: JSON.stringify(row),
      });
    } catch (e) {
      return say({ error: 'upstream fetch failed: ' + e.message }, 502);
    }
    if (!res.ok) return say({ error: 'Supabase HTTP ' + res.status, detail: await res.text() }, 502);

    const saved = await res.json();
    return say({ ok: true, row: Array.isArray(saved) ? saved[0] : saved, tokenEnforced: !!expected });
  }

  if (req.method === 'DELETE') {
    // Removes ONE row, addressed by the same key the unique index guards: (log_date, slot,
    // entry_type). Exists because an entry logged into the wrong slot cannot be fixed by the
    // upsert — a correction overwrites the row that is there, and a wrong-slot row should not
    // be there at all. No bulk form on purpose: every parameter is required, so the widest
    // possible request still deletes at most one row.
    const q = new URL(req.url).searchParams;
    const logDate = q.get('log_date');
    const slot = q.get('slot');
    const entryType = q.get('entry_type');
    if (typeof logDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(logDate)) {
      return say({ error: 'log_date must be YYYY-MM-DD' }, 400);
    }
    if (!SLOTS.includes(slot)) return say({ error: "slot must be 'am' or 'pm'" }, 400);
    if (!TYPES.includes(entryType)) return say({ error: "entry_type must be 'dose' or 'food'" }, 400);

    let res;
    try {
      res = await fetch(base + '?log_date=eq.' + logDate + '&slot=eq.' + slot +
        '&entry_type=eq.' + entryType, {
        method: 'DELETE',
        headers: { ...auth, Prefer: 'return=representation' },
      });
    } catch (e) {
      return say({ error: 'upstream fetch failed: ' + e.message }, 502);
    }
    if (!res.ok) return say({ error: 'Supabase HTTP ' + res.status, detail: await res.text() }, 502);

    // deleted: [] means the row was already gone. That is success, not an error — a retry of a
    // delete that landed, or two phones fixing the same mistake, should not read as a failure.
    const deleted = await res.json();
    return say({ ok: true, deleted, tokenEnforced: !!expected });
  }

  return say({ error: 'GET, POST or DELETE only' }, 405);
}
