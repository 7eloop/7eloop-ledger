-- Guarda en cuánto se vendió cada prenda, para mostrarlo en la tienda.
alter table public.productos add column if not exists precio_vendido integer check (precio_vendido >= 0);
notify pgrst, 'reload schema';
