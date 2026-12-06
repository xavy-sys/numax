# Panel de usuarios de NUMAX: cómo activarlo

El panel te muestra, casi en tiempo real (se actualiza cada 30 segundos):

- Quién está usando la app en este momento.
- Quiénes entraron y **no** eligieron números, y hasta dónde llegaron.
- Cuánto tiempo se queda la gente.
- Qué hicieron en su primera visita las personas que regresan (pistas de qué los hace volver).
- De dónde llegan (Facebook, WhatsApp, directo…), en qué aparato y a qué hora.
- Las cuentas que se registraron y nunca han pedido combinaciones (con botón para descargar la lista).

Son 4 pasos. Hazlos en orden.

## Paso 1. Agregar el archivo Panel.gs a tu Apps Script

1. Abre tu hoja de Google de NUMAX.
2. Menú **Extensiones → Apps Script**.
3. A la izquierda, junto a la palabra **Archivos**, pulsa el **+** y elige **Secuencia de comandos**.
4. Escribe el nombre `Panel` y pulsa Enter. (Debe quedar **debajo** de `Código.gs` en la lista.)
5. Borra lo que trae el archivo nuevo y pega **todo** el contenido de `Panel.gs.txt`.
6. Pulsa el ícono de guardar (el disquete).

No cambies nada en `Código.gs`.

## Paso 2. Decir qué correo puede ver el panel

1. En Apps Script, a la izquierda, pulsa el engrane **Configuración del proyecto**.
2. Baja hasta **Propiedades de la secuencia de comandos** y pulsa **Agregar propiedad**.
3. En *Propiedad* escribe `ADMINS` y en *Valor* tu correo (el mismo con el que tienes cuenta en NUMAX). Si son varios, sepáralos con comas.
4. Pulsa **Guardar propiedades de la secuencia de comandos**.

Si todavía no tienes cuenta en NUMAX con ese correo, créala en la app primero.

## Paso 3. Probar y publicar la nueva versión

1. Regresa al editor (ícono `< >`), abre `Panel.gs`, arriba elige la función **probarPanel** y pulsa **Ejecutar**.
   Abajo debe decir: *Panel listo. Pestaña "actividad"…* En tu hoja aparece la pestaña nueva **actividad**.
2. Pulsa **Implementar → Gestionar implementaciones**, luego el lápiz ✏️, en *Versión* elige **Nueva versión** y pulsa **Implementar**.
   La dirección /exec **no cambia**, así que no tienes que tocar index.html por eso.

## Paso 4. Subir los archivos al sitio (GitHub)

Sube a tu repositorio `numax` (o acepta la solicitud de cambios que te preparé):

- `index.html` (la app ahora anota visitas, pantallas y tiempo de uso).
- `panel.html` (archivo nuevo: el panel).

Cuando GitHub publique (1 o 2 minutos), abre **https://numax.jvsys.com.mx/panel.html**, entra con tu correo y contraseña de NUMAX, y listo.
Si alguien más intenta entrar con su cuenta verá: *Este correo no tiene permiso para ver el panel.*

## Para medir tus anuncios

Agrega al final del enlace que pongas en cada anuncio `?utm_source=` y un nombre. Ejemplos:

- `https://numax.jvsys.com.mx/?utm_source=facebook`
- `https://numax.jvsys.com.mx/?utm_source=whatsapp`

Así el panel te dice cuánta gente llegó por cada uno y cuántos regresaron.

## Qué se guarda y qué no

- En la pestaña **actividad**: fecha, un número al azar por navegador, el correo solo si la persona ya entró con su cuenta, qué hizo (pantalla, pidió números, tiempo), tipo de aparato y de dónde llegó.
- **No** se guardan direcciones IP, ubicación ni contraseñas. El aviso de privacidad de la app ya lo explica.
- Con mucho tráfico la hoja crece. El panel lee solo las últimas 40,000 filas. Si un día pesa demasiado, puedes borrar filas viejas de la pestaña actividad sin afectar cuentas ni pedidos.
