-- Enrich 17 OPERATIONAL PRINCIPLE figures that had empty keywords.
begin;

update public.manual_figures set keywords = array['engine control', 'layout komponen', 'ec motor', 'ecf', 'sensor tekanan', 'pressure sensor']
where title = 'Engine Control System Layout';

update public.manual_figures set keywords = array['eco mode', 'eco control', 'mode hemat', 'engine speed', 'dial gas']
where title like 'ECO %Control (Control System)%';

update public.manual_figures set keywords = array['power mode', 'pwr mode', 'mode tenaga', 'engine speed', 'dial gas']
where title = 'Power Mode Control (Control System)';

update public.manual_figures set keywords = array['idle speed up', 'auto idle', 'idle engine', 'rpm idle']
where title like 'Idle Speed-Up Control%' or title = 'Engine Starting Idle Speed-Up Control (Control System)';

update public.manual_figures set keywords = array['attachment', 'breaker', 'speed limit', 'pembatas kecepatan attachment']
where title like 'Attachment Operation Speed Limit Control%';

update public.manual_figures set keywords = array['valve control', 'layout komponen', 'control valve', 'pressure sensor', 'sensor tekanan']
where title = 'Valve Control System Layout';

update public.manual_figures set keywords = array['breaker', 'attachment', 'kontrol breaker', 'solenoid breaker', 'selector valve']
where title in ('Breaker 1 Control (Optional) (Control System)', 'Breaker 2 Control (Optional) (Control System)');

update public.manual_figures set keywords = array['accessory circuit', 'aksesoris', 'cigar lighter', 'pemantik', 'terminal acc', 'sekring']
where title = 'Accessory Circuit (Electrical System)';

update public.manual_figures set keywords = array['surge voltage', 'load dump relay', 'alternator', 'proteksi tegangan']
where title = 'Surge Voltage Prevention Circuit (Electrical System)';

update public.manual_figures set keywords = array['air conditioner', 'AC', 'pendingin kabin', 'blower', 'kompresor AC', 'rangkaian AC']
where title = 'Air Conditioner Circuit (Electrical System)';

update public.manual_figures set keywords = array['cab light', 'lampu kabin', 'room lamp', 'door switch', 'lampu interior']
where title = 'Cab Light Switch (7): ON Position (Electrical System)';

commit;
