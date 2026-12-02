create extension if not exists pgcrypto;

-- Quien sigue (el que crea invitaciones y ve el mapa)
create table owners (
  id            uuid primary key default gen_random_uuid(),
  email         text unique not null,
  name          text not null,
  password_hash text not null,
  created_at    timestamptz not null default now()
);

-- Invitaciones de un solo uso. Solo se guarda el HASH del token.
create table invitations (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references owners(id) on delete cascade,
  label      text not null,                 -- "Mi hijo", "Mamá"...
  token_hash text unique not null,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);

-- Quien es seguido (identidad = su dispositivo, sin registro)
create table tracked (
  id                uuid primary key default gen_random_uuid(),
  display_name      text not null,
  device_token_hash text unique not null,
  push_token        text,
  created_at        timestamptz not null default now()
);

-- Consentimiento: una fila = "esta persona acepta que este owner la vea"
create table shares (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references owners(id) on delete cascade,
  tracked_id       uuid not null references tracked(id) on delete cascade,
  status           text not null default 'active'
                   check (status in ('active','paused','revoked')),
  interval_seconds int  not null default 60,
  consented_at     timestamptz not null default now(),
  revoked_at       timestamptz,
  unique (owner_id, tracked_id)
);

create table locations (
  id          bigserial primary key,
  tracked_id  uuid not null references tracked(id) on delete cascade,
  lat         double precision not null,
  lng         double precision not null,
  accuracy    real,
  battery     smallint,
  recorded_at timestamptz not null,
  received_at timestamptz not null default now()
);
create index on locations (tracked_id, recorded_at desc);

-- Recomendado: borrar histórico antiguo (p. ej. > 30 días) con un cron.
