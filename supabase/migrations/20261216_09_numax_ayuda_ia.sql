-- NUMAX · Asistente de ayuda con IA (edge function numax-ayuda).
-- Solo guarda CUÁNTAS preguntas se hicieron por día (para poner tope de gasto),
-- nunca el texto de las preguntas. clave = id de la cuenta o huella anónima del navegador/IP.
create table if not exists numax.ia_uso (
  dia      date not null default (now() at time zone 'America/Mexico_City')::date,
  clave    text not null,
  mensajes int  not null default 0,
  primary key (dia, clave)
);
alter table numax.ia_uso enable row level security;  -- sin políticas: solo el servidor la usa

-- Borra el conteo de más de 30 días (todos los días a las 05:20 UTC).
do $$ begin
  perform cron.unschedule('numax-ia-uso-limpiar') where exists (select 1 from cron.job where jobname='numax-ia-uso-limpiar');
  perform cron.schedule('numax-ia-uso-limpiar', '20 5 * * *', $c$delete from numax.ia_uso where dia < current_date - 30$c$);
end $$;
