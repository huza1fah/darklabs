-- The earliest outstanding deadline supplied by eBay, never an estimate.
ALTER TABLE orders ADD COLUMN ship_by timestamptz;
CREATE INDEX orders_awaiting_ship_by ON orders(store_id,ship_by)
  WHERE status='awaiting_dispatch';

-- Each source keeps its last successful result when a refresh fails.
CREATE TABLE health_snapshots (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL,
  feed text NOT NULL CHECK (feed IN ('feedback','current','projected')),
  state text NOT NULL CHECK (state IN ('ok','consent','limited','permissions','unavailable')),
  checked_at timestamptz NOT NULL DEFAULT now(),
  synced_at timestamptz,
  profile jsonb,
  UNIQUE(store_id,feed),
  FOREIGN KEY (agency_id,client_id,store_id) REFERENCES stores(agency_id,client_id,id) ON DELETE CASCADE
);

-- No buyer details, comment bodies, free-form notes or access tokens.
CREATE TABLE health_events (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('feedback','return','dispute')),
  reference text NOT NULL CHECK (length(reference) BETWEEN 1 AND 160),
  source text NOT NULL DEFAULT 'staff' CHECK (source IN ('staff','ebay')),
  occurred_at timestamptz NOT NULL,
  first_seen_only boolean NOT NULL DEFAULT false,
  due_at timestamptz,
  resolved_at timestamptz,
  withdrawn_at timestamptz,
  CHECK (source='staff' OR kind='feedback'),
  CHECK (due_at IS NULL OR due_at>=occurred_at),
  UNIQUE(store_id,kind,reference),
  FOREIGN KEY (agency_id,client_id,store_id) REFERENCES stores(agency_id,client_id,id) ON DELETE CASCADE
);
CREATE INDEX health_events_by_store ON health_events(store_id,occurred_at DESC);
CREATE INDEX health_events_open ON health_events(agency_id,client_id,store_id,kind)
  WHERE resolved_at IS NULL AND withdrawn_at IS NULL;

ALTER TABLE health_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE health_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON health_events,health_snapshots FROM PUBLIC,darklabs_member,darklabs_worker;
GRANT SELECT ON health_events,health_snapshots TO darklabs_member,darklabs_worker;
GRANT INSERT(agency_id,client_id,store_id,kind,reference,occurred_at,due_at),
      UPDATE(resolved_at) ON health_events TO darklabs_member;
GRANT INSERT(agency_id,client_id,store_id,kind,reference,source,occurred_at,first_seen_only),
      UPDATE(source,occurred_at,first_seen_only,withdrawn_at) ON health_events TO darklabs_worker;
GRANT INSERT,UPDATE(state,checked_at,synced_at,profile) ON health_snapshots TO darklabs_worker;

CREATE POLICY visible_health_events ON health_events FOR SELECT TO darklabs_member
  USING (client_id IN (SELECT darklabs.clients('data')));
CREATE POLICY visible_health_snapshots ON health_snapshots FOR SELECT TO darklabs_member
  USING (client_id IN (SELECT darklabs.clients('data')));
CREATE POLICY record_health_events ON health_events FOR INSERT TO darklabs_member
  WITH CHECK (client_id IN (SELECT darklabs.clients('staff')) AND source='staff');
CREATE POLICY review_health_events ON health_events FOR UPDATE TO darklabs_member
  USING (client_id IN (SELECT darklabs.clients('staff')) AND withdrawn_at IS NULL)
  WITH CHECK (client_id IN (SELECT darklabs.clients('staff')) AND withdrawn_at IS NULL);

CREATE POLICY sync_health_snapshots ON health_snapshots FOR ALL TO darklabs_worker
  USING (agency_id=current_setting('darklabs.agency_id',true)
    AND client_id=current_setting('darklabs.client_id',true)
    AND store_id=current_setting('darklabs.store_id',true));
CREATE POLICY sync_feedback ON health_events FOR ALL TO darklabs_worker
  USING (agency_id=current_setting('darklabs.agency_id',true)
    AND client_id=current_setting('darklabs.client_id',true)
    AND store_id=current_setting('darklabs.store_id',true) AND kind='feedback')
  WITH CHECK (agency_id=current_setting('darklabs.agency_id',true)
    AND client_id=current_setting('darklabs.client_id',true)
    AND store_id=current_setting('darklabs.store_id',true) AND kind='feedback' AND source='ebay');

CREATE TRIGGER audit_health_change AFTER INSERT OR UPDATE OR DELETE ON health_events
  FOR EACH ROW EXECUTE FUNCTION darklabs.audit_change();
