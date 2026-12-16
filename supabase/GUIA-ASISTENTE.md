# Asistente NUMAX (ayuda por chat con IA)

Botón **"¿Dudas? Pregúntale a NUMAX"** (en celular: **Ayuda**), abajo a la izquierda en todas las pantallas.
Solo explica cómo usar la app. No elige números, no promete más probabilidad, no ve cuentas ni pagos.

## Cómo funciona
- La ventana de chat está en `index.html` (al final). Llama a la función `numax-ayuda` de Supabase.
- `numax-ayuda` pregunta a Claude (API de Anthropic) con una guía fija de la app + datos del día
  (bolsas y Premios NUMAX de la base). Lo que sabe el asistente está en la constante `GUIA` de
  `supabase/functions/numax-ayuda/index.ts`: si cambian precios, pestañas o reglas, cambiarlo ahí.
- **Sin llave o si falla**, la ventana responde sola con respuestas guardadas (lista `FAQ` en index.html).
  Así nunca deja a nadie sin respuesta.
- Topes para cuidar el gasto: 25 preguntas por persona al día y 1,500 en total al día.
  Solo se guarda el conteo (tabla `numax.ia_uso`), nunca el texto de las preguntas.

## Activar la IA (una sola vez)
1. Entra a https://console.anthropic.com con tu cuenta (o crea una), agrega saldo en **Billing**
   y crea una llave en **API keys** (empieza con `sk-ant-`).
2. Supabase > proyecto NUMAX > **Edge Functions > Secrets** > agrega `ANTHROPIC_API_KEY` con esa llave.
3. Listo: el chat empieza a usar la IA al instante, sin publicar nada nuevo.

## Ajustes opcionales (mismos Secrets)
| Secreto | Para qué | Por omisión |
|---|---|---|
| `NUMAX_IA_MODELO` | modelo de Claude (`claude-haiku-5-5` es el más barato) | `claude-opus-5-5` |
| `NUMAX_IA_POR_PERSONA` | preguntas por persona al día | 25 |
| `NUMAX_IA_TOPE_DIA` | preguntas en total al día | 1500 |
| `NUMAX_SOPORTE` | cómo contactar a una persona (ej. "WhatsApp 55 1234 5678") | redes sociales de NUMAX |

Para apagar la IA sin tocar la app: borra el secreto `ANTHROPIC_API_KEY` (quedan las respuestas guardadas).
