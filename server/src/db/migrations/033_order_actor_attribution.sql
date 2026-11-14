ALTER TABLE orders ADD COLUMN IF NOT EXISTS confirmed_by JSONB;

CREATE OR REPLACE FUNCTION order_actor_snapshot(label TEXT) RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE parts TEXT[]; person RECORD;
BEGIN
 parts:=regexp_match(label,'^(Admin|Staff) #([0-9]{1,18})$','i');
 IF parts IS NULL THEN RETURN NULL; END IF;
 SELECT id,role,COALESCE(NULLIF(TRIM(CONCAT_WS(' ',first_name,last_name)),''),NULLIF(username,''),INITCAP(role)||' #'||id) AS name
 INTO person FROM users WHERE id=parts[2]::bigint AND role=LOWER(parts[1]);
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('userId',person.id,'name',person.name,'role',person.role);
END;
$$;

CREATE OR REPLACE FUNCTION record_order_confirmation_actor() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE snapshot JSONB;
BEGIN
 IF OLD.admin_confirmed_at IS NULL AND NEW.admin_confirmed_at IS NOT NULL THEN
  snapshot:=order_actor_snapshot(current_setting('delivery.actor',true));
  IF snapshot IS NOT NULL THEN NEW.confirmed_by:=snapshot||jsonb_build_object('at',NEW.admin_confirmed_at); END IF;
 ELSE NEW.confirmed_by:=OLD.confirmed_by;
 END IF;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS order_confirmation_actor ON orders;
CREATE TRIGGER order_confirmation_actor BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION record_order_confirmation_actor();

CREATE OR REPLACE FUNCTION record_system_order_actor_name() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE snapshot JSONB;
BEGIN
 snapshot:=order_actor_snapshot(NEW.actor);
 IF snapshot IS NOT NULL THEN NEW.actor:=(snapshot->>'name')||' · '||INITCAP(snapshot->>'role')||' #'||(snapshot->>'userId'); END IF;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS system_order_actor_name ON system_order_events;
CREATE TRIGGER system_order_actor_name BEFORE INSERT ON system_order_events FOR EACH ROW EXECUTE FUNCTION record_system_order_actor_name();
