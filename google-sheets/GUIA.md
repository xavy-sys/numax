# NUMAX · Registrar usuarios y pedidos en Google Sheets

Guía paso a paso. No cuesta nada: solo necesitas una cuenta de Google.
Tiempo aproximado: 20 minutos.

## Qué vas a tener al final

Una hoja de Google con estas pestañas:

| Pestaña | Qué guarda |
|---|---|
| **usuarios** | Nombre, correo, fecha de nacimiento, si acepta mensajes, su límite de gasto, cuántas gratis usó, cuántas veces entró. La contraseña **no** se guarda, solo una huella cifrada (columnas ocultas). |
| **pedidos** | Cada entrega: las 3 solicitudes gratis y cada paquete de 5, con folio, combinaciones, total y estado. |
| **eventos** | Registros, ingresos, intentos fallidos y pedidos, con fecha. |
| **sorteos** | Los resultados reales del Melate (los escribes tú o importas el histórico oficial). |
| **gratificaciones** | Los participantes cuyas combinaciones de NUMAX acertaron 3 o más números. |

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

## Paso 9. Versión 1.3.0: 3 solicitudes gratis y Premios

Esta versión cambia dos cosas:
- Cada participante tiene **3 solicitudes gratis**; cada una le da **1 combinación**. Después compra paquetes de 5.
- Apartado **Premios**: si una combinación que NUMAX entregó acierta 3 o más números en el sorteo real siguiente, el participante gana solicitudes gratis extra.

### 9.1 Pegar el programa nuevo

1. En Apps Script abre **Code.gs**, selecciona todo (Ctrl+A) y bórralo.
2. Abre el archivo **Code.gs.txt** que te dejé, copia todo (Ctrl+A, Ctrl+C) y pégalo (Ctrl+V).
3. Guarda (disquete).
4. En la lista de funciones elige **setup** y pulsa **Ejecutar**. Crea dos pestañas nuevas: **sorteos** y **gratificaciones**. No borra nada de lo que ya tienes.
5. Publica: **Implementar → Gestionar implementaciones → lápiz → Versión: Nueva versión → Implementar**. La URL no cambia.
6. Abre tu URL `/exec`: debe decir `"version":"1.3.0"`.

### 9.2 Escribir los resultados de cada sorteo

En la pestaña **sorteos**, una fila por sorteo:

| concurso | fecha | n1 | n2 | n3 | n4 | n5 | n6 | adicional |
|---|---|---|---|---|---|---|---|---|
| 4140 | 06/12/2026 | 3 | 11 | 19 | 27 | 40 | 52 | 8 |

- La fecha va como **día/mes/año**.
- Copia los números de la página oficial de la Lotería Nacional.

**Atajo (recomendado): cargar todo el histórico oficial de una vez.**
1. En la página de la Lotería Nacional, sección **Melate → Resultados / Históricos**, descarga el archivo CSV.
2. En tu hoja, abre la pestaña **sorteos**.
3. **Archivo → Importar → Subir** y elige el CSV.
4. En "Ubicación de importación" elige **Reemplazar la hoja actual**.
5. **Quita la palomita** de "Convertir texto en números, fechas y fórmulas" (así las fechas no se confunden).
6. Pulsa **Importar datos**.

El programa entiende las columnas del archivo oficial (CONCURSO, R1 a R6, R7, FECHA). Con 50 sorteos o más, la app usa estos resultados reales para la estadística, en lugar de los datos de ejemplo. Después solo agregas una fila por cada sorteo nuevo (miércoles, viernes y domingo).

### 9.3 Revisar ganadores

1. Vuelve a abrir la hoja (o recárgala). Arriba aparece un menú nuevo: **NUMAX**.
2. Después de escribir un sorteo nuevo pulsa **NUMAX → Revisar ganadores**.
3. La primera vez Google pide permiso: acéptalo igual que en el paso 3.
4. Los ganadores aparecen en la pestaña **gratificaciones**.

Para que se revise sola cada noche: en Apps Script elige la función **activarRevisionDiaria** y pulsa **Ejecutar** una sola vez. Revisará todos los días a las 11 PM.

### 9.4 Cómo se verifica un ganador

- Cada combinación queda en **pedidos** con su fecha y hora **antes** del sorteo; solo cuenta el **primer sorteo después** de entregarla. No se puede ganar con un sorteo que ya pasó.
- Cuentan las combinaciones gratis y las pagadas. Las cuentas con acceso ilimitado no participan.
- **3 o 4 aciertos**: el estado queda en **otorgado** y las solicitudes extra se suman solas a la cuenta.
- **5 o 6 aciertos**: queda **por verificar**. Escríbele al participante a su correo y pídele una foto de su boleto oficial de ese concurso con esos números. Si todo coincide, cambia el estado a **otorgado**. Si no, ponle **rechazado** y escribe el motivo en *notas*.
- Si escribiste mal un resultado: corrige la fila en **sorteos**, cambia a **cancelado** las gratificaciones que salieron por error y vuelve a pulsar **Revisar ganadores**.

### 9.5 Cambiar los premios o las gratis

En **Code.gs**, al principio:
- `var FREE = 3;` solicitudes gratis por participante.
- `var FREE_PER_REQUEST = 1;` combinaciones por solicitud gratis (si lo cambias, cámbialo también en **index.html**: busca `FREE_PER_REQUEST=1`).
- `var PREMIOS = {...}` cuántas solicitudes extra da cada número de aciertos y cuáles piden foto del boleto.

Los premios son solicitudes gratis de NUMAX, no dinero. Si algún día quieres regalar dinero o productos, consúltalo antes con un abogado: las promociones con premios tienen reglas en México.

## Paso 10. Versión 1.4.0: bolsa al entrar, Revancha y Revanchita

Esta versión agrega:
- La **bolsa del próximo sorteo** (Melate, Revancha y Revanchita) arriba de la app, en cuanto alguien entra.
- Las pestañas **sorteos_revancha** y **sorteos_revanchita** para el historial de esos dos sorteos.

### 10.1 Pegar el programa nuevo

1. En Apps Script abre **Code.gs**, selecciona todo (Ctrl+A) y bórralo.
2. Abre **Code.gs.txt**, copia todo y pégalo. Guarda (disquete).
3. Elige la función **setup** y pulsa **Ejecutar**. Crea las pestañas **bolsa**, **sorteos_revancha** y **sorteos_revanchita**. No borra nada.
4. Publica: **Implementar → Gestionar implementaciones → lápiz → Versión: Nueva versión → Implementar**. La URL no cambia.
5. Abre tu URL `/exec`: debe decir `"version":"1.4.0"`.

### 10.2 Escribir la bolsa (después de cada sorteo)

La pestaña **bolsa** ya trae tres filas. Solo cambias monto, concurso y fecha:

| juego | monto_mxn | concurso | fecha_sorteo |
|---|---|---|---|
| Melate | 32800000 | 4303 | 11/12/2026 |
| Revancha | 23100000 | 4303 | 11/12/2026 |
| Revanchita | 219500000 | 4303 | 11/12/2026 |

- El monto puede ir completo (32800000) o en millones (32.8).
- **concurso** y **fecha_sorteo** son los del **próximo** sorteo. Copia los montos de la página oficial de la Lotería Nacional (Melate → Resultados).
- Si la fecha ya pasó, la app esconde los montos y manda a la página oficial, para no mostrar una bolsa vieja.

### 10.3 Resultados de Revancha y Revanchita

Igual que en el 9.2, pero en las pestañas **sorteos_revancha** y **sorteos_revanchita** (sin columna de adicional). Con 50 sorteos o más, en la app se activa el selector **Sorteo: Revancha / Revanchita** del historial y la estadística.

Los premios de NUMAX (Paso 9) siguen contando solo los aciertos del Melate.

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
