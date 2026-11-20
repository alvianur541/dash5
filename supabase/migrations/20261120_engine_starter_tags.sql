update public.manual_figures
set keywords = array(select k from unnest(keywords) k where k not in ('motor starter', 'starter', 'dinamo starter'))
where id in (
  'ded3fc64-a4b9-42f9-a142-4cb7cc331689',
  'b3984bd3-1df7-4280-a487-e7e62d363fe3',
  '8ebd486a-46c2-4b39-9745-b7948b97db76'
)
  and keywords && array['motor starter', 'starter', 'dinamo starter'];
