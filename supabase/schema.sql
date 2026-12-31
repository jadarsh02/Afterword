-- One collection. Browser clients have no direct table access.
create table if not exists public.afterword_library (
  id text primary key check (id = 'personal'),
  revision bigint not null default 0 check (revision >= 0),
  entries jsonb not null default '[]'::jsonb
    check (jsonb_typeof(entries) = 'array' and jsonb_array_length(entries) <= 1000)
);

alter table public.afterword_library enable row level security;
revoke all on public.afterword_library from anon, authenticated;
grant select, update on public.afterword_library to service_role;

insert into public.afterword_library (id) values ('personal')
on conflict (id) do nothing;
