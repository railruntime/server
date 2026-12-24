CREATE TABLE IF NOT EXISTS activity (
    seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    actor text NOT NULL,
    area text NOT NULL,
    action text NOT NULL,
    subject text NOT NULL
);
CREATE INDEX IF NOT EXISTS activity_area ON activity(area,seq DESC);

-- Only copy explicit display fields. Never serialize entire rows into the journal.
CREATE OR REPLACE FUNCTION record_activity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    who text := current_setting('railruntime.actor',true);
    verb text := CASE TG_OP WHEN 'INSERT' THEN 'Created' WHEN 'DELETE' THEN 'Deleted' ELSE 'Updated' END;
    item text;
    target record;
BEGIN
    -- A missing setting means a migration or direct SQL outside the application.
    IF coalesce(who,'')='' THEN RETURN NULL; END IF;
    IF TG_OP='DELETE' THEN target := OLD; ELSE target := NEW; END IF;
    CASE TG_TABLE_NAME
    WHEN 'local_account' THEN
        item := target.username || ' · ' || target.role;
        IF TG_OP='UPDATE' THEN
            verb := CASE
                WHEN NEW.disabled AND NOT OLD.disabled THEN 'Disabled'
                WHEN OLD.disabled AND NOT NEW.disabled THEN 'Enabled'
                WHEN OLD.role <> NEW.role THEN 'Changed role'
                WHEN OLD.verifier <> NEW.verifier THEN 'Reset password'
                ELSE 'Updated' END;
            IF OLD.verifier <> NEW.verifier AND verb <> 'Reset password' THEN
                item := item || ' · password reset';
            END IF;
        END IF;
    WHEN 'equipment' THEN
        item := concat_ws(' ',target.kind,nullif(target.reporting_mark,''),target.road_number);
    WHEN 'movement' THEN
        verb := 'Moved';
        item := concat_ws(' · ',nullif(NEW.consist_name,''),NEW.label,NEW.origin || ' → ' || NEW.destination);
    WHEN 'freight' THEN
        -- A separate transfer event records a load handed off at a terminal.
        IF target.car_id IS NULL THEN RETURN NULL; END IF;
        verb := CASE WHEN TG_OP='INSERT' THEN 'Assigned'
            WHEN TG_OP='DELETE' AND OLD.stage='unloading' THEN 'Delivered'
            WHEN TG_OP='DELETE' THEN 'Cancelled'
            WHEN NEW.stage='loading' THEN 'Started loading'
            WHEN NEW.stage='loaded' THEN 'Loaded'
            ELSE 'Started unloading' END;
        SELECT concat_ws(' ', '#' || target.id, e.kind, nullif(e.reporting_mark,''), e.road_number,
            '·',trim_scale(target.amount),c.unit,c.name)
        INTO item FROM equipment e, commodity c WHERE e.id=target.car_id AND c.id=target.commodity_id;
    WHEN 'car_capacity' THEN
        SELECT concat_ws(' ','Capacity ·',e.kind,nullif(e.reporting_mark,''),e.road_number,'·',c.name)
        INTO item FROM equipment e, commodity c WHERE e.id=target.car_id AND c.id=target.commodity_id;
        IF item IS NULL THEN RETURN NULL; END IF;
    WHEN 'inventory' THEN
        SELECT concat_ws(' ',i.name,target.direction,c.name) INTO item
        FROM industry i, commodity c WHERE i.id=target.industry_id AND c.id=target.commodity_id;
    WHEN 'simulation' THEN
        verb := CASE WHEN NEW.auto_freight THEN 'Enabled' ELSE 'Disabled' END;
        item := 'Automatic freight planning';
    ELSE
        item := initcap(TG_TABLE_NAME) || ' · ' || target.name;
        IF TG_OP='UPDATE' AND OLD.name <> NEW.name THEN
            item := initcap(TG_TABLE_NAME) || ' · ' || OLD.name || ' → ' || NEW.name;
        END IF;
    END CASE;
    INSERT INTO activity(actor,area,action,subject) VALUES(who,TG_ARGV[0],verb,item);
    RETURN NULL;
END $$;

CREATE OR REPLACE TRIGGER log_change AFTER INSERT OR UPDATE OR DELETE ON local_account
FOR EACH ROW EXECUTE FUNCTION record_activity('Accounts');
CREATE OR REPLACE TRIGGER log_change AFTER INSERT OR UPDATE OR DELETE ON railroad
FOR EACH ROW EXECUTE FUNCTION record_activity('Railroad');
CREATE OR REPLACE TRIGGER log_change AFTER INSERT OR UPDATE OF road_number,kind,reporting_mark,manufacturer,classification,notes,photo OR DELETE ON equipment
FOR EACH ROW EXECUTE FUNCTION record_activity('Roster');
CREATE OR REPLACE TRIGGER log_change AFTER INSERT OR UPDATE OF name OR DELETE ON consist
FOR EACH ROW EXECUTE FUNCTION record_activity('Roster');
CREATE OR REPLACE TRIGGER log_change AFTER INSERT ON movement
FOR EACH ROW EXECUTE FUNCTION record_activity('Movements');
CREATE OR REPLACE TRIGGER log_change AFTER INSERT OR UPDATE OR DELETE ON location
FOR EACH ROW EXECUTE FUNCTION record_activity('Layout');
CREATE OR REPLACE TRIGGER log_change AFTER INSERT OR UPDATE OR DELETE ON track
FOR EACH ROW EXECUTE FUNCTION record_activity('Layout');
CREATE OR REPLACE TRIGGER log_change AFTER INSERT OR UPDATE OR DELETE ON industry
FOR EACH ROW EXECUTE FUNCTION record_activity('Economy');
CREATE OR REPLACE TRIGGER log_change AFTER INSERT OR UPDATE OR DELETE ON commodity
FOR EACH ROW EXECUTE FUNCTION record_activity('Economy');
-- Ignore the quantity-only updates made by the worker and freight transfers.
CREATE OR REPLACE TRIGGER log_change AFTER INSERT OR UPDATE OF enabled,capacity,rate,threshold,target OR DELETE ON inventory
FOR EACH ROW EXECUTE FUNCTION record_activity('Economy');
CREATE OR REPLACE TRIGGER log_change AFTER INSERT OR UPDATE OR DELETE ON car_capacity
FOR EACH ROW EXECUTE FUNCTION record_activity('Freight');
CREATE OR REPLACE TRIGGER log_change AFTER INSERT OR UPDATE OR DELETE ON freight
FOR EACH ROW EXECUTE FUNCTION record_activity('Freight');
CREATE OR REPLACE TRIGGER log_change AFTER UPDATE OF auto_freight ON simulation
FOR EACH ROW EXECUTE FUNCTION record_activity('Freight');
