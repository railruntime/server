-- SPDX-License-Identifier: AGPL-3.0-only
-- Optional extension to the fresh Pine Ridge demo. Run scripts/railroad demo steel.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM railroad WHERE name='Pine Ridge & River' AND xmin=pg_current_xact_id()::xid) THEN
    RAISE EXCEPTION 'Load the base demo in the same transaction first';
  END IF;
END $$;

-- One batch with zero handling delays keeps each manufacturing step observable.
UPDATE industry SET name='River Steel' WHERE name='River Power';
INSERT INTO industry(location_id,name)
SELECT l.id,v.industry FROM location l JOIN (VALUES
  ('Pine Ridge','Ridge Quarry'), ('West Yard','Valley Works'),
  ('Pine Ridge','Summit Warehouse')
) v(place,industry) ON l.name=v.place;
INSERT INTO commodity(railroad_id,name,unit)
SELECT id,n,u FROM railroad CROSS JOIN (VALUES
  ('Ore','tons'), ('Steel','tons'), ('Parts','crates')
) v(n,u);

UPDATE inventory SET quantity60=CASE WHEN direction='produces' THEN 12*60 ELSE 0 END,
  linked=direction='consumes',rate=CASE WHEN direction='consumes' THEN 12 ELSE 0 END,
  capacity=12,threshold=0,target=12;
INSERT INTO industry_flow(industry_id,commodity_id,direction)
SELECT i.id,c.id,v.direction FROM (VALUES
  ('Ridge Quarry','Ore','produces'), ('River Steel','Ore','consumes'),
  ('River Steel','Steel','produces'), ('Valley Works','Steel','consumes'),
  ('Valley Works','Parts','produces'), ('Summit Warehouse','Parts','consumes')
) v(industry,commodity,direction)
JOIN industry i ON i.name=v.industry JOIN commodity c ON c.name=v.commodity;
INSERT INTO inventory(industry_id,commodity_id,direction,enabled,capacity,quantity60,rate,threshold,target,linked)
SELECT i.id,c.id,f.direction,true,v.qty,CASE WHEN i.name='Ridge Quarry' THEN v.qty*60 ELSE 0 END,
  CASE WHEN i.name IN ('River Steel','Valley Works') THEN v.qty ELSE 0 END,0,v.qty,
  i.name IN ('River Steel','Valley Works')
FROM industry_flow f JOIN industry i ON i.id=f.industry_id JOIN commodity c ON c.id=f.commodity_id
JOIN (VALUES ('Ore',18),('Steel',24),('Parts',12)) v(commodity,qty) ON c.name=v.commodity;

UPDATE car_capacity SET capacity=12,load_minutes=0,unload_minutes=0;
INSERT INTO equipment(railroad_id,kind,reporting_mark,road_number,location_id)
SELECT l.railroad_id,v.kind,'PRR',v.num,l.id FROM location l JOIN (VALUES
  ('River Bend','Gondola','401'), ('West Yard','Boxcar','501')
) v(place,kind,num) ON v.place=l.name;
INSERT INTO car_capacity(car_id,commodity_id,capacity,load_minutes,unload_minutes)
SELECT e.id,c.id,v.qty,0,0 FROM (VALUES
  ('401','Steel',24), ('501','Parts',12)
) v(num,commodity,qty) JOIN equipment e ON e.road_number=v.num JOIN commodity c ON c.name=v.commodity;
-- Keep hopper 302 for ore.
UPDATE car_capacity k SET commodity_id=c.id,capacity=18 FROM equipment e,commodity c
 WHERE k.car_id=e.id AND e.road_number='302' AND c.name='Ore';
UPDATE simulation SET auto_freight=true WHERE economy_id='main';
