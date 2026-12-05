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

## Paso 8. Cobrar con Mercado Pago

Desde el segundo intento la app cobra el paquete de 5 con Mercado Pago (tarjeta, OXXO o saldo). El dinero llega a tu cuenta de Mercado Pago y la hoja marca el pedido como **pagado** sola.

**Si ya pegaste el programa antes de este paso:** vuelve a copiar **Code.gs** completo (versión 1.1.0) y pégalo encima del anterior en Apps Script, y guarda.

### 8.1 Sacar tu llave de Mercado Pago

1. Entra a **mercadopago.com.mx/developers/panel** con la cuenta de Mercado Pago donde quieres recibir el dinero (si no tienes, créala; conviene la de JVSys).
2. Pulsa **Crear aplicación**.
   - Nombre: `NUMAX`
   - Tipo de pago: **Pagos online**
   - ¿Usas plataforma de e-commerce?: **No**
   - Producto: **Checkout Pro**
3. Acepta y pulsa **Crear aplicación**.
4. En el menú de la izquierda verás **Credenciales de prueba** y **Credenciales de producción**.
   - Para probar sin dinero real usa las **de prueba**.
   - Para cobrar de verdad, abre **Credenciales de producción** y llena lo que pide (giro: *Servicios digitales*, sitio: `https://numax.jvsys.com.mx`).
5. Copia el **Access Token** (empieza con `APP_USR-` o `TEST-`).

**Importante:** el Access Token es como la llave de tu caja. **No lo pegues en el chat, en index.html ni en GitHub.** Solo va en el paso 8.2.

### 8.2 Guardar la llave en Apps Script

1. En Apps Script, en el menú de la izquierda, pulsa el engrane **Configuración del proyecto**.
2. Baja hasta **Propiedades del script** y pulsa **Editar propiedades del script → Agregar propiedad**.
3. Propiedad: `MP_ACCESS_TOKEN`  (escríbelo igual, con mayúsculas y guiones bajos)
4. Valor: pega tu Access Token.
5. Pulsa **Guardar propiedades del script**.

(Verás otra propiedad llamada `SECRET`: déjala como está.)

### 8.3 Dar permiso y probar la llave

1. Regresa a **Editor** (el ícono `< >`).
2. En la lista de funciones elige **probarMercadoPago** y pulsa **Ejecutar**.
3. Google te pedirá un permiso nuevo ("conectarse a un servicio externo"): acéptalo igual que en el paso 3.
4. Abajo, en "Registro de ejecución", debe decir **Mercado Pago conectado: cuenta ...**. Si dice que la llave no funcionó, revisa que la copiaste completa.

### 8.4 Publicar la nueva versión

**Implementar → Gestionar implementaciones → lápiz → Versión: Nueva versión → Implementar.** La URL no cambia.

Para confirmar, abre tu URL `/exec` en el navegador: ahora debe decir `"version":"1.1.0","cobro":"Mercado Pago"`.

### 8.5 Probar una compra

1. En numax.jvsys.com.mx usa tu intento gratis.
2. Pulsa de nuevo el botón: ahora dice **Comprar paquete de 5 combinaciones · $29** y te lleva a Mercado Pago.
3. Con credenciales **de prueba** no puedes pagarte a ti mismo: en el panel de Mercado Pago, en **Cuentas de prueba**, crea un "comprador" y entra con esa cuenta para pagar, usando las tarjetas de prueba que ahí aparecen.
4. Al terminar, Mercado Pago te regresa a NUMAX, a **Mi cuenta**, y ahí aparecen las 5 combinaciones.
5. En la hoja, el pedido debe decir **pagado** y en *notas* el número de pago de Mercado Pago.

Cuando todo funcione, cambia `MP_ACCESS_TOKEN` por el Access Token **de producción** (paso 8.2) y publica una nueva versión (paso 8.4).

---

## Cómo se atiende un pedido pagado

**Con Mercado Pago conectado (paso 8) no tienes que hacer nada:** cuando Mercado Pago aprueba el pago, la hoja cambia el pedido a **pagado** y el cliente ve sus combinaciones en **Mi cuenta**. Los pagos en OXXO pueden tardar unas horas; el cliente también tiene un botón **Pagar ahora** en Mi cuenta si no terminó de pagar.

Si alguien te paga por otro medio (por ejemplo transferencia):

1. En la pestaña **pedidos** busca el folio (empieza con `NMX-`).
2. Cambia la columna **estado** de `pendiente de pago` a **pagado**.
3. Escribe en **metodo_pago** cómo pagó (por ejemplo `transferencia`).
4. El cliente verá sus 5 combinaciones en **Mi cuenta** al volver a entrar.

Si cancelas un pedido, escribe **cancelado** en estado. Para el límite de gasto solo cuentan los pedidos pagados (y los pendientes de las últimas 2 horas).

Las devoluciones se hacen desde tu cuenta de Mercado Pago (Actividad → el pago → Devolver dinero); después escribe **cancelado** en el pedido.

## Dar acceso ilimitado a alguien

Las cuentas con acceso ilimitado generan combinaciones sin límite y sin pagar.

1. En Apps Script, menú de la izquierda: **⚙ Configuración del proyecto**.
2. Baja a **Propiedades del script** → **Editar propiedades del script** → **Agregar propiedad**.
3. Propiedad: `ILIMITADOS`
4. Valor: los correos separados por comas, por ejemplo `correo1@gmail.com, correo2@gmail.com` (no importan mayúsculas).
5. **Guardar propiedades del script**. No hace falta publicar versión nueva para cambiar la lista.

La persona debe pulsar **Salir** y volver a **Entrar** (o abrir **Mi cuenta**) para que la app lo note. Sus combinaciones quedan en **pedidos** con folio `ILI-` y total 0.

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
- Antes de recibir datos reales, el aviso de privacidad debe revisarlo un abogado. Conviene agregarle que los pagos los procesa Mercado Pago.
