-- Legacy rows have no attribution evidence. NULL remains distinct from a
-- refreshed line with no promotion or a transaction with no advertising fees.
ALTER TABLE order_items ADD COLUMN promoted boolean;
ALTER TABLE finance_transactions ADD COLUMN ad_fee integer;

-- A campaign row is a store's UTC daily total, in GBP pence. Reimporting
-- the same campaign and date corrects its figures instead of adding spend.
CREATE TABLE advertising_campaigns (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL,
  day date NOT NULL,
  campaign text NOT NULL CHECK (length(btrim(campaign)) BETWEEN 1 AND 120),
  spend int NOT NULL CHECK (spend >= 0),
  promoted_sales int NOT NULL CHECK (promoted_sales >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (agency_id,client_id,store_id)
    REFERENCES stores(agency_id,client_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX advertising_store_day ON advertising_campaigns(store_id,day,lower(campaign));
ALTER TABLE advertising_campaigns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON advertising_campaigns FROM PUBLIC, darklabs_member, darklabs_worker;
GRANT SELECT, DELETE ON advertising_campaigns TO darklabs_member;
GRANT INSERT(agency_id,client_id,store_id,day,campaign,spend,promoted_sales),
      UPDATE(spend,promoted_sales) ON advertising_campaigns TO darklabs_member;
CREATE POLICY advertising_read ON advertising_campaigns FOR SELECT TO darklabs_member
  USING (client_id IN (SELECT darklabs.clients('data')));
CREATE POLICY advertising_manage ON advertising_campaigns FOR ALL TO darklabs_member
  USING (client_id IN (SELECT darklabs.clients('staff')))
  WITH CHECK (client_id IN (SELECT darklabs.clients('staff')));
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON advertising_campaigns
  FOR EACH ROW EXECUTE FUNCTION darklabs.audit_change();
