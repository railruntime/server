ALTER TABLE simulation
    ADD COLUMN IF NOT EXISTS elapsed_minutes bigint NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS auto_freight boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS car_capacity (
    car_id uuid REFERENCES equipment(id) ON DELETE CASCADE,
    commodity_id uuid REFERENCES commodity(id),
    capacity numeric(15,3) NOT NULL CHECK(capacity>0),
    load_minutes int NOT NULL CHECK(load_minutes>=0),
    unload_minutes int NOT NULL CHECK(unload_minutes>=0),
    PRIMARY KEY(car_id,commodity_id)
);
CREATE TABLE IF NOT EXISTS freight (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    car_id uuid NOT NULL UNIQUE,
    commodity_id uuid NOT NULL,
    supplier uuid NOT NULL REFERENCES industry(id),
    customer uuid NOT NULL REFERENCES industry(id),
    amount numeric(15,3) NOT NULL CHECK(amount>0),
    stage text NOT NULL DEFAULT 'assigned' CHECK(stage IN ('assigned','loading','loaded','unloading')),
    ready_at bigint NOT NULL DEFAULT 0,
    FOREIGN KEY(car_id,commodity_id) REFERENCES car_capacity(car_id,commodity_id),
    CHECK(supplier<>customer)
);
CREATE TABLE IF NOT EXISTS freight_receipt (
    id bigint PRIMARY KEY,
    car text NOT NULL,
    cargo text NOT NULL,
    origin text NOT NULL,
    destination text NOT NULL,
    delivered_at timestamp NOT NULL
);

-- Individual and consist moves both update equipment. One check covers both.
CREATE OR REPLACE FUNCTION check_freight_move() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.location_id IS DISTINCT FROM OLD.location_id AND EXISTS (
        SELECT FROM freight WHERE car_id=OLD.id AND stage IN ('loading','unloading')
    ) THEN
        RAISE EXCEPTION 'Handling in progress' USING ERRCODE='P7001';
    END IF;
    RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER freight_move BEFORE UPDATE OF location_id ON equipment
FOR EACH ROW EXECUTE FUNCTION check_freight_move();
