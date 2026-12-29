'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {PGlite} = require('@electric-sql/pglite');

const base = path.join(__dirname, '..');
const migrations = ['supabase.sql', 'supabase-count-rpc.sql', 'supabase-latest-counts.sql',
  'supabase-team-permissions.sql', 'supabase-finalization.sql', 'supabase-finalization-item-guard.sql',
  'supabase-rpc-permissions.sql', 'supabase-guest-links.sql', 'supabase-per-person-counts.sql',
  'supabase-signed-counts.sql', 'supabase-live-pack.sql', 'supabase-blister.sql', 'supabase-infer-blisters.sql',
  'supabase-session-pack.sql', 'supabase-count-history.sql', 'supabase-count-receipt.sql',
  'supabase-count-consistency.sql', 'supabase-list-runs.sql', 'supabase-count-stock.sql',
  'supabase-group-plans.sql', 'supabase-previous-report.sql', 'supabase-team-snapshot.sql'];

// Same migrations and simulated Auth claims for the SQL suite and mobile browsers.
async function testDatabase(users) {
  const db = await PGlite.create();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users(id uuid primary key, is_anonymous boolean not null, email_confirmed_at timestamptz);
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
    grant usage on schema auth, public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
  `);
  for (const user of users)
    await db.query('insert into auth.users(id,is_anonymous,email_confirmed_at) values($1,$2,case when $3 then now() end)',
      [user.sub, !!user.is_anonymous, !!user.email && !user.is_anonymous && user.email_verified !== false]);
  for (const migration of migrations)
    await db.exec(fs.readFileSync(path.join(base, migration), 'utf8'));
  return db;
}

async function queryAs(db, user, sql, params = []) {
  // Keep role and claims scoped to one request, including concurrent browser calls.
  return db.transaction(async tx => {
    await tx.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(user || {})]);
    await tx.exec(user ? 'set local role authenticated' : 'set local role anon');
    return tx.query(sql, params);
  });
}
module.exports = {testDatabase, queryAs};
