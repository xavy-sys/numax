-- NUMAX · Jugadas: en qué sorteos juega cada pedido, revisión de aciertos y carga de resultados.
-- JVSys · 11-dic-2026
--
--   * pedidos.sorteos: Melate siempre; Revancha y Revanchita si la persona las marca en el Paso 2.
--   * numax_jugada_sorteos: guarda esa elección (solo el dueño y solo antes del sorteo).
--   * numax_mis_jugadas: Mi cuenta, de la más reciente a la más antigua, con los aciertos de cada
--     combinación en cada sorteo elegido (se calculan al momento contra los resultados oficiales).
--   * numax_cargar_sorteo: un administrador captura un resultado oficial desde la app
--     (Melate, Revancha o Revanchita), porque la nube no puede bajarlos de loterianacional.gob.mx.

alter table numax.pedidos add column if not exists sorteos text[] not null default '{melate}';
alter table numax.pedidos drop constraint if exists pedidos_sorteos_validos;
alter table numax.pedidos add constraint pedidos_sorteos_validos check (
  sorteos <@ array['melate','revancha','revanchita'] and 'melate' = any(sorteos)
  and (not 'revanchita' = any(sorteos) or 'revancha' = any(sorteos)));

-- Fecha del sorteo en el que participa algo creado en el instante t
-- (Melate, Revancha y Revanchita: miércoles, viernes y domingo a las 21:00, hora del centro de México).
create or replace function numax.sorteo_objetivo(t timestamptz) returns date
language sql stable set search_path = '' as $$
  select d::date from generate_series((t at time zone 'America/Mexico_City')::date, (t at time zone 'America/Mexico_City')::date + 7, interval '1 day') d
  where extract(dow from d) in (0, 3, 5) and (d::date + time '21:00') at time zone 'America/Mexico_City' > t
  order by d limit 1 $$;

-- Detalle de una jugada para su dueño (lo usan Mi cuenta y el correo).
create or replace function numax.jugada_json(p numax.pedidos) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'folio', p.folio, 'fecha', p.creado_en, 'producto', p.producto, 'total', p.total_mxn, 'estado', p.estado,
    'sorteos', to_jsonb(p.sorteos),
    'sorteo_fecha', to_char(numax.sorteo_objetivo(p.creado_en), 'DD/MM/YYYY'),
    'puede_cambiar', now() < (numax.sorteo_objetivo(p.creado_en) + time '21:00') at time zone 'America/Mexico_City',
    'combinaciones', case when p.estado in ('pagado', 'entregado') then p.combinaciones else '[]'::jsonb end,
    'resultados', case when p.estado in ('pagado', 'entregado') then coalesce((
      select jsonb_agg(jsonb_build_object(
               'juego', j, 'concurso', d.concurso, 'fecha', to_char(d.fecha, 'DD/MM/YYYY'),
               'n', case when d.concurso is null then null else jsonb_build_array(d.n1, d.n2, d.n3, d.n4, d.n5, d.n6) end,
               'a', d.adicional,
               'aciertos', case when d.concurso is null then null else (
                  select jsonb_agg((select count(*) from jsonb_array_elements_text(c) x
                                    where x::int in (d.n1, d.n2, d.n3, d.n4, d.n5, d.n6)) order by o)
                  from jsonb_array_elements(p.combinaciones) with ordinality t(c, o)) end,
               'adicional', case when d.adicional is null then null else (
                  select jsonb_agg(c @> to_jsonb(d.adicional) order by o)
                  from jsonb_array_elements(p.combinaciones) with ordinality t(c, o)) end)
             order by array_position(array['melate','revancha','revanchita'], j))
      from unnest(p.sorteos) j
      left join lateral (
        select s.* from numax.sorteos s
        where s.juego = j and s.fecha = numax.sorteo_objetivo(p.creado_en)
        order by s.concurso limit 1) d on true), '[]'::jsonb) else '[]'::jsonb end) $$;

-- Mis jugadas: de la más reciente a la más antigua (o una sola, con p_folio).
create or replace function public.numax_mis_jugadas(p_folio text default null) returns jsonb
language plpgsql security definer stable set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from numax.perfiles where id = uid) then return numax.fallo('Tu sesión terminó. Vuelve a entrar.', 'session'); end if;
  return jsonb_build_object('ok', true, 'user', numax.usuario_publico(uid), 'jugadas', coalesce((
    select jsonb_agg(numax.jugada_json(x) order by x.creado_en desc)
    from (select * from numax.pedidos where user_id = uid and (p_folio is null or folio = p_folio)
          order by creado_en desc limit 100) x), '[]'::jsonb));
end $$;

-- Guarda en qué sorteos juega la persona (Paso 2). Solo antes de que se cierre el sorteo.
create or replace function public.numax_jugada_sorteos(p_folio text, p_sorteos text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p numax.pedidos; s text[];
begin
  select * into p from numax.pedidos where folio = p_folio and user_id = uid for update;
  if not found then return numax.fallo('No encontré esa jugada en tu cuenta.'); end if;
  if now() >= (numax.sorteo_objetivo(p.creado_en) + time '21:00') at time zone 'America/Mexico_City' then
    return numax.fallo('Ese sorteo ya cerró; ya no se puede cambiar.');
  end if;
  s := array['melate']
       || case when 'revancha' = any(coalesce(p_sorteos, '{}')) then array['revancha'] else '{}'::text[] end
       || case when 'revancha' = any(coalesce(p_sorteos, '{}')) and 'revanchita' = any(coalesce(p_sorteos, '{}')) then array['revanchita'] else '{}'::text[] end;
  update numax.pedidos set sorteos = s where folio = p.folio;
  return jsonb_build_object('ok', true, 'folio', p.folio, 'sorteos', to_jsonb(s));
end $$;

-- Un administrador captura un resultado oficial (Melate con adicional; Revancha y Revanchita sin él).
create or replace function public.numax_cargar_sorteo(p_juego text, p_concurso int, p_fecha date, p_numeros int[], p_adicional int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); n int[]; j text := lower(coalesce(p_juego, ''));
begin
  if uid is null or not exists (select 1 from numax.perfiles where id = uid and es_admin) then return numax.fallo('Solo un administrador puede cargar resultados.'); end if;
  if j not in ('melate','revancha','revanchita') then return numax.fallo('Sorteo no válido.'); end if;
  if p_concurso is null or p_concurso < 1 or p_fecha is null or p_fecha > (now() at time zone 'America/Mexico_City')::date then return numax.fallo('Revisa el número de concurso y la fecha.'); end if;
  select array_agg(v order by v) into n from unnest(p_numeros) v;
  if coalesce(array_length(n, 1), 0) <> 6 or (select count(distinct v) from unnest(n) v) <> 6 or n[1] < 1 or n[6] > 56 then
    return numax.fallo('Escribe 6 números distintos del 1 al 56.');
  end if;
  if j <> 'melate' then p_adicional := null; end if;
  if p_adicional is not null and (p_adicional < 1 or p_adicional > 56 or p_adicional = any(n)) then return numax.fallo('El adicional debe ser del 1 al 56 y distinto de los 6.'); end if;
  insert into numax.sorteos (juego, concurso, fecha, n1, n2, n3, n4, n5, n6, adicional)
  values (j, p_concurso, p_fecha, n[1], n[2], n[3], n[4], n[5], n[6], p_adicional)
  on conflict (juego, concurso) do update set fecha = excluded.fecha, n1 = excluded.n1, n2 = excluded.n2, n3 = excluded.n3,
    n4 = excluded.n4, n5 = excluded.n5, n6 = excluded.n6, adicional = excluded.adicional;
  perform numax.log(uid, 'sorteo_cargado', j || ' ' || p_concurso);
  if j = 'melate' then perform numax.revisar_ganadores(); end if;
  return jsonb_build_object('ok', true, 'juego', j, 'concurso', p_concurso);
end $$;

revoke all on function numax.sorteo_objetivo(timestamptz), numax.jugada_json(numax.pedidos) from public, anon, authenticated;
revoke all on function public.numax_mis_jugadas(text), public.numax_jugada_sorteos(text, text[]),
  public.numax_cargar_sorteo(text, int, date, int[], int) from public, anon, authenticated;
grant execute on function public.numax_mis_jugadas(text), public.numax_jugada_sorteos(text, text[]),
  public.numax_cargar_sorteo(text, int, date, int[], int) to authenticated;
