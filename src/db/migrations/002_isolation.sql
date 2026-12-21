-- Run migrations as a dedicated database owner. At runtime the transaction
-- helpers switch to one of these non-owner roles before executing app SQL.
DO $$
DECLARE
  permission text := CASE WHEN current_setting('server_version_num')::int >= 160000
                          THEN 'SET' ELSE 'MEMBER' END;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'darklabs_member') THEN
    CREATE ROLE darklabs_member NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'darklabs_worker') THEN
    CREATE ROLE darklabs_worker NOLOGIN NOINHERIT;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname IN ('darklabs_member','darklabs_worker')
             AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole)) THEN
    RAISE EXCEPTION 'Unsafe DarkLabs runtime roles';
  END IF;
  IF NOT pg_has_role(current_user, 'darklabs_member', permission) THEN
    GRANT darklabs_member TO CURRENT_USER;
  END IF;
  IF NOT pg_has_role(current_user, 'darklabs_worker', permission) THEN
    GRANT darklabs_worker TO CURRENT_USER;
  END IF;
END $$;

CREATE SCHEMA darklabs;
REVOKE ALL ON SCHEMA darklabs FROM PUBLIC;
GRANT USAGE ON SCHEMA public, darklabs TO darklabs_member, darklabs_worker;
-- Read the authenticated user's grants once per query. SECURITY DEFINER avoids
-- recursive policies on memberships. Its search path cannot be shadowed.
CREATE FUNCTION darklabs.agencies(access_level text)
RETURNS SETOF text STABLE SECURITY DEFINER SET search_path = pg_catalog LANGUAGE sql AS $$
  SELECT DISTINCT m.agency_id FROM public.memberships m
  WHERE m.user_id = current_setting('darklabs.user_id',true)
    AND CASE access_level
      WHEN 'admin' THEN m.role = 'admin'
      WHEN 'staff' THEN m.role IN ('admin','operator')
      WHEN 'all' THEN true
      ELSE false END
$$;
CREATE FUNCTION darklabs.clients(access_level text)
RETURNS SETOF text STABLE SECURITY DEFINER SET search_path = pg_catalog LANGUAGE sql AS $$
  SELECT DISTINCT c.id
  FROM public.memberships m JOIN public.clients c ON m.agency_id = c.agency_id
    AND (m.role = 'admin' OR m.client_id = c.id)
  WHERE m.user_id = current_setting('darklabs.user_id',true)
    AND CASE access_level
      WHEN 'staff' THEN m.role IN ('admin','operator')
      WHEN 'owner' THEN m.role = 'owner'
      WHEN 'data' THEN m.role IN ('admin','operator','owner')
      WHEN 'all' THEN true
      ELSE false END
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA darklabs FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA darklabs TO darklabs_member;

-- No runtime access to auth credentials or OAuth requests. The dedicated
-- Better Auth adapter, invite acceptance and callback services run as owner.
DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['user','session','account','verification','rateLimit',
      'agencies','clients','memberships','invitations','stores','connections','oauth_attempts',
      'sync_history','orders','order_items','listings','costs','finance_transactions',
      'tasks','notes','reports'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, darklabs_member, darklabs_worker', relation);
  END LOOP;
END $$;

GRANT SELECT ON "user", agencies, memberships, clients, invitations, stores, sync_history,
  orders, order_items, listings, costs, finance_transactions, tasks, notes, reports TO darklabs_member;
GRANT UPDATE (name, logo_url, brand_color, branding) ON agencies TO darklabs_member;
GRANT INSERT ON clients TO darklabs_member;
GRANT UPDATE (name, contact_email, avatar_color, business_confirmed) ON clients TO darklabs_member;
GRANT INSERT, DELETE ON memberships, invitations TO darklabs_member;
GRANT INSERT, UPDATE, DELETE ON tasks, notes, reports, costs TO darklabs_member;

CREATE POLICY own_agencies ON agencies FOR SELECT TO darklabs_member
  USING (id IN (SELECT darklabs.agencies('all')));
CREATE POLICY manage_agencies ON agencies FOR UPDATE TO darklabs_member
  USING (id IN (SELECT darklabs.agencies('admin')));
CREATE POLICY own_clients ON clients FOR SELECT TO darklabs_member
  USING (id IN (SELECT darklabs.clients('all')));
CREATE POLICY manage_clients ON clients FOR ALL TO darklabs_member
  USING (agency_id IN (SELECT darklabs.agencies('admin')));
CREATE POLICY edit_business ON clients FOR UPDATE TO darklabs_member
  USING (id IN (SELECT darklabs.clients('owner')));
CREATE POLICY own_memberships ON memberships FOR SELECT TO darklabs_member
  USING (user_id = current_setting('darklabs.user_id',true)
    OR client_id IN (SELECT darklabs.clients('staff'))
    OR (role = 'admin' AND agency_id IN (SELECT darklabs.agencies('staff'))));
CREATE POLICY manage_memberships ON memberships FOR ALL TO darklabs_member
  USING (agency_id IN (SELECT darklabs.agencies('admin')));
CREATE POLICY own_team ON "user" FOR SELECT TO darklabs_member
  USING (id = current_setting('darklabs.user_id',true) OR id IN (SELECT user_id FROM memberships));
CREATE POLICY manage_invitations ON invitations FOR ALL TO darklabs_member
  USING (agency_id IN (SELECT darklabs.agencies('admin')));
CREATE POLICY own_stores ON stores FOR SELECT TO darklabs_member
  USING (client_id IN (SELECT darklabs.clients('all')));
CREATE POLICY own_sync ON sync_history FOR SELECT TO darklabs_member
  USING (client_id IN (SELECT darklabs.clients('staff')));
CREATE POLICY visible_tasks ON tasks FOR SELECT TO darklabs_member
  USING (NOT internal AND client_id IN (SELECT darklabs.clients('owner')));
CREATE POLICY visible_updates ON notes FOR SELECT TO darklabs_member
  USING (NOT internal AND client_id IN (SELECT darklabs.clients('owner')));
CREATE POLICY visible_reports ON reports FOR SELECT TO darklabs_member
  USING (published AND client_id IN (SELECT darklabs.clients('all')));

DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['costs','tasks','notes','reports'] LOOP
    EXECUTE format('CREATE POLICY manage_staff ON %I FOR ALL TO darklabs_member
      USING (client_id IN (SELECT darklabs.clients(''staff'')))', relation);
  END LOOP;
  FOREACH relation IN ARRAY ARRAY['orders','order_items','listings','costs','finance_transactions'] LOOP
    EXECUTE format('CREATE POLICY workspace_data ON %I FOR SELECT TO darklabs_member
      USING (client_id IN (SELECT darklabs.clients(''data'')))', relation);
  END LOOP;
END $$;

GRANT SELECT, UPDATE ON stores TO darklabs_worker;
GRANT SELECT ON costs TO darklabs_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON connections, orders, order_items, listings,
  finance_transactions, sync_history TO darklabs_worker;
CREATE POLICY worker_store ON stores FOR ALL TO darklabs_worker
  USING (agency_id = current_setting('darklabs.agency_id',true)
    AND client_id = current_setting('darklabs.client_id',true)
    AND id = current_setting('darklabs.store_id',true));
DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['connections','orders','order_items','listings','costs',
                                  'finance_transactions','sync_history'] LOOP
    EXECUTE format('CREATE POLICY worker_scope ON %I FOR ALL TO darklabs_worker
      USING (agency_id = current_setting(''darklabs.agency_id'',true)
        AND client_id = current_setting(''darklabs.client_id'',true)
        AND store_id = current_setting(''darklabs.store_id'',true))', relation);
  END LOOP;
END $$;
