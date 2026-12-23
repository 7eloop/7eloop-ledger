-- 7eloop · base de datos de la tienda (beta)
-- Se puede volver a correr sin borrar datos.

create extension if not exists pgcrypto;

-- ───────── Perfiles ─────────
create table if not exists public.perfiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nombre text not null default '',
  rol text not null default 'vendedor' check (rol in ('admin','vendedor')),
  whatsapp text,
  activo boolean not null default true,
  creado timestamptz not null default now()
);

create table if not exists public.invitaciones (
  codigo text primary key,
  nota text,
  usada_por uuid references auth.users(id) on delete set null,
  usada_en timestamptz,
  creado timestamptz not null default now()
);

create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from perfiles where id = auth.uid() and rol = 'admin' and activo);
$$;

create or replace function public.puede_vender() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from perfiles where id = auth.uid() and activo);
$$;

-- Registro: el primer usuario es el admin; los demás necesitan una invitación.
create or replace function public.nuevo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cod text := upper(trim(coalesce(new.raw_user_meta_data->>'invitacion', '')));
  nom text := trim(coalesce(new.raw_user_meta_data->>'nombre', ''));
begin
  if not exists (select 1 from perfiles) then
    insert into perfiles(id, nombre, rol) values (new.id, nom, 'admin');
    return new;
  end if;
  update invitaciones set usada_por = new.id, usada_en = now()
    where codigo = cod and usada_por is null;
  if not found then
    raise exception 'Código de invitación inválido o ya usado';
  end if;
  insert into perfiles(id, nombre, rol) values (new.id, nom, 'vendedor');
  return new;
end $$;

drop trigger if exists al_registrarse on auth.users;
create trigger al_registrarse after insert on auth.users
  for each row execute function public.nuevo_usuario();

-- Un vendedor no puede cambiarse el rol ni reactivarse.
create or replace function public.proteger_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then
    new.rol := old.rol;
    new.activo := old.activo;
  end if;
  new.id := old.id;
  return new;
end $$;
drop trigger if exists perfil_protegido on public.perfiles;
create trigger perfil_protegido before update on public.perfiles
  for each row execute function public.proteger_perfil();

-- Nombre público de cada vendedor ("Vendido por …"), sin datos privados.
create or replace view public.vendedores_publico as
  select id, nombre from public.perfiles where activo;

-- ───────── Productos (lo que se ve en la tienda) ─────────
create table if not exists public.productos (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null default auth.uid() references public.perfiles(id) on delete cascade,
  nombre text not null,
  marca text not null default '',
  categoria text not null default 'otros'
    check (categoria in ('chaquetas','buzos','camisas','camisetas','pantalones','accesorios','otros')),
  talla text not null default '',
  genero text not null default 'unisex' check (genero in ('hombre','mujer','unisex')),
  estado text not null default 'Buen estado',
  medidas text,
  precio integer not null check (precio >= 0),
  negociable boolean not null default false,
  envio_incluido boolean not null default false,
  fotos text[] not null default '{}',
  publicacion text not null default 'pendiente'
    check (publicacion in ('pendiente','disponible','apartada','vendida','rechazada')),
  creado timestamptz not null default now(),
  publicado_en timestamptz,
  vendido_en timestamptz,
  precio_vendido integer check (precio_vendido >= 0)
);

-- Reglas: solo el admin aprueba; el vendedor no puede cambiar el dueño.
create or replace function public.proteger_producto() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not es_admin() then
      new.vendedor_id := auth.uid();
      new.publicacion := 'pendiente';
    end if;
  else
    if not es_admin() then
      new.vendedor_id := old.vendedor_id;
      if new.publicacion <> old.publicacion and
         (old.publicacion in ('pendiente','rechazada')
          or new.publicacion not in ('disponible','apartada','vendida')) then
        new.publicacion := old.publicacion;
      end if;
    end if;
  end if;
  if new.publicacion = 'disponible' and new.publicado_en is null then
    new.publicado_en := now();
  end if;
  if new.publicacion = 'vendida' then
    if tg_op = 'INSERT' or old.publicacion <> 'vendida' then new.vendido_en := now(); end if;
  else
    new.vendido_en := null;
  end if;
  return new;
end $$;
drop trigger if exists producto_protegido on public.productos;
create trigger producto_protegido before insert or update on public.productos
  for each row execute function public.proteger_producto();

-- ───────── Datos privados de cada vendedor ─────────
create table if not exists public.costos (
  producto_id uuid primary key references public.productos(id) on delete cascade,
  vendedor_id uuid not null default auth.uid() references public.perfiles(id) on delete cascade,
  costo integer not null default 0 check (costo >= 0),
  notas text
);

create table if not exists public.ventas (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null default auth.uid() references public.perfiles(id) on delete cascade,
  producto_id uuid references public.productos(id) on delete set null,
  descripcion text not null default '',
  precio_venta integer not null check (precio_venta >= 0),
  costo integer not null default 0,
  envio integer not null default 0,
  otros_gastos integer not null default 0,
  cliente_nombre text,
  cliente_tel text,
  fecha timestamptz not null default now()
);

create table if not exists public.gastos (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null default auth.uid() references public.perfiles(id) on delete cascade,
  concepto text not null,
  valor integer not null check (valor >= 0),
  fecha timestamptz not null default now()
);

-- El vendedor siempre queda como dueño de sus propios registros.
create or replace function public.forzar_dueno() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then
    new.vendedor_id := case when tg_op = 'INSERT' then auth.uid() else old.vendedor_id end;
  end if;
  return new;
end $$;
drop trigger if exists dueno_costos on public.costos;
create trigger dueno_costos before insert or update on public.costos for each row execute function public.forzar_dueno();
drop trigger if exists dueno_ventas on public.ventas;
create trigger dueno_ventas before insert or update on public.ventas for each row execute function public.forzar_dueno();
drop trigger if exists dueno_gastos on public.gastos;
create trigger dueno_gastos before insert or update on public.gastos for each row execute function public.forzar_dueno();

-- ───────── Seguridad (RLS) ─────────
alter table public.perfiles enable row level security;
alter table public.invitaciones enable row level security;
alter table public.productos enable row level security;
alter table public.costos enable row level security;
alter table public.ventas enable row level security;
alter table public.gastos enable row level security;

drop policy if exists perfiles_ver on public.perfiles;
create policy perfiles_ver on public.perfiles for select to authenticated
  using (id = auth.uid() or es_admin());
drop policy if exists perfiles_editar on public.perfiles;
create policy perfiles_editar on public.perfiles for update to authenticated
  using (id = auth.uid() or es_admin()) with check (id = auth.uid() or es_admin());

drop policy if exists invitaciones_admin on public.invitaciones;
create policy invitaciones_admin on public.invitaciones for all to authenticated
  using (es_admin()) with check (es_admin());

drop policy if exists productos_ver on public.productos;
create policy productos_ver on public.productos for select
  using (publicacion in ('disponible','apartada','vendida') or vendedor_id = auth.uid() or es_admin());
drop policy if exists productos_crear on public.productos;
create policy productos_crear on public.productos for insert to authenticated
  with check (puede_vender() and (vendedor_id = auth.uid() or es_admin()));
drop policy if exists productos_editar on public.productos;
create policy productos_editar on public.productos for update to authenticated
  using ((vendedor_id = auth.uid() and puede_vender()) or es_admin())
  with check ((vendedor_id = auth.uid() and puede_vender()) or es_admin());
drop policy if exists productos_borrar on public.productos;
create policy productos_borrar on public.productos for delete to authenticated
  using ((vendedor_id = auth.uid() and puede_vender()) or es_admin());

drop policy if exists costos_propios on public.costos;
create policy costos_propios on public.costos for all to authenticated
  using (vendedor_id = auth.uid() or es_admin()) with check (vendedor_id = auth.uid() or es_admin());
drop policy if exists ventas_propias on public.ventas;
create policy ventas_propias on public.ventas for all to authenticated
  using (vendedor_id = auth.uid() or es_admin()) with check (vendedor_id = auth.uid() or es_admin());
drop policy if exists gastos_propios on public.gastos;
create policy gastos_propios on public.gastos for all to authenticated
  using (vendedor_id = auth.uid() or es_admin()) with check (vendedor_id = auth.uid() or es_admin());

-- Permisos: los visitantes solo pueden ver la tienda.
revoke all on public.perfiles, public.invitaciones, public.costos, public.ventas, public.gastos from anon;
revoke insert, update, delete on public.productos from anon;
grant select on public.productos, public.vendedores_publico to anon, authenticated;
grant select, insert, update, delete on public.productos, public.costos, public.ventas, public.gastos, public.invitaciones to authenticated;
grant select, update on public.perfiles to authenticated;

-- ───────── Fotos ─────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('fotos', 'fotos', true, 5242880, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do update set public = true, file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists fotos_subir on storage.objects;
create policy fotos_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text and public.puede_vender());
drop policy if exists fotos_borrar on storage.objects;
create policy fotos_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and ((storage.foldername(name))[1] = auth.uid()::text or public.es_admin()));

alter table public.productos add column if not exists precio_vendido integer check (precio_vendido >= 0);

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

-- Las prendas de offwear salen de una en la tienda. Los demás vendedores siguen pasando por revisión.
create or replace function public.proteger_producto() returns trigger
language plpgsql security definer set search_path = public as $$
declare directo boolean := auth.uid() = '1a400b71-f8da-4025-b2ba-1cb001c5a491';
begin
  if auth.uid() is null or es_admin() then
    null;  -- el administrador puede todo
  elsif tg_op = 'INSERT' then
    new.vendedor_id := auth.uid();
    new.publicacion := case when directo then 'disponible' else 'pendiente' end;
  else
    new.vendedor_id := old.vendedor_id;
    if new.publicacion <> old.publicacion and
       (old.publicacion in ('pendiente','rechazada')
        or new.publicacion not in ('disponible','apartada','vendida')) then
      new.publicacion := old.publicacion;
    end if;
  end if;
  if new.publicacion = 'disponible' and new.publicado_en is null then
    new.publicado_en := now();
  end if;
  if new.publicacion = 'vendida' then
    if tg_op = 'INSERT' or old.publicacion <> 'vendida' then new.vendido_en := now(); end if;
  else
    new.vendido_en := null;
  end if;
  return new;
end $$;
-- Lo que él ya había subido y estaba esperando, sale ahora.
update public.productos set publicacion = 'disponible'
  where publicacion = 'pendiente' and precio > 0 and vendedor_id = '1a400b71-f8da-4025-b2ba-1cb001c5a491';
