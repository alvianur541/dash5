begin;

update public.manual_figures set keywords = array_remove(keywords, 'spool travel'), updated_at = now()
where 'spool travel' = any(keywords) and (title || ' ' || coalesce(legend, '') || ' ' || coalesce(caption, '')) !~* 'spool';

update public.manual_figures set keywords = array_remove(keywords, 'spool swing'), updated_at = now()
where 'spool swing' = any(keywords) and (title || ' ' || coalesce(legend, '') || ' ' || coalesce(caption, '')) !~* 'spool';

update public.manual_figures set keywords = array_remove(array_remove(keywords, 'pegas'), 'per'), updated_at = now()
where keywords && array['pegas','per'] and (title || ' ' || coalesce(legend, '')) ~* '\mspring' and (title || ' ' || coalesce(legend, '')) !~* '\msprings?\M(?!\s*pins?\M)';

update public.manual_figures set
  title = '3-Spool Solenoid Valve Unit (Component Layout) · TDCD-03-07-001',
  keywords = array['letak komponen','lokasi komponen','layout komponen','3-Spool Solenoid Valve Unit (SC)','3-Spool Solenoid Valve Unit (SF)','3-Spool Solenoid Valve Unit (SG)','solenoid valve unit','unit solenoid','solenoid valve','3-spool solenoid valve'],
  updated_at = now()
where id = 'a5a495a6-f471-46a8-ac8d-04c0dd8ae2c5';

update public.manual_figures set title = 'Machine Number Plate — Engine', keywords = array['nameplate','plat nomor','machine number','nomor seri','serial number','mesin','engine'], updated_at = now()
where id = 'b7edbf2e-ef61-4560-b965-f2b2f85a0ea8';

update public.manual_figures set title = 'Machine Number Plate — Hydraulic Pump', keywords = array['nameplate','plat nomor','machine number','nomor seri','serial number','pompa hidrolik','main pump'], updated_at = now()
where id = 'e182fb7e-df16-4bda-b082-fadf8e38ada2';

update public.manual_figures set title = 'Machine Number Plate — Travel Motor', keywords = array['nameplate','plat nomor','machine number','nomor seri','serial number','travel motor','motor travel'], updated_at = now()
where id = 'f27a16b9-4619-4442-9c04-946ae457e2dd';

update public.manual_figures set keywords = array['air conditioner','aircon','ac','auto air conditioner','ventilasi','vent','defroster','components name','nama komponen'], updated_at = now()
where id = '2bb15fbd-1518-4ce4-b626-2b82232b441d';

update public.manual_figures set title = 'Electric Grease Gun (A. GREASING)',
  keywords = array['electric grease gun','grease gun','pompa gemuk','gemuk','grease','greasing','pelumasan','cartridge grease','servis berkala','perawatan berkala','perawatan','maintenance'],
  updated_at = now()
where id = '5877e0f7-cb91-4ccd-89b0-2f08c4096feb';

commit;
