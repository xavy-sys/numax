# NUMAX en Supabase · guía rápida

Proyecto Supabase: **NUMAX** (ref `turwogjmjtoxnfsoeevm`, organización JVSys, región Canadá).
Reemplaza a la hoja de Google + Apps Script para cuentas, pedidos, premios, sorteos, bolsa y actividad.

## Cómo está armado

- **Cuentas:** Supabase Auth (correo y contraseña). La contraseña la guarda Supabase cifrada.
- **Tablas:** en el esquema `numax` (no se publica en la API). Nadie desde internet puede leerlas
  ni cambiarlas directamente. Tienen RLS activado como protección extra.
- **API de la app:** solo las funciones `public.numax_*`. Cada una revisa la sesión y las reglas:

| Función | Quién la puede usar | Qué hace |
|---|---|---|
| `numax_ingreso` / `numax_perfil` | con sesión | perfil y conteo de ingresos |
| `numax_preferencias` | con sesión | mensajes (opt-in) y límite mensual |
| `numax_gratis` | con sesión | solicitud gratis (3 por persona + premios) o ilimitada |
| `numax_pedido` | con sesión | paquete de 5; precio y límite mensual se calculan aquí |
| `numax_mis_pedidos` / `numax_mis_premios` | con sesión | solo lo de esa persona |
| `numax_mis_jugadas` | con sesión | Mi cuenta: jugadas de la más reciente a la más antigua, con aciertos por sorteo |
| `numax_jugada_sorteos` | con sesión | guarda si la jugada va con Revancha/Revanchita (solo antes del sorteo) |
| `numax_compras_guardar` / `numax_tablero` | con sesión | números que la persona dice que compró (tabla `compras`) y su tablero comparativo |
| `numax_cargar_sorteo` | administrador | captura un resultado oficial de Melate, Revancha o Revanchita |
| `numax_sorteos` / `numax_bolsa` | cualquiera | resultados oficiales y bolsa |
| `numax_actividad` | cualquiera | estadísticas de uso para el panel (sin IP ni ubicación) |

- **Alta de cuenta:** un disparador en `auth.users` crea el perfil y **rechaza** la cuenta si la
  persona es menor de 18 o no aceptó el aviso de privacidad (aunque se salten la página).
- **Correo de la jugada:** edge function `numax-correo` (solo al correo de la propia cuenta). Usa Resend:
  secretos `RESEND_API_KEY` y `NUMAX_MAIL_FROM` en Edge Functions > Secrets. Sin la llave, la app
  abre la app de correo del teléfono con la jugada lista.
- **Ganadores:** `numax.revisar_ganadores()` corre sola todos los días a las 11 PM (hora de México).

## Lo que Xavier cambia desde el panel de Supabase (Table Editor, esquema `numax`)

- `ajustes`: solicitudes gratis, combinaciones por paquete, **precio del paquete**, límite mensual inicial.
- `premios_reglas`: qué gana cada número de aciertos.
- `perfiles`: casilla `ilimitado` (antes ILIMITADOS) y `es_admin` (antes ADMINS).
- `bolsa`: monto, concurso y fecha del próximo sorteo (Melate, Revancha, Revanchita).
- `sorteos`: agregar el resultado de cada sorteo nuevo (juego, concurso, fecha, n1..n6, adicional).
- `pedidos`: cambiar `estado` a `pagado` a mano solo si un pago se confirmó fuera de NexoPay.
- `ajustes.comision_cliente`: quién paga la comisión de NexoPay (ver `GUIA-NEXOPAY.md`).

## Cobro con NexoPay

Edge Function `numax-pagos` (`supabase/functions/numax-pagos/`). Paso a paso, secretos y alta en
NexoPay: ver `GUIA-NEXOPAY.md`. Un pedido pendiente se puede seguir marcando `pagado` a mano si hace falta.

## Archivos

- `supabase/migrations/`: todo lo que se creó en la base de datos, en orden.
- `vendor/supabase-2.120.0.js`: librería oficial de Supabase (copia local, licencia MIT).
- `google-sheets/`: versión anterior (Apps Script). Se puede apagar cuando todo funcione en Supabase.
