-- Fiber Event Pass (Week 07 MVP) - Initial SQLite Schema
-- Enforces uniqueness, foreign keys, and separate payment / issuance / check-in lifecycles.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('organiser', 'attendee', 'merchant')),
  display_name TEXT NOT NULL,
  wallet_address TEXT,
  is_demo INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  numeric_event_id TEXT NOT NULL UNIQUE,
  organiser_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  price_shannons TEXT NOT NULL,
  price_ckb TEXT NOT NULL,
  total_tickets INTEGER NOT NULL CHECK (total_tickets > 0),
  available_tickets INTEGER NOT NULL CHECK (available_tickets >= 0 AND available_tickets <= total_tickets),
  status TEXT NOT NULL CHECK (status IN ('Draft', 'Published', 'Closed', 'Cancelled')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ticket_types (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  price_shannons TEXT NOT NULL,
  price_ckb TEXT NOT NULL,
  total_quantity INTEGER NOT NULL CHECK (total_quantity > 0),
  available_quantity INTEGER NOT NULL CHECK (available_quantity >= 0),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id),
  ticket_type_id TEXT REFERENCES ticket_types(id),
  attendee_wallet TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity = 1),
  amount_shannons TEXT NOT NULL,
  amount_ckb TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'Fibt',
  status TEXT NOT NULL CHECK (status IN ('Pending', 'Paid', 'Expired', 'Cancelled')),
  inventory_reserved INTEGER NOT NULL DEFAULT 1 CHECK (inventory_reserved IN (0, 1)),
  late_settlement INTEGER NOT NULL DEFAULT 0 CHECK (late_settlement IN (0, 1)),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  paid_at INTEGER
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  order_kind TEXT NOT NULL CHECK (order_kind IN ('ticket', 'merchant')),
  order_id TEXT NOT NULL,
  receiver_node TEXT NOT NULL,
  invoice TEXT NOT NULL UNIQUE,
  payment_hash TEXT NOT NULL UNIQUE,
  amount_shannons TEXT NOT NULL,
  amount_ckb TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'Fibt',
  status TEXT NOT NULL CHECK (status IN ('Pending', 'Paid', 'Expired', 'Failed', 'Uncertain')),
  idempotency_key TEXT UNIQUE,
  fee_shannons TEXT,
  failed_error TEXT,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  verified_at INTEGER
);

CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  event_id TEXT NOT NULL REFERENCES events(id),
  owner_wallet TEXT NOT NULL,
  spore_id TEXT UNIQUE,
  state_type_id TEXT UNIQUE,
  mint_tx_hash TEXT UNIQUE,
  issuance_status TEXT NOT NULL CHECK (issuance_status IN ('Pending', 'Submitted', 'Verified', 'Failed')),
  onchain_verified INTEGER NOT NULL DEFAULT 0 CHECK (onchain_verified IN (0, 1)),
  checked_in INTEGER NOT NULL DEFAULT 0 CHECK (checked_in IN (0, 1)),
  checked_in_at INTEGER,
  onchain_checkin_tx_hash TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ticket_issuance_jobs (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  event_id TEXT NOT NULL REFERENCES events(id),
  attendee_wallet TEXT NOT NULL,
  issuer_wallet TEXT,
  status TEXT NOT NULL CHECK (status IN ('Queued', 'AwaitingSignature', 'Submitted', 'Verified', 'Failed')),
  tx_hash TEXT UNIQUE,
  spore_id TEXT,
  state_type_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS checkin_challenges (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id),
  event_id TEXT NOT NULL REFERENCES events(id),
  spore_id TEXT NOT NULL,
  owner_wallet TEXT NOT NULL,
  nonce TEXT NOT NULL UNIQUE,
  action TEXT NOT NULL DEFAULT 'checkin',
  message TEXT NOT NULL,
  hmac TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0 CHECK (consumed IN (0, 1)),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS checkins (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL UNIQUE REFERENCES tickets(id),
  event_id TEXT NOT NULL REFERENCES events(id),
  challenge_id TEXT NOT NULL UNIQUE REFERENCES checkin_challenges(id),
  verified_by TEXT NOT NULL,
  auth_method TEXT NOT NULL CHECK (auth_method IN ('wallet_signature', 'challenge_hmac')),
  mode TEXT NOT NULL CHECK (mode IN ('offchain', 'onchain')),
  onchain_tx_hash TEXT UNIQUE,
  checked_in_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS merchant_orders (
  id TEXT PRIMARY KEY,
  event_id TEXT REFERENCES events(id),
  product_name TEXT NOT NULL,
  amount_shannons TEXT NOT NULL,
  amount_ckb TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'Fibt',
  receiver_node TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Pending', 'Paid', 'Expired', 'Cancelled')),
  fulfilled INTEGER NOT NULL DEFAULT 0 CHECK (fulfilled IN (0, 1)),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  paid_at INTEGER,
  fulfilled_at INTEGER
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  detail_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_event ON orders(event_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_kind, order_id);
CREATE INDEX IF NOT EXISTS idx_tickets_event ON tickets(event_id);
CREATE INDEX IF NOT EXISTS idx_tickets_owner ON tickets(owner_wallet);
CREATE INDEX IF NOT EXISTS idx_merchant_orders_status ON merchant_orders(status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
