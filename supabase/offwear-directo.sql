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
