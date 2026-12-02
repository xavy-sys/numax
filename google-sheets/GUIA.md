# NUMAX · Registrar usuarios y pedidos en Google Sheets

Guía paso a paso. No cuesta nada: solo necesitas una cuenta de Google.
Tiempo aproximado: 20 minutos.

## Qué vas a tener al final

Una hoja de Google con tres pestañas que se llenan solas:

| Pestaña | Qué guarda |
|---|---|
| **usuarios** | Nombre, correo, fecha de nacimiento, si acepta mensajes, su límite de gasto, cuántas gratis usó, cuántas veces entró. La contraseña **no** se guarda, solo una huella cifrada (columnas ocultas). |
| **pedidos** | Cada entrega: las 3 gratis y cada paquete de 5, con folio, combinaciones, total y estado. |
| **eventos** | Registros, ingresos, intentos fallidos y pedidos, con fecha. |

Esta hoja es tu base interna de compradores para mandar ofertas y mensajes después.

---

## Paso 1. Crear la hoja

1. Entra a **sheets.google.com** con la cuenta de Google de JVSys.
2. Pulsa **Hoja de cálculo en blanco**.
3. Arriba a la izquierda cámbiale el nombre a **NUMAX - Registro**.

## Paso 2. Pegar el programa

1. En el menú de arriba elige **Extensiones → Apps Script**. Se abre otra pestaña.
2. Verás un archivo llamado `Código.gs` con unas líneas. Bórralas todas.
3. Abre el archivo **Code.gs** que te dejé, copia todo su contenido y pégalo ahí.
4. Pulsa el ícono del disquete (**Guardar**).

## Paso 3. Preparar las pestañas (una sola vez)

1. Arriba, junto a "Depurar", hay una lista de funciones. Elige **setup**.
2. Pulsa **Ejecutar**.
3. Google te pedirá permiso: pulsa **Revisar permisos**, elige tu cuenta.
4. Si sale "Google no verificó esta app", pulsa **Configuración avanzada** y luego **Ir a NUMAX (no seguro)**. Es normal: la app es tuya y nadie más la revisó.
5. Pulsa **Permitir**.
6. Regresa a la hoja: ya deben aparecer las pestañas **usuarios**, **pedidos** y **eventos**.

## Paso 4. Publicar el programa

1. En Apps Script, arriba a la derecha, pulsa **Implementar → Nueva implementación**.
2. Junto a "Seleccionar tipo" pulsa el engrane y elige **Aplicación web**.
3. Llénalo así:
   - Descripción: `NUMAX v1`
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier usuario**
4. Pulsa **Implementar**.
5. Copia la **URL de la aplicación web**. Termina en `/exec`.

"Cualquier usuario" significa que la app NUMAX puede mandar datos. **Nadie puede ver tu hoja** con esa dirección: la hoja sigue siendo privada.

## Paso 5. Probar que responde

Pega la URL en tu navegador. Debe aparecer algo como:

```
{"ok":true,"servicio":"NUMAX","version":"1.0.0"}
```

## Paso 6. Conectar la app

1. Abre el archivo **index.html** con el Bloc de notas.
2. Cerca del principio verás esta línea:
   ```
   <script>window.NUMAX_API_URL = "";</script>
   ```
3. Pega tu URL entre las comillas:
   ```
   <script>window.NUMAX_API_URL = "https://script.google.com/macros/s/....../exec";</script>
   ```
4. Guarda el archivo.

## Paso 7. Subir a numax.jvsys.com.mx

Sube **index.html** y **logo.svg** a la carpeta de tu subdominio, como en la guía anterior.
Abre numax.jvsys.com.mx, crea una cuenta de prueba y revisa que aparezca en la pestaña **usuarios**.

---

## Cómo atender un pedido pagado

1. En la pestaña **pedidos** busca el folio (empieza con `NMX-`).
2. Cuando recibas el pago, cambia la columna **estado** de `pendiente de pago` a **pagado**.
3. Escribe en **metodo_pago** cómo pagó (por ejemplo `NexoPay` o `transferencia`).
4. El cliente verá sus 5 combinaciones en **Mi cuenta** al volver a entrar.

Si cancelas un pedido, escribe **cancelado** en estado: ya no cuenta para su límite de gasto.

## Si cambias el programa después

Cada cambio en Code.gs necesita: **Implementar → Gestionar implementaciones → lápiz → Versión: Nueva versión → Implementar**. La URL no cambia.

## Para cambiar el precio del paquete

Está en dos lugares y deben coincidir:
- En **Code.gs**: `var PACK_PRICE = 29;`
- En **index.html**: busca `PACK_PRICE=29`

## Para pasar a Supabase después

En cada pestaña: **Archivo → Descargar → Valores separados por comas (.csv)**. Las columnas ya tienen nombres listos para importarse como tablas. Las huellas de contraseña no sirven en Supabase: a los usuarios se les pedirá crear una contraseña nueva.

## Límites de esta solución

- Funciona bien con cientos de usuarios. Con miles de pedidos diarios conviene pasar a Supabase.
- El contador de gratis lo lleva el servidor, pero los números se generan en el navegador del usuario. Una persona con conocimientos técnicos podría ver un paquete antes de pagarlo. Para un inicio es aceptable.
- Antes de recibir datos reales, el aviso de privacidad debe revisarlo un abogado.
