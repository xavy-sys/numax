-- NUMAX · Funciones (la "API" de la app). Todas: security definer + search_path vacío.
-- Errores para la persona: código NX001 con mensaje en español. Cualquier otro error
-- se devuelve como mensaje genérico (no se filtran detalles internos).

-- ================= Internas (esquema numax, no se publican) =================

create or replace function numax.err(msg text) returns void
language plpgsql set search_path = '' as $$
begin raise exception using errcode = 'NX001', message = msg; end $$;

create or replace function numax.edad(nac date) returns int
language sql stable set search_path = '' as $$
  select extract(year from age((now() at time zone 'America/Mexico_City')::date, nac))::int $$;

create or replace function numax.folio(prefijo text) returns text
language sql volatile set search_path = '' as $$
  select prefijo || '-' || to_char(now() at time zone 'America/Mexico_City', 'YYMMDD') || '-'
         || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)) $$;

create or replace function numax.log(uid uuid, tipo text, detalle text default '') returns void
language sql set search_path = '' as $$
  insert into numax.eventos (user_id, tipo, detalle) values (uid, tipo, left(coalesce(detalle, ''), 300)) $$;

-- Valida y ordena combinaciones: [[n1..n6], ...], números distintos del 1 al 56.
create or replace function numax.validar_combos(p jsonb, minimo int, maximo int) returns jsonb
language plpgsql set search_path = '' as $$
declare c jsonb; r jsonb := '[]'::jsonb; nums int[]; n int;
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) < minimo or jsonb_array_length(p) > maximo then
    perform numax.err('El pedido debe tener ' || case when minimo = maximo then minimo::text else 'de ' || minimo || ' a ' || maximo end || ' combinaciones.');
  end if;
  for c in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(c) <> 'array' or jsonb_array_length(c) <> 6 then perform numax.err('Cada combinación debe tener 6 números.'); end if;
    nums := '{}';
    for n in select (case when jsonb_typeof(x) = 'number' and (x::text ~ '^\d{1,2}$') then x::text::int else -1 end) from jsonb_array_elements(c) x loop
      if n < 1 or n > 56 or n = any(nums) then perform numax.err('Los números deben ser distintos y del 1 al 56.'); end if;
      nums := nums || n;
    end loop;
    r := r || jsonb_build_array(to_jsonb((select array_agg(v order by v) from unnest(nums) v)));
  end loop;
  return r;
end $$;

-- "03-12-25-27-30-49 | ..." (mismo formato que usaba la hoja)
create or replace function numax.fmt_combos(p jsonb) returns text
language sql immutable set search_path = '' as $$
  select coalesce(string_agg((select string_agg(lpad(x, 2, '0'), '-' order by o2) from jsonb_array_elements_text(c) with ordinality t2(x, o2)), ' | ' order by o), '')
  from jsonb_array_elements(p) with ordinality t(c, o) $$;

create or replace function numax.bono(uid uuid) returns int
language sql stable set search_path = '' as $$
  select coalesce(sum(solicitudes_extra), 0)::int from numax.gratificaciones where user_id = uid and estado = 'otorgado' $$;

create or replace function numax.gratis_restantes(p numax.perfiles) returns int
language sql stable set search_path = '' as $$
  select case when p.ilimitado then a.paquete else greatest(0, a.gratis + numax.bono(p.id) - p.gratis_usadas) end
  from numax.ajustes a $$;

-- Gasto del mes (hora de México): lo pagado + pendientes de las últimas 2 horas.
create or replace function numax.gasto_mes(uid uuid) returns numeric
language sql stable set search_path = '' as $$
  select coalesce(sum(total_mxn), 0) from numax.pedidos
  where user_id = uid
    and date_trunc('month', creado_en at time zone 'America/Mexico_City') = date_trunc('month', now() at time zone 'America/Mexico_City')
    and (estado = 'pagado' or (estado = 'pendiente de pago' and creado_en > now() - interval '2 hours')) $$;

create or replace function numax.usuario_publico(uid uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'nombre', p.nombre, 'correo', p.correo, 'acepta_mensajes', p.acepta_mensajes, 'ilimitado', p.ilimitado,
    'fecha_nacimiento', to_char(p.fecha_nacimiento, 'YYYY-MM-DD'),
    'gratis_restantes', numax.gratis_restantes(p),
    'gratis_extra', case when p.ilimitado then 0 else numax.bono(p.id) end,
    'limite_mensual', p.limite_mensual, 'ingresos', p.ingresos, 'admin', p.es_admin)
  from numax.perfiles p where p.id = uid $$;

create or replace function numax.fallo(msg text, code text default '') returns jsonb
language sql immutable set search_path = '' as $$ select jsonb_build_object('ok', false, 'error', msg, 'code', code) $$;

-- ================= Alta de cuenta (trigger de Supabase Auth) =================
-- Se ejecuta al registrarse. Si no cumple 18+ o no aceptó el aviso, la cuenta NO se crea,
-- aunque alguien intente registrarse saltándose la página.
create or replace function numax.nuevo_usuario() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb); nac date; nom text;
begin
  nom := left(btrim(regexp_replace(coalesce(m->>'nombre', ''), '[[:cntrl:]]', '', 'g')), 80);
  if nom = '' then raise exception 'NUMAX: falta el nombre'; end if;
  if coalesce(m->>'fecha_nacimiento', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'NUMAX: falta la fecha de nacimiento'; end if;
  nac := (m->>'fecha_nacimiento')::date;
  if numax.edad(nac) < 18 then raise exception 'NUMAX: solo mayores de 18 años'; end if;
  if coalesce(m->>'acepta_privacidad', '') <> 'true' then raise exception 'NUMAX: falta aceptar el aviso de privacidad'; end if;
  insert into numax.perfiles (id, nombre, correo, fecha_nacimiento, acepta_privacidad_en, acepta_mensajes, limite_mensual)
  values (new.id, nom, lower(new.email), nac, now(), coalesce(m->>'acepta_mensajes', '') = 'true',
          (select limite_mensual_default from numax.ajustes));
  perform numax.log(new.id, 'registro', '');
  return new;
end $$;

create or replace function numax.correo_cambiado() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update numax.perfiles set correo = lower(new.email) where id = new.id;
  return new;
end $$;

drop trigger if exists numax_nuevo_usuario on auth.users;
create trigger numax_nuevo_usuario after insert on auth.users
  for each row execute function numax.nuevo_usuario();
drop trigger if exists numax_correo_cambiado on auth.users;
create trigger numax_correo_cambiado after update of email on auth.users
  for each row when (old.email is distinct from new.email) execute function numax.correo_cambiado();

-- ================= API pública (la llama la app) =================

-- Al entrar: cuenta el ingreso y devuelve el perfil.
create or replace function public.numax_ingreso() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from numax.perfiles where id = uid) then return numax.fallo('Tu sesión terminó. Vuelve a entrar.', 'session'); end if;
  update numax.perfiles set ingresos = ingresos + 1, ultimo_ingreso = now() where id = uid;
  perform numax.log(uid, 'ingreso', '');
  return jsonb_build_object('ok', true, 'user', numax.usuario_publico(uid));
end $$;

create or replace function public.numax_perfil() returns jsonb
language plpgsql security definer stable set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from numax.perfiles where id = uid) then return numax.fallo('Tu sesión terminó. Vuelve a entrar.', 'session'); end if;
  return jsonb_build_object('ok', true, 'user', numax.usuario_publico(uid));
end $$;

-- Preferencias: mensajes (opt-in) y límite mensual de gasto.
create or replace function public.numax_preferencias(p_acepta_mensajes boolean default null, p_limite_mensual int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from numax.perfiles where id = uid) then return numax.fallo('Tu sesión terminó. Vuelve a entrar.', 'session'); end if;
  update numax.perfiles set
    acepta_mensajes = coalesce(p_acepta_mensajes, acepta_mensajes),
    limite_mensual  = coalesce(greatest(0, least(100000, p_limite_mensual)), limite_mensual)
  where id = uid;
  perform numax.log(uid, 'preferencias', jsonb_build_object('acepta_mensajes', p_acepta_mensajes, 'limite_mensual', p_limite_mensual)::text);
  return jsonb_build_object('ok', true, 'user', numax.usuario_publico(uid));
end $$;

-- Solicitud gratis (o ilimitada).
create or replace function public.numax_gratis(p_combinaciones jsonb, p_metodo text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p numax.perfiles; a numax.ajustes; combos jsonb; f text; quedan int; met text := left(coalesce(p_metodo, ''), 20);
begin
  select * into p from numax.perfiles where id = uid for update;
  if not found then return numax.fallo('Tu sesión terminó. Vuelve a entrar.', 'session'); end if;
  select * into a from numax.ajustes;
  if p.ilimitado then
    combos := numax.validar_combos(p_combinaciones, 1, a.paquete);
    f := numax.folio('ILI');
    insert into numax.pedidos (folio, user_id, producto, metodo, combinaciones, num_combinaciones, total_mxn, estado, metodo_pago)
    values (f, uid, 'Ilimitado (' || jsonb_array_length(combos) || ')', met, combos, jsonb_array_length(combos), 0, 'entregado', 'ilimitado');
    perform numax.log(uid, 'ilimitado', f);
    return jsonb_build_object('ok', true, 'folio', f, 'gratis_restantes', a.paquete, 'ilimitado', true);
  end if;
  quedan := numax.gratis_restantes(p);
  if quedan < 1 then return numax.fallo('Ya usaste tus solicitudes gratis.'); end if;
  combos := numax.validar_combos(p_combinaciones, 1, a.gratis_por_solicitud);
  update numax.perfiles set gratis_usadas = gratis_usadas + 1 where id = uid;   -- cuenta solicitudes, no combinaciones
  f := numax.folio('GRA');
  insert into numax.pedidos (folio, user_id, producto, metodo, combinaciones, num_combinaciones, total_mxn, estado, metodo_pago)
  values (f, uid, 'Solicitud gratis (' || jsonb_array_length(combos) || ')', met, combos, jsonb_array_length(combos), 0, 'entregado', 'gratis');
  perform numax.log(uid, 'gratis', f);
  return jsonb_build_object('ok', true, 'folio', f, 'gratis_restantes', quedan - 1);
exception when sqlstate 'NX001' then return numax.fallo(sqlerrm);
end $$;

-- Paquete pagado: el precio y el límite mensual se calculan aquí, no en la página.
-- Queda "pendiente de pago"; el cobro con NexoPay se conecta en el siguiente paso.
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
  insert into numax.pedidos (folio, user_id, producto, metodo, combinaciones, num_combinaciones, total_mxn, estado, metodo_pago)
  values (f, uid, 'Paquete de ' || a.paquete, left(coalesce(p_metodo, ''), 20), combos, a.paquete, a.precio_paquete, 'pendiente de pago', '');
  perform numax.log(uid, 'pedido', f);
  return jsonb_build_object('ok', true, 'folio', f, 'total', a.precio_paquete, 'estado', 'pendiente de pago');
exception when sqlstate 'NX001' then return numax.fallo(sqlerrm);
end $$;

-- Mis pedidos: las combinaciones de un paquete solo se ven cuando ya está pagado.
create or replace function public.numax_mis_pedidos() returns jsonb
language plpgsql security definer stable set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from numax.perfiles where id = uid) then return numax.fallo('Tu sesión terminó. Vuelve a entrar.', 'session'); end if;
  return jsonb_build_object('ok', true, 'user', numax.usuario_publico(uid), 'pedidos', coalesce((
    select jsonb_agg(jsonb_build_object('folio', folio, 'fecha', creado_en, 'producto', producto, 'total', total_mxn, 'estado', estado,
             'combinaciones', case when estado in ('pagado', 'entregado') then numax.fmt_combos(combinaciones) else '' end) order by creado_en desc)
    from (select * from numax.pedidos where user_id = uid order by creado_en desc limit 50) x), '[]'::jsonb));
end $$;

-- Apartado "Premios".
create or replace function public.numax_mis_premios() returns jsonb
language plpgsql security definer stable set search_path = '' as $$
declare uid uuid := auth.uid(); u record;
begin
  if uid is null or not exists (select 1 from numax.perfiles where id = uid) then return numax.fallo('Tu sesión terminó. Vuelve a entrar.', 'session'); end if;
  select * into u from numax.sorteos where juego = 'melate' order by concurso desc limit 1;
  return jsonb_build_object('ok', true,
    'reglas', coalesce((select jsonb_agg(jsonb_build_object('aciertos', aciertos, 'premio', texto) order by aciertos) from numax.premios_reglas), '[]'::jsonb),
    'ultimo', case when u.concurso is null then null else jsonb_build_object('c', u.concurso, 'f', to_char(u.fecha, 'DD/MM/YYYY'),
              'n', jsonb_build_array(u.n1, u.n2, u.n3, u.n4, u.n5, u.n6), 'a', u.adicional) end,
    'premios', coalesce((select jsonb_agg(jsonb_build_object('concurso', concurso, 'fecha_sorteo', to_char(fecha_sorteo, 'DD/MM/YYYY'),
              'combinacion', combinacion, 'aciertos', aciertos, 'premio', premio, 'estado', estado, 'folio', folio) order by creado_en desc)
              from numax.gratificaciones where user_id = uid), '[]'::jsonb));
end $$;

-- Resultados oficiales (públicos, sin sesión).
create or replace function public.numax_sorteos(p_juego text default 'melate') returns jsonb
language sql security definer stable set search_path = '' as $$
  select jsonb_build_object('ok', true, 'juego', j, 'sorteos', coalesce(jsonb_agg(jsonb_build_object(
           'c', concurso, 'f', to_char(fecha, 'DD/MM/YYYY'), 'n', jsonb_build_array(n1, n2, n3, n4, n5, n6), 'a', adicional) order by concurso)
           filter (where concurso is not null), '[]'::jsonb))
  from (select case when lower(p_juego) in ('melate','revancha','revanchita') then lower(p_juego) else 'melate' end j) k
  left join numax.sorteos s on s.juego = k.j
  group by j $$;

-- Bolsa del próximo sorteo (pública). Si la fecha ya pasó, no se muestra.
create or replace function public.numax_bolsa() returns jsonb
language sql security definer stable set search_path = '' as $$
  select jsonb_build_object('ok', true, 'bolsa', case when coalesce(max(monto_mxn), 0) = 0 then null else jsonb_build_object(
    'melate',     coalesce(max(monto_mxn) filter (where juego = 'melate'), 0),
    'revancha',   coalesce(max(monto_mxn) filter (where juego = 'revancha'), 0),
    'revanchita', coalesce(max(monto_mxn) filter (where juego = 'revanchita'), 0),
    'concurso',   coalesce(max(concurso) filter (where juego = 'melate'), max(concurso)),
    'fecha',      to_char(coalesce(max(fecha_sorteo) filter (where juego = 'melate'), max(fecha_sorteo)), 'DD/MM/YYYY')) end)
  from numax.bolsa
  where monto_mxn > 0 and (fecha_sorteo is null or fecha_sorteo >= (now() at time zone 'America/Mexico_City')::date) $$;

-- Actividad para el panel. Abierta a visitantes sin cuenta, con límites contra abuso.
create or replace function public.numax_actividad(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare vid text := left(coalesce(p->>'v', ''), 40); sid text := left(coalesce(p->>'s', ''), 40);
        dev text := left(coalesce(p->>'dev', ''), 20); src text := left(coalesce(p->>'src', ''), 60);
        uid uuid := auth.uid(); e jsonb; t timestamptz; n int := 0;
begin
  if vid !~ '^[\w-]{6,40}$' or sid !~ '^[\w-]{6,40}$' or coalesce(jsonb_typeof(p->'ev'), '') <> 'array' then return jsonb_build_object('ok', false); end if;
  if (select count(*) from numax.actividad where sesion = sid and creado_en > now() - interval '10 minutes') > 300 then return jsonb_build_object('ok', true); end if;
  if uid is not null and not exists (select 1 from numax.perfiles where id = uid) then uid := null; end if;
  for e in select * from jsonb_array_elements(p->'ev') limit 40 loop
    if coalesce(e->>'k', '') not in ('visita','pantalla','genero','genero_fallo','registro_intento','ingreso_intento','instalar','pulso','salida') then continue; end if;
    begin t := to_timestamp((e->>'t')::double precision / 1000); exception when others then t := now(); end;
    if t is null or abs(extract(epoch from now() - t)) > 3600 then t := now(); end if;
    insert into numax.actividad (creado_en, visitante, sesion, user_id, tipo, detalle, dispositivo, origen)
    values (t, vid, sid, uid, e->>'k', left(regexp_replace(coalesce(e->>'d', ''), '[[:cntrl:]]', '', 'g'), 80), dev, src);
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'n', n);
end $$;

-- ================= Ganadores (lo corre pg_cron cada noche) =================
-- Compara cada combinación entregada (gratis o pagada) contra el PRIMER sorteo de Melate
-- posterior a su entrega (sorteo a las 21:00 hora del centro de México). No repite.
create or replace function numax.revisar_ganadores() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; nuevos int := 0; k int;
begin
  for r in
    select p.folio, p.user_id, c.combo, d.concurso, d.fecha, d.adicional, d.nums
    from numax.pedidos p
    cross join lateral jsonb_array_elements(p.combinaciones) c(combo)
    cross join lateral (
      select s.concurso, s.fecha, s.adicional, array[s.n1, s.n2, s.n3, s.n4, s.n5, s.n6]::int[] nums
      from numax.sorteos s
      where s.juego = 'melate' and (s.fecha + time '21:00') at time zone 'America/Mexico_City' > p.creado_en
      order by s.concurso limit 1) d
    where p.estado in ('pagado', 'entregado') and p.metodo_pago <> 'ilimitado'
  loop
    select count(*) into k from jsonb_array_elements_text(r.combo) x where x::int = any(r.nums);
    insert into numax.gratificaciones (id, user_id, folio, concurso, fecha_sorteo, combinacion, aciertos, premio, solicitudes_extra, estado, notas)
    select numax.folio('PRE'), r.user_id, r.folio, r.concurso, r.fecha, numax.fmt_combos(jsonb_build_array(r.combo)), k, pr.texto, pr.solicitudes,
           case when pr.verificar then 'por verificar' else 'otorgado' end,
           case when r.adicional is not null and r.combo @> to_jsonb(r.adicional) then 'también acertó el adicional' else '' end
    from numax.premios_reglas pr where pr.aciertos = k
    on conflict (folio, concurso, combinacion) do nothing;
    if found then
      nuevos := nuevos + 1;
      perform numax.log(r.user_id, 'gratificacion', r.folio || ' concurso ' || r.concurso || ' · ' || k || ' aciertos');
    end if;
  end loop;
  return nuevos;
end $$;

-- ================= Permisos =================
revoke all on all functions in schema numax from public, anon, authenticated;
revoke all on function public.numax_ingreso(), public.numax_perfil(), public.numax_preferencias(boolean, int),
  public.numax_gratis(jsonb, text), public.numax_pedido(jsonb, text), public.numax_mis_pedidos(), public.numax_mis_premios(),
  public.numax_sorteos(text), public.numax_bolsa(), public.numax_actividad(jsonb) from public, anon, authenticated;
grant execute on function public.numax_ingreso(), public.numax_perfil(), public.numax_preferencias(boolean, int),
  public.numax_gratis(jsonb, text), public.numax_pedido(jsonb, text), public.numax_mis_pedidos(), public.numax_mis_premios() to authenticated;
grant execute on function public.numax_sorteos(text), public.numax_bolsa(), public.numax_actividad(jsonb) to anon, authenticated;
