-- =============================================================================
-- NUMAX · Cobro de paquetes con NexoPay (pasarela de JVSys)
-- Solo AGREGA columnas. La Edge Function numax-pagos es la única que las escribe.
-- =============================================================================

-- Quién paga la comisión de NexoPay:
--   false = NUMAX la absorbe: el cliente paga exactamente precio_paquete (p. ej. $29).
--   true  = el cliente paga precio_paquete + comisión (NUMAX recibe el precio completo).
alter table numax.ajustes add column if not exists comision_cliente boolean not null default false;

alter table numax.pedidos add column if not exists pago_url            text;          -- liga de pago de NexoPay
alter table numax.pedidos add column if not exists pago_prueba         boolean not null default false; -- cobrado con llave nxp_test_
alter table numax.pedidos add column if not exists pago_total_cliente  numeric(10,2); -- lo que paga el cliente
alter table numax.pedidos add column if not exists pago_monto_comercio numeric(10,2); -- lo que recibe NUMAX
alter table numax.pedidos add column if not exists pago_intento        int not null default 0;     -- nuevo cobro si el anterior venció
alter table numax.pedidos add column if not exists pago_vence          timestamptz;

create unique index if not exists pedidos_referencia_pago_idx on numax.pedidos (referencia_pago) where referencia_pago is not null;

-- 12-dic (decisión de Xavier): paquete a $30 (= una jugada de Melate + Revancha + Revanchita)
-- y la comisión de NexoPay la paga el cliente, con total redondo y desglose en la app.
update numax.ajustes set precio_paquete = 30, comision_cliente = true;
