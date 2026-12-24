-- SPDX-License-Identifier: AGPL-3.0-only

-- Run through scripts/railroad demo in one transaction after initial startup.
DO $$
BEGIN
  IF EXISTS (SELECT FROM railroad) THEN
    RAISE EXCEPTION 'Demo requires an empty railroad database';
  END IF;
END $$;

INSERT INTO railroad(name) VALUES ('Pine Ridge & River');
UPDATE track_layout SET plan_revision=1,physical_plan=$plan$
{
  "width":144,"height":72,"grid":2,"opacity":50,"scale":100,"offset":{"x":0,"y":0},
  "segments":[
    {"kind":"arc","a":{"x":32,"y":62},"b":{"x":32,"y":10},"control":{"x":6,"y":36},"block":"North","section":"Curve"},
    {"kind":"straight","a":{"x":32,"y":10},"b":{"x":70,"y":10},"block":"North","section":"West"},
    {"kind":"straight","a":{"x":70,"y":10},"b":{"x":112,"y":10},"block":"North","section":"East"},
    {"kind":"arc","a":{"x":112,"y":10},"b":{"x":112,"y":62},"control":{"x":138,"y":36},"block":"South","section":"Curve"},
    {"kind":"straight","a":{"x":112,"y":62},"b":{"x":74,"y":62},"block":"South","section":"East"},
    {"kind":"straight","a":{"x":74,"y":62},"b":{"x":32,"y":62},"block":"South","section":"West"},
    {"kind":"flex","a":{"x":70,"y":10},"b":{"x":100,"y":27},"control":{"x":85,"y":10},"block":"Mine","section":"Lead"},
    {"kind":"flex","a":{"x":74,"y":62},"b":{"x":44,"y":45},"control":{"x":59,"y":62},"block":"Plant","section":"Lead"}
  ],
  "turnouts":[
    {"name":"Summit","common":3,"through":4,"branch":12,"position":"normal"},
    {"name":"Junction","common":9,"through":10,"branch":14,"position":"normal"}
  ],
  "routes":[
    {"name":"North main","entries":[0,2,4],"releaseMode":"overlap"},
    {"name":"South main","entries":[6,8,10],"releaseMode":"overlap"},
    {"name":"Mine spur","entries":[0,2,12],"releaseMode":"overlap"},
    {"name":"Plant spur","entries":[6,8,14],"releaseMode":"overlap"}
  ],
  "signals":[
    {"name":"North home","at":{"x":28,"y":58},"block":"North","next":"South","nextSignal":"South home","turnout":"Summit","position":"normal"},
    {"name":"South home","at":{"x":116,"y":14},"block":"South","next":"North","nextSignal":"North home","route":"South main","turnout":"Junction","position":"normal"}
  ],
  "pins":{
    "00000000-0000-4000-8000-000000000001":{"x":100,"y":27},
    "00000000-0000-4000-8000-000000000002":{"x":44,"y":45},
    "00000000-0000-4000-8000-000000000003":{"x":48,"y":10}
  }
}
$plan$ WHERE id='main';
INSERT INTO location(id,railroad_id,name,kind)
SELECT ('00000000-0000-4000-8000-00000000000'||n)::uuid,id,label,k
FROM railroad CROSS JOIN (VALUES (1,'Pine Ridge','Industry'),(2,'River Bend','Industry'),(3,'West Yard','Yard')) l(n,label,k);

INSERT INTO equipment(railroad_id,kind,reporting_mark,road_number,location_id,throttle_performance)
SELECT railroad_id,k,'PRR',num,id,CASE WHEN k='Locomotive' THEN
  '{"maximum":90,"acceleration":20,"braking":40,"momentum":false}'::jsonb END
FROM location JOIN (VALUES ('Locomotive','77','West Yard'),('Locomotive','81','West Yard'),
 ('Locomotive','82','West Yard'),('Hopper','301','Pine Ridge'),('Hopper','302','Pine Ridge'),
 ('Hopper','303','River Bend')) e(k,num,place) ON name=place;

INSERT INTO consist(railroad_id,name,drive)
SELECT railroad_id,'Twin Peaks',jsonb_object_agg(id::text,jsonb_build_object('trim',0,'reversed',road_number='82'))
FROM equipment WHERE road_number IN ('81','82') GROUP BY railroad_id;
INSERT INTO consist_member(consist_id,equipment_id,ordinal)
SELECT c.id,e.id,e.road_number::int-80 FROM consist c CROSS JOIN equipment e WHERE road_number IN ('81','82');

INSERT INTO commodity(railroad_id,name,unit) SELECT id,'Coal','tons' FROM railroad;
INSERT INTO industry(location_id,name)
SELECT id,CASE name WHEN 'Pine Ridge' THEN 'Summit Mine' ELSE 'River Power' END FROM location WHERE kind='Industry';
INSERT INTO industry_flow(industry_id,commodity_id,direction)
SELECT i.id,c.id,CASE WHEN i.name='Summit Mine' THEN 'produces' ELSE 'consumes' END FROM industry i CROSS JOIN commodity c;
INSERT INTO inventory(industry_id,commodity_id,direction,enabled,capacity,quantity60,rate,threshold,target)
SELECT industry_id,commodity_id,direction,true,300,
 CASE direction WHEN 'produces' THEN 180 ELSE 20 END * 60,12,50,160 FROM industry_flow;
INSERT INTO car_capacity(car_id,commodity_id,capacity,load_minutes,unload_minutes)
SELECT e.id,c.id,70,15,10 FROM equipment e CROSS JOIN commodity c WHERE kind='Hopper';
