-- NUMAX · 15-dic (decisión de Xavier): el paquete de $30 sirve para los 3 sorteos.
-- Cada paquete pagado se registra con Melate + Revancha + Revanchita, así Mi cuenta
-- revisa los aciertos en los 3. La persona aún puede ajustar en el Paso 2 lo que jugó.
create or replace function public.numax_pedido(p_combinaciones jsonb, p_metodo text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p numax.perfiles; a numax.ajustes; combos jsonb; f text; gasto numeric;
begin
  select * into p from numax.perfiles where id = uid for update;
  if not found then return numax.fallo('Tu sesión terminó. Vuelve a entrar.', 'session'); end if;
  select * into a from numax.ajustes;
  combos := numax.validar_combos(p_combinaciones, a.paquete, a.paquete);
  gasto := numax.gasto_mes(uid);
  if p.limite_mensual > 0 and gasto + a.precio_paquete > p.limite_mensual then
    return numax.fallo('Este pedido pasa tu límite mensual de $' || p.limite_mensual || '. Llevas $' || trim(to_char(gasto, 'FM999999990.##')) || '.', 'limit');
  end if;
  f := numax.folio('NMX');
  insert into numax.pedidos (folio, user_id, producto, metodo, combinaciones, num_combinaciones, total_mxn, estado, metodo_pago, sorteos)
  values (f, uid, 'Paquete de ' || a.paquete || ' (Melate, Revancha y Revanchita)', left(coalesce(p_metodo, ''), 20), combos, a.paquete, a.precio_paquete,
          'pendiente de pago', '', array['melate','revancha','revanchita']);
  perform numax.log(uid, 'pedido', f);
  return jsonb_build_object('ok', true, 'folio', f, 'total', a.precio_paquete, 'estado', 'pendiente de pago');
exception when sqlstate 'NX001' then return numax.fallo(sqlerrm);
end $$;
