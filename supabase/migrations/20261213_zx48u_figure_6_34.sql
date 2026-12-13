begin;

update public.manual_figures
set title = 'Mesin 4TNV88 (Yanmar TNV DI): Reassembly of Cylinder Head › Reassembly of cylinder head (kepala silinder) — Figure 6-34: cylinder head bolt tightening sequence (fan end, camshaft side)',
    keywords = array['4tnv88','yanmar','mesin','engine','mesin yanmar','tnv','figure 6-34','kepala silinder','cylinder head','head mesin','baut cylinder head','baut head','cylinder head bolt','urutan kencang baut cylinder head','urutan pengencangan','tightening sequence','torsi baut cylinder head','pasang','perakitan','pemasangan'],
    updated_at = now()
where id = 'a29b9a80-da3a-44e3-b682-c34963e4ffb6'
  and title like '%Figure 6-34: Fan end, Camshaft side';

commit;
