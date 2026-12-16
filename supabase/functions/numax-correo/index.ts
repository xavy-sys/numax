// NUMAX · Envía a la persona (solo a su propio correo) el resumen de una jugada.
// Usa Resend (https://resend.com). Secretos en Supabase > Edge Functions > Secrets:
//   RESEND_API_KEY   llave de Resend (empieza con re_)
//   NUMAX_MAIL_FROM  remitente verificado, p. ej. "NUMAX <jugadas@jvsys.com.mx>"
// Sin RESEND_API_KEY responde { ok:false, code:'no_mail' } y la app ofrece abrir el correo del teléfono.
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGINS = ["https://numax.jvsys.com.mx", "http://localhost:8000"];
const PRECIO: Record<string, number> = { melate: 15, revancha: 10, revanchita: 5 };
const NOMBRE: Record<string, string> = { melate: "Melate", revancha: "Revancha", revanchita: "Revanchita" };

function cors(req: Request) {
  const o = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
  };
}
const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const pad = (n: number) => String(n).padStart(2, "0");

Deno.serve(async (req) => {
  const h = cors(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  const out = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: h });
  try {
    const { folio } = await req.json().catch(() => ({}));
    if (!folio || typeof folio !== "string" || folio.length > 40) return out({ ok: false, error: "Falta el folio." }, 400);
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
    });
    const { data, error } = await sb.rpc("numax_mis_jugadas", { p_folio: folio });
    if (error || !data?.ok) return out({ ok: false, error: data?.error || "Tu sesión terminó. Vuelve a entrar." }, 401);
    const j = data.jugadas?.[0];
    if (!j) return out({ ok: false, error: "No encontré esa jugada en tu cuenta." }, 404);
    const combos: number[][] = j.combinaciones || [];
    if (!combos.length) return out({ ok: false, error: "Esta jugada todavía no tiene combinaciones (pago pendiente)." });

    const key = Deno.env.get("RESEND_API_KEY");
    if (!key) return out({ ok: false, code: "no_mail", error: "El envío de correos aún no está activado." });

    const sorteos: string[] = j.sorteos || ["melate"];
    const cada = sorteos.reduce((a, s) => a + (PRECIO[s] || 0), 0);
    const total = cada * combos.length;
    const juegos = sorteos.map((s) => NOMBRE[s]).join(" + ");
    const lineas = combos.map((c, i) => "ABCDEFGHIJ"[i] + ") " + c.map(pad).join(" "));
    const nombre = String(data.user?.nombre || "").split(" ")[0];
    const text = `Hola ${nombre}:\n\nTu jugada NUMAX, folio ${j.folio}\nSorteo: ${juegos}, ${j.sorteo_fecha} a las 21:00\n\n${lineas.join("\n")}\n\n` +
      `En el expendio: marca tus 6 números en el boleto de Melate${sorteos.length > 1 ? " y la casilla " + sorteos.slice(1).map((s) => NOMBRE[s]).join(" y ") : ""}. ` +
      `Total aproximado: $${total} (${combos.length} × $${cada}).\n\nDespués del sorteo, en Mi cuenta verás tus aciertos: https://numax.jvsys.com.mx/#cuenta\n\n` +
      `Esto no es un boleto oficial. NUMAX es un servicio de JVSys sin afiliación con la Lotería Nacional. Ninguna combinación aumenta la probabilidad de ganar (1 en 32,468,436). Juega con responsabilidad. +18`;
    const balls = (c: number[]) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${c.map((n) => `<td width="32" height="32" align="center" valign="middle" bgcolor="#111827" style="width:32px;height:32px;min-width:32px;border-radius:16px;background:#111827;color:#E8C77E;font-family:Arial,sans-serif;font-size:14px;font-weight:bold;line-height:32px;text-align:center;vertical-align:middle;mso-line-height-rule:exactly">${pad(n)}</td><td width="4" style="width:4px;font-size:0;line-height:0">&nbsp;</td>`).join("")}</tr></table>`;
    const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#111827">
<div style="background:#111827;color:#C49A45;padding:14px 18px;border-radius:10px 10px 0 0"><b style="font-size:20px">NUMAX</b><br><span style="font-size:11px;color:#E8C77E">INTELIGENCIA PARA TU SUERTE</span></div>
<div style="border:1px solid #e5e7eb;border-top:0;padding:18px;border-radius:0 0 10px 10px">
<p>Hola ${esc(nombre)}, esta es tu jugada.</p>
<p style="margin:0">Folio <b style="font-family:monospace">${esc(j.folio)}</b><br>Sorteo: <b>${esc(juegos)}</b>, ${esc(j.sorteo_fecha)} a las 21:00</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0">${combos.map((c, i) => `<tr><td valign="middle" style="color:#6b7280;padding:0 8px 6px 0;font-family:Arial,sans-serif">${"ABCDEFGHIJ"[i]}</td><td style="padding:0 0 6px 0">${balls(c)}</td></tr>`).join("")}</table>
<p>En el expendio: marca tus 6 números en el boleto de Melate${sorteos.length > 1 ? " y la casilla <b>" + sorteos.slice(1).map((s) => NOMBRE[s]).join("</b> y <b>") + "</b>" : ""}. Total aproximado: <b>$${total}</b> (${combos.length} × $${cada}).</p>
<p><a href="https://numax.jvsys.com.mx/#cuenta" style="background:#C49A45;color:#111827;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Ver mis aciertos después del sorteo</a></p>
<p style="font-size:11px;color:#6b7280">Esto no es un boleto oficial. NUMAX es un servicio de JVSys sin afiliación con la Lotería Nacional. Ninguna combinación aumenta la probabilidad de ganar (1 en 32,468,436). Juega con responsabilidad. Solo mayores de 18 años.</p>
</div></div>`;

    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: Deno.env.get("NUMAX_MAIL_FROM") || "NUMAX <onboarding@resend.dev>",
        to: [data.user.correo],
        subject: `Tu jugada NUMAX ${j.folio} · ${juegos} ${j.sorteo_fecha}`,
        text, html,
      }),
    });
    if (!r.ok) { console.error("resend", r.status, await r.text()); return out({ ok: false, error: "No se pudo enviar el correo. Intenta más tarde." }); }
    return out({ ok: true, correo: data.user.correo });
  } catch (e) {
    console.error(e);
    return out({ ok: false, error: "No se pudo enviar el correo. Intenta más tarde." }, 500);
  }
});
