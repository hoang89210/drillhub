-- DrillHub 0005: admin data sources (/admin/data-sources). ADDITIVE + IDEMPOTENT.
-- Run as postgres after 0001–0004. 4 new tables, no change to existing tables/rows.
-- Every new table: GRANT to drill_app, ENABLE + FORCE RLS, policy drill_app_all; anon/authenticated get nothing.
-- The app degrades gracefully until this is applied (reads = defaults, writes = HTTP 503 MIGRATION_PENDING).
begin;
set local search_path = drill, extensions;

-- 1. Per-device IoT config. The rig <-> device link stays on drill.rig.iot_device_id.
create table if not exists drill.iot_device (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references drill.project(id) on delete cascade,
  device_id text not null check (device_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$'),
  label text check (length(label) <= 200),
  kind text not null default 'device' check (kind in ('device', 'gateway')),
  silence_minutes int not null default 15 check (silence_minutes between 1 and 10080),
  field_map jsonb not null default '{}'::jsonb,      -- {"depth_m": {"source": "Depth", "unit": "ft"}, ...}
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, device_id)
);

-- 2. Per-device ingest API keys: only a sha256 hash is stored (plaintext shown once at creation).
create table if not exists drill.iot_api_key (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references drill.project(id) on delete cascade,
  device_id text not null,
  key_prefix text not null,                         -- non-secret display prefix, e.g. dhk_ab12cd34
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  label text check (length(label) <= 200),
  created_by text,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by text,
  last_used_at timestamptz
);
create index if not exists iot_api_key_device_idx on drill.iot_api_key (project_id, device_id);

-- 3. Saved Excel column-mapping profiles.
create table if not exists drill.import_mapping_profile (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references drill.project(id) on delete cascade,
  name text not null check (length(name) between 1 and 100),
  mapping jsonb not null,                           -- {"sheets": {...}, "columns": {...}}
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, name)
);

-- 4. Original uploaded file per import (re-download from the history). Max 4 MB (= upload limit).
create table if not exists drill.import_file (
  import_batch_id uuid primary key references drill.import_batch(id) on delete cascade,
  filename text not null,
  content_type text not null,
  size_bytes int not null check (size_bytes between 1 and 4194304),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  content bytea not null,
  created_at timestamptz not null default now()
);

-- Grants + RLS (drill_app only).
grant select, insert, update, delete on drill.iot_device, drill.iot_api_key, drill.import_mapping_profile, drill.import_file to drill_app;
revoke all on drill.iot_device, drill.iot_api_key, drill.import_mapping_profile, drill.import_file from anon, authenticated;
alter table drill.iot_device enable row level security;
alter table drill.iot_device force row level security;
alter table drill.iot_api_key enable row level security;
alter table drill.iot_api_key force row level security;
alter table drill.import_mapping_profile enable row level security;
alter table drill.import_mapping_profile force row level security;
alter table drill.import_file enable row level security;
alter table drill.import_file force row level security;
drop policy if exists drill_app_all on drill.iot_device;
create policy drill_app_all on drill.iot_device for all to drill_app using (true) with check (true);
drop policy if exists drill_app_all on drill.iot_api_key;
create policy drill_app_all on drill.iot_api_key for all to drill_app using (true) with check (true);
drop policy if exists drill_app_all on drill.import_mapping_profile;
create policy drill_app_all on drill.import_mapping_profile for all to drill_app using (true) with check (true);
drop policy if exists drill_app_all on drill.import_file;
create policy drill_app_all on drill.import_file for all to drill_app using (true) with check (true);

commit;
