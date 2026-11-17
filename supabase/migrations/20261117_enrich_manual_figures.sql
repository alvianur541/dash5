-- Enrich sparse keywords on ZX200-5G manual_figures rows; trigger updates fts & search_text.
begin;

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['ground', 'massa', 'earth', 'ground line', 'jalur ground']))
where title = 'GND LINE DETAIL1';

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['open air sensor', 'sensor udara luar', 'suhu udara luar', 'ambient temperature sensor', 'air temp']))
where title in ('OPEN AIR S', 'Konektor OPEN AIR S');

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['wiper motor']))
where title = 'WIPER MOTER';

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['pump delivery', 'pump pressure sensor', 'sensor tekanan pompa']))
where title = 'HIGH PRESS S (+ LOW PRESS S)';

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['can bus', 'j1939', 'komunikasi can']))
where title = 'Konektor CAN';

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['attachment', 'breaker', 'auxiliary']))
where title = 'Konektor ATT';

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['ec motor', 'stepping motor', 'engine control', 'governor', 'ec angle sensor']))
where title = 'Konektor EC.ANG';

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['ec motor', 'stepping motor', 'engine control', 'governor']))
where title in ('Konektor EC1', 'Konektor EC2', 'Konektor EM EC1', 'Konektor EM EC2', 'Konektor ST EC1', 'Konektor ST EC2');

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['engine oil level switch', 'level oli engine']))
where title = 'Konektor ENG L SW';

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['quick on start', 'preheat', 'pemanas awal', 'glow plug']))
where title = 'Konektor QOS';

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['lampu kabin', 'room lamp', 'interior light']))
where title = 'Konektor ROOM LAMP';

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['main harness', 'harness utama', 'pump harness']))
where title = 'Konektor MAIN P/H';

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['solenoid valve unit', 'proportional solenoid', 'solenoid hidrolik']))
where title = 'Konektor SB,SF,SG,SC,ST';

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['joint connector', 'sambungan kabel', 'junction']))
where title in ('Konektor JOINT1', 'Konektor JOINT3');

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['smc', 'controller']))
where title like 'Konektor SMC %';

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['security', 'immobilizer']))
where title in ('Konektor SEC D', 'Konektor SEC H');

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['option', 'opsi', 'aksesoris']))
where title in ('Konektor OPT FUSE', 'Konektor OPT SW', 'Konektor OPTION', 'Konektor OPTION2');

update public.manual_figures
set keywords = array(select distinct unnest(keywords || array['anti drift', 'anti-drift valve', 'holding valve', 'arm holding', 'boom holding']))
where title like 'Control Valve — Spool Boom%';

commit;
