-- NUMAX · "Mi tablero" de 6 partes (14-dic-2026)
--   numax_tablero ahora también devuelve 'ultimos': el sorteo más reciente cargado de
--   Melate, Revancha y Revanchita, para mostrar los números ganadores hasta arriba
--   aunque la persona todavía no haya registrado jugadas.

create or replace function public.numax_tablero() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from numax.perfiles where id = uid) then return numax.fallo('Tu sesión terminó. Vuelve a entrar.', 'session'); end if;
  return jsonb_build_object('ok', true, 'proximo', to_char(numax.sorteo_objetivo(now()), 'DD/MM/YYYY'),
    'ultimos', coalesce((select jsonb_object_agg(u.juego, jsonb_build_object('c', u.concurso, 'f', to_char(u.fecha, 'DD/MM/YYYY'),
                    'n', jsonb_build_array(u.n1, u.n2, u.n3, u.n4, u.n5, u.n6), 'a', u.adicional))
                 from (select distinct on (juego) * from numax.sorteos order by juego, fecha desc, concurso desc) u), '{}'::jsonb),
    'sorteos', coalesce((
    select jsonb_agg(jsonb_build_object(
      'fecha', to_char(f, 'DD/MM/YYYY'), 'iso', to_char(f, 'YYYY-MM-DD'),
      'resultados', coalesce((select jsonb_object_agg(s.juego, jsonb_build_object('c', s.concurso,
                      'n', jsonb_build_array(s.n1, s.n2, s.n3, s.n4, s.n5, s.n6), 'a', s.adicional))
                    from numax.sorteos s where s.fecha = f), '{}'::jsonb),
      'sugeridas', coalesce((select jsonb_agg(jsonb_build_object('folio', p.folio, 'n', c.combo) order by p.creado_en, c.o)
                    from numax.pedidos p cross join lateral jsonb_array_elements(p.combinaciones) with ordinality c(combo, o)
                    where p.user_id = uid and p.estado in ('pagado','entregado') and numax.sorteo_objetivo(p.creado_en) = f), '[]'::jsonb),
      'registrado', exists (select 1 from numax.eventos e where e.user_id = uid and e.tipo = 'compra_registrada' and e.detalle like to_char(f, 'YYYY-MM-DD') || '%'),
      'compradas', coalesce((select jsonb_agg(jsonb_build_object('n', to_jsonb(k.combinacion), 'sorteos', to_jsonb(k.sorteos), 'numax', k.folio is not null) order by k.id)
                    from numax.compras k where k.user_id = uid and k.sorteo_fecha = f), '[]'::jsonb))
      order by f desc)
    from (select distinct f from (
            select numax.sorteo_objetivo(creado_en) f from numax.pedidos where user_id = uid and estado in ('pagado','entregado')
            union select sorteo_fecha from numax.compras where user_id = uid) u
          order by f desc limit 30) d), '[]'::jsonb));
end $$;
grant execute on function public.numax_tablero() to authenticated;
