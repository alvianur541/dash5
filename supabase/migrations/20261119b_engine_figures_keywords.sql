update public.manual_figures f
set keywords = array(
  select distinct k from unnest(
    array(select k from unnest(f.keywords) k where k not in ('main pump', 'pompa utama', 'pompa hidrolik', 'pompa pilot', 'jok', 'kursi'))
    || case when f.title ~* 'injection pump|injection timing' then array['injection pump', 'pompa injeksi'] else '{}'::text[] end
    || case when f.title ~* 'oil pump' then array['oil pump', 'pompa oli'] else '{}'::text[] end
    || case when f.title ~* 'water pump' then array['water pump', 'pompa air'] else '{}'::text[] end
    || case when f.title ~* 'valve seat|seat insert|valve guide|valve spring' then array['valve seat', 'dudukan klep'] else '{}'::text[] end
  ) k
)
where f.kategori = 'ENGINE MANUAL'
  and f.keywords && array['main pump', 'pompa utama', 'pompa hidrolik', 'pompa pilot', 'jok', 'kursi'];
