-- Bolsas y resultados oficiales automáticos (aplicada en Supabase el 15-dic-2026).
-- Fuente: archivos CSV de históricos de Lotería Nacional (Melate, Revancha, Revanchita).
-- En cada CSV, el renglón del concurso N trae en BOLSA la bolsa que se juega en el concurso N+1.
-- La suma de las 3 bolsas es la cifra que anuncian los medios ("Melate reparte $299 millones").
-- Cada hora (minuto 20) pg_cron corre numax.fuente_ciclo(): procesa lo que llegó y vuelve a pedir.
create extension if not exists pg_net with schema extensions;

create table if not exists numax.fuente_oficial (
  juego text primary key check (juego in ('melate','revancha','revanchita')),
  url text not null,
  request_id bigint,
  pedido_en timestamptz,
  procesado_en timestamptz,
  ultimo_concurso int,
  ultimo_error text
);
alter table numax.fuente_oficial enable row level security;
insert into numax.fuente_oficial(juego,url) values
 ('melate','https://www.loterianacional.gob.mx/Home/Historicos?ARHP=TQBlAGwAYQB0AGUA'),
 ('revancha','https://www.loterianacional.gob.mx/Home/Historicos?ARHP=UgBlAHYAYQBuAGMAaABhAA=='),
 ('revanchita','https://www.loterianacional.gob.mx/Home/Historicos?ARHP=UgBlAHYAYQBuAGMAaABpAHQAYQA=')
on conflict (juego) do update set url=excluded.url;

create or replace function numax.siguiente_sorteo(d date) returns date language sql immutable set search_path='' as $$
  select min(x)::date from generate_series(d+1, d+7, interval '1 day') x where extract(dow from x) in (0,3,5)
$$;

create or replace function numax.fuente_pedir() returns void language plpgsql set search_path='' as $$
declare r record;
begin
  for r in select * from numax.fuente_oficial loop
    update numax.fuente_oficial set request_id = net.http_get(r.url, timeout_milliseconds := 30000), pedido_en = now() where juego = r.juego;
  end loop;
end $$;

create or replace function numax.fuente_procesar() returns jsonb language plpgsql set search_path='' as $$
declare r record; resp record; n_ins int; top record; out jsonb := '{}'::jsonb;
begin
  for r in select * from numax.fuente_oficial where request_id is not null loop
    select status_code, content into resp from net._http_response where id = r.request_id;
    if not found then continue; end if;
    if resp.status_code is distinct from 200 or resp.content not like 'NPRODUCTO,CONCURSO,%' then
      update numax.fuente_oficial set ultimo_error = 'respuesta ' || coalesce(resp.status_code::text,'sin código'), request_id = null where juego = r.juego;
      continue;
    end if;
    create temp table if not exists _f(concurso int, n int[], adicional int, bolsa bigint, fecha date) on commit drop;
    truncate _f;
    insert into _f
    select a[2]::int, a[3:8]::int[], case when r.juego = 'melate' then a[9]::int end,
           a[array_length(a,1)-1]::bigint, to_date(a[array_length(a,1)], 'DD/MM/YYYY')
    from (select string_to_array(trim(l), ',') a from regexp_split_to_table(resp.content, E'\r?\n') l) s
    where a[2] ~ '^[0-9]+$' and array_length(a,1) >= 10;

    insert into numax.sorteos(juego, concurso, fecha, n1, n2, n3, n4, n5, n6, adicional)
    select r.juego, concurso, fecha, n[1], n[2], n[3], n[4], n[5], n[6], adicional
    from _f where concurso >= 2089
      and (select count(distinct x) from unnest(n) x where x between 1 and 56) = 6
    on conflict (juego, concurso) do nothing;
    get diagnostics n_ins = row_count;

    select * into top from _f order by concurso desc limit 1;
    if top.concurso is not null and top.bolsa > 0 then
      insert into numax.bolsa(juego, monto_mxn, concurso, fecha_sorteo, actualizado_en)
      values (r.juego, top.bolsa, top.concurso + 1, numax.siguiente_sorteo(top.fecha), now())
      on conflict (juego) do update set monto_mxn = excluded.monto_mxn, concurso = excluded.concurso,
        fecha_sorteo = excluded.fecha_sorteo, actualizado_en = now();
    end if;
    update numax.fuente_oficial set procesado_en = now(), ultimo_concurso = top.concurso, ultimo_error = null, request_id = null where juego = r.juego;
    out := out || jsonb_build_object(r.juego, jsonb_build_object('ultimo', top.concurso, 'bolsa_siguiente', top.bolsa, 'sorteos_nuevos', n_ins));
  end loop;
  return out;
end $$;

create or replace function numax.fuente_ciclo() returns void language plpgsql set search_path='' as $$
begin
  perform numax.fuente_procesar();
  perform numax.fuente_pedir();
end $$;

revoke all on function numax.fuente_pedir(), numax.fuente_procesar(), numax.fuente_ciclo(), numax.siguiente_sorteo(date) from public, anon, authenticated;
select cron.schedule('numax-bolsa-oficial', '20 * * * *', 'select numax.fuente_ciclo()');
