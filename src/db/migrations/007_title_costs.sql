-- Staff may explicitly assign a unit cost to an exact title where eBay
-- supplied no SKU. Never mix this namespace with external SKU values.
CREATE TABLE title_costs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 256 AND btrim(title) <> ''),
  unit_cost integer NOT NULL CHECK (unit_cost BETWEEN 0 AND 99999999),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(store_id,title),
  FOREIGN KEY (agency_id,client_id,store_id) REFERENCES stores(agency_id,client_id,id) ON DELETE CASCADE
);
ALTER TABLE title_costs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON title_costs FROM PUBLIC, darklabs_member, darklabs_worker;
GRANT SELECT ON title_costs TO darklabs_member, darklabs_worker;
GRANT INSERT (agency_id,client_id,store_id,title,unit_cost), UPDATE (unit_cost) ON title_costs TO darklabs_member;
CREATE POLICY visible_title_costs ON title_costs FOR SELECT TO darklabs_member
  USING (client_id IN (SELECT darklabs.clients('data')));
CREATE POLICY add_title_costs ON title_costs FOR INSERT TO darklabs_member
  WITH CHECK (client_id IN (SELECT darklabs.clients('staff')));
CREATE POLICY edit_title_costs ON title_costs FOR UPDATE TO darklabs_member
  USING (client_id IN (SELECT darklabs.clients('staff')))
  WITH CHECK (client_id IN (SELECT darklabs.clients('staff')));
CREATE POLICY reconcile_title_costs ON title_costs FOR SELECT TO darklabs_worker
  USING (agency_id = current_setting('darklabs.agency_id',true)
     AND client_id = current_setting('darklabs.client_id',true)
     AND store_id = current_setting('darklabs.store_id',true));
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON title_costs
  FOR EACH ROW EXECUTE FUNCTION darklabs.audit_change();
