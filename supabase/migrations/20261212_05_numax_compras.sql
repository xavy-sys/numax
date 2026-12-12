-- NUMAX · Números que la persona dice que compró de verdad, y tablero comparativo.
-- JVSys · 12-dic-2026
--
--   * numax.compras: una fila por combinación comprada y sorteo (fecha). Si coincide con una
--     sugerencia de NUMAX para ese sorteo, guarda el folio (sirve para analizar el algoritmo).
--   * numax_compras_guardar: la persona registra (o corrige) lo que compró para un sorteo.
--   * numax_tablero: por sorteo, ganadores + sugeridas + compradas, de lo más reciente a lo más antiguo.

create table if not exists numax.compras (
  id          bigint generated always as identity primary key,
  creado_en   timestamptz not null default now(),
  user_id     uuid not null references numax.perfiles(id) on delete cascade,
  sorteo_fecha date not null,
  combinacion smallint[] not null check (array_length(combinacion, 1) = 6),
  sorteos     text[] not null default '{melate}' check (
    sorteos <@ array['melate','revancha','revanchita'] and 'melate' = any(sorteos)
    and (not 'revanchita' = any(sorteos) or 'revancha' = any(sorteos))),
  folio       text references numax.pedidos(folio) on delete set null,  -- sugerencia NUMAX que compró (si aplica)
  unique (user_id, sorteo_fecha, combinacion)
);
create index if not exists compras_user_idx on numax.compras (user_id, sorteo_fecha desc);
create index if not exists compras_fecha_idx on numax.compras (sorteo_fecha);
alter table numax.compras enable row level security;
revoke all on numax.compras from public, anon, authenticated;

-- Registra lo que compró para un sorteo (reemplaza lo anterior de esa fecha). Vacío = "no compré".
create or replace function public.numax_compras_guardar(p_sorteo_fecha date, p_combinaciones jsonb, p_sorteos text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); combos jsonb; c jsonb; s text[]; hoy date := (now() at time zone 'America/Mexico_City')::date; n int := 0;
begin
  if uid is null or not exists (select 1 from numax.perfiles where id = uid) then return numax.fallo('Tu sesión terminó. Vuelve a entrar.', 'session'); end if;
  if p_sorteo_fecha is null or extract(dow from p_sorteo_fecha) not in (0, 3, 5)
     or p_sorteo_fecha < hoy - 60 or p_sorteo_fecha > numax.sorteo_objetivo(now()) then
    return numax.fallo('Elige la fecha de un sorteo (miércoles, viernes o domingo) de los últimos 2 meses o el próximo.');
  end if;
  combos := numax.validar_combos(coalesce(p_combinaciones, '[]'::jsonb), 0, 20);
  s := array['melate']
       || case when 'revancha' = any(coalesce(p_sorteos, '{}')) then array['revancha'] else '{}'::text[] end
       || case when 'revancha' = any(coalesce(p_sorteos, '{}')) and 'revanchita' = any(coalesce(p_sorteos, '{}')) then array['revanchita'] else '{}'::text[] end;
  delete from numax.compras where user_id = uid and sorteo_fecha = p_sorteo_fecha;
  for c in select distinct x from jsonb_array_elements(combos) x loop
    insert into numax.compras (user_id, sorteo_fecha, combinacion, sorteos, folio)
    values (uid, p_sorteo_fecha, (select array_agg(v::smallint order by v::int) from jsonb_array_elements_text(c) v), s,
            (select p.folio from numax.pedidos p where p.user_id = uid and p.estado in ('pagado','entregado')
               and numax.sorteo_objetivo(p.creado_en) = p_sorteo_fecha and p.combinaciones @> jsonb_build_array(c)
             order by p.creado_en desc limit 1));
    n := n + 1;
  end loop;
  perform numax.log(uid, 'compra_registrada', to_char(p_sorteo_fecha, 'YYYY-MM-DD') || ' · ' || n || ' combinaciones');
  return jsonb_build_object('ok', true, 'fecha', to_char(p_sorteo_fecha, 'DD/MM/YYYY'), 'n', n);
exception when sqlstate 'NX001' then return numax.fallo(sqlerrm);
end $$;

-- Tablero: por sorteo (fecha), resultados oficiales, sugeridas por NUMAX y compradas.
create or replace function public.numax_tablero() returns jsonb
language plpgsql security definer stable set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from numax.perfiles where id = uid) then return numax.fallo('Tu sesión terminó. Vuelve a entrar.', 'session'); end if;
  return jsonb_build_object('ok', true, 'proximo', to_char(numax.sorteo_objetivo(now()), 'DD/MM/YYYY'), 'sorteos', coalesce((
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

revoke all on function public.numax_compras_guardar(date, jsonb, text[]), public.numax_tablero() from public, anon, authenticated;
grant execute on function public.numax_compras_guardar(date, jsonb, text[]), public.numax_tablero() to authenticated;
