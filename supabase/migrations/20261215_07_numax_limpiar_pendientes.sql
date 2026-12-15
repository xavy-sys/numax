-- NUMAX · Limpieza diaria de pedidos sin pagar (15-dic-2026, pedido por Xavier)
--   Borra pedidos 'pendiente de pago' cuyo sorteo ya pasó Y cuyo plazo de pago (pago_vence) ya venció,
--   para no borrar uno que NexoPay todavía pudiera confirmar (p. ej. pago en efectivo).
--   Nunca toca pedidos pagados o entregados (alimentan Mis jugadas, el tablero y los premios).

create or replace function numax.limpiar_pendientes() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from numax.pedidos
   where estado = 'pendiente de pago'
     and numax.sorteo_objetivo(creado_en) < (now() at time zone 'America/Mexico_City')::date
     and (pago_vence is null or pago_vence < now());
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function numax.limpiar_pendientes() from public, anon, authenticated;

select cron.unschedule('numax-limpiar-pendientes') where exists (select 1 from cron.job where jobname = 'numax-limpiar-pendientes');
select cron.schedule('numax-limpiar-pendientes', '10 5 * * *', 'select numax.limpiar_pendientes()');

select numax.limpiar_pendientes();
