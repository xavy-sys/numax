# NUMAX · Cobro con NexoPay (guía paso a paso)

NUMAX cobra **el servicio de combinaciones** (paquete de 5) con NexoPay, la pasarela de JVSys.
**No vende ni compra boletos de Melate**: el boleto oficial se compra en un expendio autorizado.

## Cómo funciona

1. La persona usa sus 3 solicitudes gratis. Después pide un paquete de 5.
2. `numax_pedido` guarda el pedido con folio (`NMX-...`) en estado **pendiente de pago**.
   Las combinaciones quedan guardadas pero **no se muestran** hasta que el pedido esté pagado.
3. La app llama a la Edge Function **`numax-pagos`** (`accion: cobrar`). La función, con la llave
   secreta, crea el cobro en NexoPay y devuelve la liga de pago (tarjeta, OXXO o SPEI).
4. Al pagar, NexoPay regresa a `https://numax.jvsys.com.mx/?folio=...&pago=nexopay`.
   La app llama `accion: revisar`; la función pregunta a NexoPay y, si el cobro es el correcto
   y el monto coincide, marca el pedido **pagado**. Entonces aparecen las 5 combinaciones.
5. Cada vez que la persona abre la app se revisan sus pedidos pendientes (`revisar_todos`),
   para los pagos en OXXO que se confirman horas después.

## Precio y comisión

- `numax.ajustes.precio_paquete` = **$30** (lo mismo que una jugada de Melate + Revancha + Revanchita).
- `numax.ajustes.comision_cliente` = **true** (decisión de Xavier, 12-dic): el cliente paga la comisión.
  La función busca el total **redondo** (pesos cerrados, hacia arriba) y la app muestra el desglose:
  `Paquete $30 + comisión de pago $X = $Y en total`. La diferencia por redondeo queda para NUMAX.
- Con `false`, NUMAX absorbe la comisión y el cliente paga exactamente `precio_paquete`.

## Secretos (Supabase NUMAX > Edge Functions > Secrets)

| Nombre | Valor |
|---|---|
| `NEXOPAY_API_KEY` | llave de la app NUMAX en NexoPay: `nxp_test_...` (pruebas) o `nxp_live_...` (real) |
| `NEXOPAY_PRUEBA_CORREOS` | correos que pueden pagar mientras la llave es de pruebas, separados por coma |

Mientras la llave sea `nxp_test_`, solo los admin de NUMAX y los correos de prueba pueden pagar
(con tarjetas de prueba de Mercado Pago). Las demás personas ven "El pago en línea se activa muy pronto".
Sin llave, nadie puede pagar y la app muestra el mismo aviso.

## Dar de alta NUMAX en NexoPay (una sola vez)

En el proyecto Supabase **jvsysbillingcore-dev** (donde vive NexoPay) > SQL Editor:

```sql
insert into nexopay.apps (app_id, name) values ('app_numax', 'NUMAX') on conflict do nothing;
insert into nexopay.app_merchants (app_id, merchant_id) values ('app_numax', 'mer_jvsys') on conflict do nothing;
select nexopay.issue_app_key('app_numax', 'test') as llave_de_pruebas;
```

La llave aparece **una sola vez**: cópiala directo al secreto `NEXOPAY_API_KEY` de NUMAX.
No la pegues en el chat ni en `index.html`.

## Pasar a cobro real (después de probar)

1. Confirmar que NexoPay tiene `MP_ACCESS_TOKEN_LIVE` y que JVSys puede facturar el servicio.
2. En jvsysbillingcore-dev: `select nexopay.issue_app_key('app_numax', 'live');`
3. Reemplazar `NEXOPAY_API_KEY` en NUMAX por la llave `nxp_live_...`.
