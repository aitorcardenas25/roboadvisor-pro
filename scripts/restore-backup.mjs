#!/usr/bin/env node
// Restaura una còpia de seguretat setmanal (factor-otc-copia-AAAA-MM-DD.json.gz)
// a Supabase. Fa "upsert": no esborra res; afegeix o sobreescriu les files de la còpia.
//
// Ús (des de la carpeta del projecte, amb les claus del projecte de Supabase):
//   SUPABASE_URL=https://xxx.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/restore-backup.mjs factor-otc-copia-2026-12-07.json.gz [--dry-run]
//
// Les contrasenyes i els secrets de la verificació en 2 passos NO hi són: després
// de restaurar un usuari nou, cal enviar-li l'enllaç per crear contrasenya.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createClient } from '@supabase/supabase-js';

const file = process.argv[2];
const dry = process.argv.includes('--dry-run');
if (!file) { console.error('Falta el fitxer: node scripts/restore-backup.mjs copia.json.gz [--dry-run]'); process.exit(1); }
const backup = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'));
if (backup.app !== 'factor-otc') { console.error('Aquest fitxer no és una còpia de Factor OTC'); process.exit(1); }

const KEYS = { fund_navs: 'isin,nav_date' };   // la resta de taules tenen la clau "id"
const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!dry && (!url || !key)) { console.error('Falten SUPABASE_URL i SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }
const db = dry ? null : createClient(url, key, { auth: { persistSession: false } });

console.log(`Còpia del ${backup.createdAt}${dry ? ' (prova, no escriu res)' : ''}`);
for (const [table, rows] of Object.entries(backup.tables)) {
  console.log(`- ${table}: ${rows.length} files`);
  if (dry || !rows.length) continue;
  let toWrite = rows;
  if (table === 'users') {
    // La còpia no porta contrasenyes: els usuaris que ja existeixen conserven la seva;
    // els que no hi són es creen amb una contrasenya inservible (cal enviar-los l'enllaç).
    const { data: existing, error } = await db.from('users').select('id');
    if (error) { console.error(`  error a users: ${error.message}`); process.exitCode = 1; continue; }
    const ids = new Set((existing ?? []).map(r => r.id));
    for (const r of rows.filter(r => ids.has(r.id))) {
      const { error: e } = await db.from('users').update(r).eq('id', r.id);
      if (e) { console.error(`  error a users (${r.id}): ${e.message}`); process.exitCode = 1; }
    }
    toWrite = rows.filter(r => !ids.has(r.id)).map(r => ({ ...r, password_hash: `!restaurat-sense-contrasenya-${Date.now()}` }));
    if (toWrite.length) console.log(`  ${toWrite.length} usuaris nous: envia'ls l'enllaç per crear contrasenya`);
  }
  for (let i = 0; i < toWrite.length; i += 500) {
    const { error } = await db.from(table).upsert(toWrite.slice(i, i + 500), { onConflict: KEYS[table] ?? 'id' });
    if (error) { console.error(`  error a ${table}: ${error.message}`); process.exitCode = 1; break; }
  }
}
