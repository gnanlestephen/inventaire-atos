-- Inventaire Atos Africa — schéma SQLite
--
-- Conventions
--   * identifiants entiers auto-incrémentés ;
--   * horodatages ISO 8601 en UTC (text), donc comparables lexicalement ;
--   * quantités entières, jamais décimales ;
--   * montants en FCFA entiers ;
--   * énumérations en text + CHECK.
--
-- Le fichier est idempotent : il peut être rejoué sans détruire de données.

create table if not exists settings (
  key   text primary key,
  value text not null
);

create table if not exists categories (
  id   integer primary key autoincrement,
  name text not null unique
);

create table if not exists locations (
  id   integer primary key autoincrement,
  name text not null unique,
  city text not null default ''
);

create table if not exists operators (
  id   integer primary key autoincrement,
  name text not null unique,
  role text not null default ''
);

create table if not exists items (
  id             integer primary key autoincrement,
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
  purchase_date  text,
  purchase_price integer not null default 0 check (purchase_price >= 0),
  notes          text not null default '',
  created_at     text not null,
  updated_at     text not null
);
create index if not exists items_category_idx on items (category_id);
create index if not exists items_location_idx on items (location_id);
create index if not exists items_status_idx on items (status);

-- Composition d'un kit : ce que contient un kit (nomenclature, pas du stock).
create table if not exists kit_components (
  id           integer primary key autoincrement,
  kit_id       integer not null references items (id) on delete cascade,
  component_id integer not null references items (id) on delete cascade,
  quantity     integer not null default 1 check (quantity > 0),
  unique (kit_id, component_id)
);
create index if not exists kit_components_kit_idx on kit_components (kit_id);
create index if not exists kit_components_component_idx on kit_components (component_id);

create table if not exists movements (
  id             integer primary key autoincrement,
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
  created_at     text not null
);
create index if not exists movements_item_idx on movements (item_id, created_at desc);
create index if not exists movements_date_idx on movements (created_at desc);

-- Récaps produits par le bot, conservés pour l'audit.
create table if not exists recaps (
  id           integer primary key autoincrement,
  scope        text not null check (scope in ('ITEM', 'PERIOD', 'GLOBAL')),
  item_id      integer references items (id) on delete cascade,
  period_start text,
  period_end   text,
  body         text not null,
  created_at   text not null
);
create index if not exists recaps_created_idx on recaps (created_at desc);

-- Comptes de connexion (auth locale, mots de passe hachés en scrypt).
create table if not exists users (
  id            integer primary key autoincrement,
  username      text not null unique,
  display_name  text not null default '',
  password_hash text not null,
  role          text not null default 'admin' check (role in ('admin', 'operateur')),
  created_at    text not null
);

-- Sessions ouvertes : un cookie HttpOnly porte l'identifiant de session.
create table if not exists sessions (
  id         text primary key,
  user_id    integer not null references users (id) on delete cascade,
  created_at text not null,
  expires_at text not null
);
create index if not exists sessions_user_idx on sessions (user_id);
create index if not exists sessions_expiry_idx on sessions (expires_at);

-- Historique de la conversation avec le bot.
create table if not exists bot_messages (
  id         integer primary key autoincrement,
  role       text not null check (role in ('USER', 'BOT')),
  body       text not null,
  intent     text not null default '',
  item_id    integer references items (id) on delete set null,
  created_at text not null
);
