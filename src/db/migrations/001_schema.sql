-- PostgreSQL 15+. Every scoped reference validates the entire ancestry, not
-- just the last ID. This also makes a store purge an atomic cascading delete.
CREATE TABLE "user" (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  "emailVerified" boolean NOT NULL DEFAULT false,
  image text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX user_email_normalized ON "user" (lower(email));
CREATE TABLE session (
  id text PRIMARY KEY,
  "expiresAt" timestamptz NOT NULL,
  token text NOT NULL UNIQUE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "ipAddress" text,
  "userAgent" text,
  "userId" text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE
);
CREATE INDEX session_by_user ON session ("userId");
CREATE TABLE account (
  id text PRIMARY KEY,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  scope text,
  password text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("providerId", "accountId")
);
CREATE INDEX account_user ON account ("userId");
CREATE TABLE verification (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verification_identifier ON verification (identifier);
CREATE TABLE "rateLimit" (
  id text PRIMARY KEY,
  key text NOT NULL UNIQUE,
  count integer NOT NULL,
  "lastRequest" bigint NOT NULL
);

CREATE TABLE agencies (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name text NOT NULL CHECK (btrim(name) <> ''),
  logo_url text,
  brand_color text NOT NULL DEFAULT '#625bf6',
  branding jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(branding) = 'object'),
  domain text,
  domain_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT domain_verified OR domain IS NOT NULL)
);
CREATE UNIQUE INDEX verified_domains ON agencies (lower(domain)) WHERE domain_verified;
CREATE TABLE clients (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL REFERENCES agencies ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  contact_email text,
  avatar_color text NOT NULL DEFAULT '#635bff',
  business_confirmed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agency_id, id)
);
CREATE TABLE memberships (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL REFERENCES agencies ON DELETE CASCADE,
  client_id text,
  user_id text NOT NULL REFERENCES "user" ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('admin','operator','owner','viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((role = 'admin') = (client_id IS NULL)),
  UNIQUE NULLS NOT DISTINCT (agency_id, user_id, client_id),
  FOREIGN KEY (agency_id, client_id) REFERENCES clients (agency_id, id) ON DELETE CASCADE
);
CREATE INDEX membership_by_user ON memberships (user_id, agency_id, role, client_id);
CREATE TABLE invitations (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL REFERENCES agencies ON DELETE CASCADE,
  client_id text,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','operator','owner','viewer')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  invited_by text REFERENCES "user" ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((role = 'admin') = (client_id IS NULL)),
  FOREIGN KEY (agency_id, client_id) REFERENCES clients (agency_id, id) ON DELETE CASCADE
);
CREATE INDEX invitations_pending ON invitations (agency_id, client_id, expires_at) WHERE accepted_at IS NULL;

CREATE TABLE stores (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','importing','connected','reconnect')),
  last_synced_at timestamptz,
  progress integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  seller_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agency_id, client_id, id),
  FOREIGN KEY (agency_id, client_id) REFERENCES clients (agency_id, id) ON DELETE CASCADE
);
CREATE TABLE connections (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL UNIQUE,
  tokens text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (agency_id, client_id, store_id) REFERENCES stores (agency_id, client_id, id) ON DELETE CASCADE
);
CREATE TABLE oauth_attempts (
  state_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user" ON DELETE CASCADE,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (agency_id, client_id) REFERENCES clients (agency_id, id) ON DELETE CASCADE,
  FOREIGN KEY (agency_id, client_id, store_id) REFERENCES stores (agency_id, client_id, id) ON DELETE CASCADE
);
CREATE INDEX oauth_expiry ON oauth_attempts (expires_at);
CREATE TABLE sync_history (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL,
  kind text NOT NULL,
  status text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  retry_at timestamptz,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (agency_id, client_id, store_id) REFERENCES stores (agency_id, client_id, id) ON DELETE CASCADE
);
CREATE INDEX sync_by_store ON sync_history (store_id, kind, started_at DESC);

-- All monetary amounts are integers in GBP pence. Unknown costs and fees
-- remain NULL until the store has provided the relevant data.
CREATE TABLE orders (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL,
  order_ref text NOT NULL,
  import_hash text,
  ordered_at timestamptz NOT NULL,
  status text NOT NULL,
  total integer NOT NULL,
  refund integer NOT NULL DEFAULT 0,
  fee integer,
  cost integer,
  reconciled_at timestamptz,
  needs_attention boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (reconciled_at IS NULL OR (fee IS NOT NULL AND cost IS NOT NULL)),
  UNIQUE (store_id, order_ref),
  UNIQUE (agency_id, client_id, store_id, id),
  FOREIGN KEY (agency_id, client_id, store_id) REFERENCES stores (agency_id, client_id, id) ON DELETE CASCADE
);
CREATE INDEX orders_by_date ON orders (agency_id, ordered_at DESC);
CREATE INDEX orders_client_by_date ON orders (client_id, ordered_at DESC);
CREATE INDEX orders_store_by_date ON orders (store_id, ordered_at DESC);
CREATE INDEX orders_attention ON orders (agency_id, client_id, ordered_at DESC) WHERE needs_attention;
CREATE TABLE order_items (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL,
  order_id text NOT NULL,
  sku text,
  title text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  amount integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (agency_id, client_id, store_id, order_id)
    REFERENCES orders (agency_id, client_id, store_id, id) ON DELETE CASCADE
);
CREATE INDEX items_by_order ON order_items (order_id);
CREATE INDEX items_by_product ON order_items (store_id, sku);
CREATE TABLE listings (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL,
  sku text NOT NULL,
  title text NOT NULL,
  price integer,
  stock integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, sku),
  FOREIGN KEY (agency_id, client_id, store_id) REFERENCES stores (agency_id, client_id, id) ON DELETE CASCADE
);
CREATE TABLE costs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL,
  sku text NOT NULL,
  unit_cost integer NOT NULL CHECK (unit_cost >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, sku),
  FOREIGN KEY (agency_id, client_id, store_id) REFERENCES stores (agency_id, client_id, id) ON DELETE CASCADE
);
CREATE TABLE finance_transactions (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL,
  transaction_id text NOT NULL,
  order_ref text,
  kind text NOT NULL,
  amount integer NOT NULL,
  fee integer,
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, transaction_id, kind),
  FOREIGN KEY (agency_id, client_id, store_id) REFERENCES stores (agency_id, client_id, id) ON DELETE CASCADE
);
CREATE INDEX finance_by_order ON finance_transactions (store_id, order_ref);
CREATE INDEX finance_by_date ON finance_transactions (store_id, occurred_at);

CREATE TABLE tasks (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  title text NOT NULL CHECK (btrim(title) <> ''),
  description text,
  assignee_id text REFERENCES "user" ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','done')),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  due_date date,
  internal boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (agency_id, client_id) REFERENCES clients (agency_id, id) ON DELETE CASCADE
);
CREATE INDEX tasks_by_workspace ON tasks (agency_id, client_id, status, due_date);
CREATE TABLE notes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  author_id text REFERENCES "user" ON DELETE SET NULL,
  body text NOT NULL CHECK (btrim(body) <> ''),
  internal boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (agency_id, client_id) REFERENCES clients (agency_id, id) ON DELETE CASCADE
);
CREATE INDEX notes_by_workspace ON notes (agency_id, client_id, created_at DESC);
CREATE TABLE reports (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  title text NOT NULL CHECK (btrim(title) <> ''),
  period_start date NOT NULL,
  period_end date NOT NULL,
  body text NOT NULL,
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_start <= period_end),
  FOREIGN KEY (agency_id, client_id) REFERENCES clients (agency_id, id) ON DELETE CASCADE
);
CREATE INDEX reports_by_workspace ON reports (agency_id, client_id, period_end DESC);
