-- Capabilities are bound to a single OAuth attempt. Old grants stay read-only.
ALTER TABLE oauth_attempts ADD COLUMN analytics boolean NOT NULL DEFAULT false,
  ADD COLUMN publishing boolean NOT NULL DEFAULT false;
ALTER TABLE stores ADD COLUMN can_publish boolean NOT NULL DEFAULT false,
  ADD COLUMN can_analyse boolean NOT NULL DEFAULT false;
ALTER TABLE sync_history ADD COLUMN payload_version smallint NOT NULL DEFAULT 1;
GRANT UPDATE(can_publish,can_analyse) ON stores TO darklabs_worker;

CREATE TABLE automation_rules (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL,
  creator_id text REFERENCES "user" ON DELETE SET NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  trigger_kind text NOT NULL CHECK(trigger_kind IN ('stock','margin','sales','feedback','target','refunds','dispatch')),
  threshold integer NOT NULL CHECK(threshold BETWEEN 0 AND 2147483647),
  period_days integer NOT NULL CHECK(period_days IN (7,14,30)),
  effect text NOT NULL CHECK(effect IN ('task','notify','report')),
  member_id text,
  enabled boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1,
  matched text,
  checked_at timestamptz,
  last_result text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(agency_id,client_id,store_id,id),
  FOREIGN KEY (agency_id,client_id,store_id) REFERENCES stores(agency_id,client_id,id) ON DELETE CASCADE
);
CREATE INDEX automation_due ON automation_rules(checked_at) WHERE enabled;
CREATE TABLE automation_events (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL,
  rule_id text NOT NULL,
  effect text NOT NULL CHECK(effect IN ('task','notify','report')),
  summary text NOT NULL,
  member_id text,
  resource_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  seen_at timestamptz,
  FOREIGN KEY (agency_id,client_id,store_id,rule_id)
    REFERENCES automation_rules(agency_id,client_id,store_id,id) ON DELETE CASCADE
);
CREATE INDEX automation_history ON automation_events(agency_id,client_id,created_at DESC);
CREATE INDEX automation_inbox ON automation_events(member_id,created_at DESC) WHERE seen_at IS NULL AND effect='notify';
ALTER TABLE automation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON automation_rules,automation_events FROM PUBLIC, darklabs_worker,darklabs_member;
GRANT SELECT,INSERT ON automation_rules,automation_events TO darklabs_member;
GRANT UPDATE (creator_id,name,trigger_kind,threshold,period_days,effect,member_id,enabled,revision,matched,checked_at,last_result)
  ON automation_rules TO darklabs_member;
GRANT UPDATE (seen_at) ON automation_events TO darklabs_member;
CREATE POLICY manage_rules ON automation_rules FOR ALL TO darklabs_member
  USING (agency_id IN (SELECT darklabs.agencies('admin')))
  WITH CHECK (agency_id IN (SELECT darklabs.agencies('admin')) AND creator_id=current_setting('darklabs.user_id',true));
CREATE POLICY admin_history ON automation_events FOR SELECT TO darklabs_member
  USING (agency_id IN (SELECT darklabs.agencies('admin')));
CREATE POLICY rule_event ON automation_events FOR INSERT TO darklabs_member
  WITH CHECK (agency_id IN (SELECT darklabs.agencies('admin')));
CREATE POLICY member_inbox ON automation_events FOR SELECT TO darklabs_member
  USING (effect='notify' AND client_id IN (SELECT darklabs.clients('staff')) AND
    member_id IN (SELECT id FROM memberships WHERE user_id=current_setting('darklabs.user_id',true)));
CREATE POLICY member_seen ON automation_events FOR UPDATE TO darklabs_member
  USING (effect='notify' AND client_id IN (SELECT darklabs.clients('staff')) AND
    member_id IN (SELECT id FROM memberships WHERE user_id=current_setting('darklabs.user_id',true)));
CREATE TRIGGER audit_rule AFTER INSERT OR UPDATE OF revision,enabled ON automation_rules
  FOR EACH ROW EXECUTE FUNCTION darklabs.audit_change();
