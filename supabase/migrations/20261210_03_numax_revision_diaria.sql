create extension if not exists pg_cron;
-- Revisa ganadores todos los días a las 11 PM hora del centro de México (05:00 UTC).
select cron.schedule('numax-revisar-ganadores', '0 5 * * *', $$select numax.revisar_ganadores()$$);
