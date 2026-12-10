-- Inventaire Atos Africa — schéma PostgreSQL (cible de migration)
-- Idempotent : peut être rejoué sans détruire de données.

create table if not exists settings (
  key   text primary key,
  value text not null
);

create table if not exists categories (
  id   integer generated always as identity primary key,
  name text not null unique
);

create table if not exists locations (
  id   integer generated always as identity primary key,
  name text not null unique,
  city text not null default ''
);

create table if not exists operators (
  id   integer generated always as identity primary key,
  name text not null unique,
  role text not null default ''
);

create table if not exists items (
  id             integer generated always as identity primary key,
  reference      text not null unique,
  name           text not null,
  kind           text not null default 'COMPOSANT' check (kind in ('KIT', 'COMPOSANT')),
  category_id    integer references categories (id) on delete set null,
  location_id    integer references locations (id) on delete set null,
  quantity       integer not null default 0 check (quantity >= 0),
  min_quantity   integer not null default 0 check (min_quantity >= 0),
  unit           text not null default 'unité',
  serial         text not null default '',
  status         text not null default 'EN_SERVICE'
                 check (status in ('EN_SERVICE', 'EN_STOCK', 'EN_REPARATION', 'REFORME', 'PERDU')),
  condition      text not null default 'BON'
                 check (condition in ('NEUF', 'BON', 'USE', 'HS')),
  holder         text not null default '',
  supplier       text not null default '',
  purchase_date  date,
  purchase_price integer not null default 0 check (purchase_price >= 0),
  notes          text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists items_category_idx on items (category_id);
create index if not exists items_location_idx on items (location_id);
create index if not exists items_status_idx on items (status);
create index if not exists items_kind_idx on items (kind);

create table if not exists kit_components (
  id           integer generated always as identity primary key,
  kit_id       integer not null references items (id) on delete cascade,
  component_id integer not null references items (id) on delete cascade,
  quantity     integer not null default 1 check (quantity > 0),
  unique (kit_id, component_id)
);

create table if not exists movements (
  id             integer generated always as identity primary key,
  item_id        integer not null references items (id) on delete cascade,
  type           text not null
                 check (type in ('ENTREE', 'SORTIE', 'AJUSTEMENT', 'TRANSFERT', 'CHANGEMENT_ETAT', 'MAINTENANCE')),
  quantity_delta integer not null default 0,
  quantity_after integer not null default 0,
  from_location  text not null default '',
  to_location    text not null default '',
  status_before  text not null default '',
  status_after   text not null default '',
  reason         text not null default '',
  operator       text not null default '',
  created_at     timestamptz not null default now()
);
create index if not exists movements_item_idx on movements (item_id, created_at desc);
create index if not exists movements_date_idx on movements (created_at desc);

create table if not exists recaps (
  id           integer generated always as identity primary key,
  scope        text not null check (scope in ('ITEM', 'PERIOD', 'GLOBAL')),
  item_id      integer references items (id) on delete cascade,
  period_start timestamptz,
  period_end   timestamptz,
  body         text not null,
  created_at   timestamptz not null default now()
);

create table if not exists users (
  id            integer generated always as identity primary key,
  username      text not null unique,
  display_name  text not null default '',
  password_hash text not null,
  role          text not null default 'admin' check (role in ('admin', 'operateur')),
  created_at    timestamptz not null default now()
);

create table if not exists sessions (
  id         text primary key,
  user_id    integer not null references users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_user_idx on sessions (user_id);
create index if not exists sessions_expiry_idx on sessions (expires_at);

create table if not exists bot_messages (
  id         integer generated always as identity primary key,
  role       text not null check (role in ('USER', 'BOT')),
  body       text not null,
  intent     text not null default '',
  item_id    integer references items (id) on delete set null,
  created_at timestamptz not null default now()
);

/* ---------------- Modules opérationnels (tables dédiées) ---------------- */

create table if not exists kit_templates (
  id         integer generated always as identity primary key,
  reference  text not null unique,
  model      text not null,
  category   text not null default '',
  components text not null default '',
  quantity   integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists assignments (
  id         integer generated always as identity primary key,
  equipment  text not null,
  holder     text not null,
  location   text not null default '',
  status     text not null default 'EN_SERVICE',
  date       date,
  created_at timestamptz not null default now()
);

create table if not exists manifests (
  id          integer generated always as identity primary key,
  number      text not null unique,
  kit         text not null default '',
  destination text not null default '',
  status      text not null default 'BROUILLON',
  sealed_at   date,
  created_at  timestamptz not null default now()
);

create table if not exists receptions (
  id         integer generated always as identity primary key,
  date       date,
  reference  text not null,
  equipment  text not null default '',
  condition  text not null default 'BON',
  finding    text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists returns (
  id         integer generated always as identity primary key,
  date       date,
  equipment  text not null,
  reason     text not null default '',
  quantity   integer not null default 1,
  status     text not null default 'EN_ATTENTE',
  created_at timestamptz not null default now()
);

create table if not exists disputes (
  id         integer generated always as identity primary key,
  reference  text not null,
  subject    text not null,
  type       text not null default 'AUTRE',
  status     text not null default 'OUVERT',
  priority   text not null default 'MOYENNE',
  date       date,
  created_at timestamptz not null default now()
);

create table if not exists maintenance (
  id           integer generated always as identity primary key,
  date         date,
  equipment    text not null,
  intervention text not null default '',
  operator     text not null default '',
  status       text not null default 'OUVERT',
  created_at   timestamptz not null default now()
);

create table if not exists inventories (
  id         integer generated always as identity primary key,
  reference  text not null unique,
  date       date,
  location   text not null default '',
  status     text not null default 'EN_COURS',
  gaps       integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists consumables (
  id         integer generated always as identity primary key,
  reference  text not null unique,
  name       text not null,
  category   text not null default '',
  quantity   integer not null default 0,
  threshold  integer not null default 0,
  status     text not null default 'EN_STOCK',
  created_at timestamptz not null default now()
);

create table if not exists teams (
  id         integer generated always as identity primary key,
  name       text not null unique,
  lead       text not null default '',
  members    integer not null default 0,
  created_at timestamptz not null default now()
);
