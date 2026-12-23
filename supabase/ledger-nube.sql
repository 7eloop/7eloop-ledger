-- Tu ledger en tu cuenta: igual en la tablet y el celular. Solo la ve el administrador.
create table if not exists public.ledger_datos (
  dueno uuid not null default auth.uid() references public.perfiles(id) on delete cascade,
  k text not null check (k in ('movs','prods','clis','cfg')),
  id text not null,
  v jsonb,
  borrado boolean not null default false,
  act timestamptz not null default now(),
  primary key (dueno, k, id)
);
alter table public.ledger_datos enable row level security;
revoke all on public.ledger_datos from anon;
grant select, insert, update on public.ledger_datos to authenticated;
drop policy if exists ledger_solo_admin on public.ledger_datos;
create policy ledger_solo_admin on public.ledger_datos for all to authenticated
  using (dueno = auth.uid() and es_admin()) with check (dueno = auth.uid() and es_admin());
create or replace function public.ledger_hora() returns trigger
language plpgsql set search_path = public as $$
begin new.act := clock_timestamp(); return new; end $$;
drop trigger if exists ledger_hora on public.ledger_datos;
create trigger ledger_hora before insert or update on public.ledger_datos
  for each row execute function public.ledger_hora();
notify pgrst, 'reload schema';
