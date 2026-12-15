// =============================================================================
// NUMAX · Edge Function numax-pagos
// Cobra los paquetes de combinaciones NUMAX con NexoPay (pasarela de JVSys).
//
//   POST { accion: "cobrar",  folio }  -> crea (o reutiliza) el cobro y devuelve la liga de pago
//   POST { accion: "revisar", folio }  -> pregunta a NexoPay y marca el pedido como pagado
//   POST { accion: "revisar_todos" }   -> revisa los pedidos pendientes de la persona
//   POST { accion: "cotizar" }         -> precio del paquete + comisión = total redondo, para el desglose
//
// Solo cobra el SERVICIO de combinaciones NUMAX. No compra boletos de Melate.
//
// Secretos (Supabase > Edge Functions > Secrets). Nunca van en index.html:
//   NEXOPAY_API_KEY          nxp_test_... (pruebas) o nxp_live_... (real)
//   NEXOPAY_MERCHANT_ID      opcional, por omisión mer_jvsys
//   NEXOPAY_API_URL          opcional, por omisión la API de NexoPay de JVSys
//   NEXOPAY_PRUEBA_CORREOS   con llave de pruebas, solo estos correos (separados por coma)
//                            y los admin de NUMAX pueden pagar. Así nadie obtiene
//                            combinaciones con tarjetas de prueba en el sitio público.
//   NUMAX_SITIOS             opcional, orígenes permitidos (por omisión numax.jvsys.com.mx)
// La llave nunca se devuelve ni se escribe en los registros.
// =============================================================================

import postgres from "npm:postgres@3.4.5";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 3 });

const NEXOPAY_URL = (Deno.env.get("NEXOPAY_API_URL") || "https://hqxzqrlehdhnkbtnqfnb.supabase.co/functions/v1/nexopay").replace(/\/+$/, "");
const MERCHANT = Deno.env.get("NEXOPAY_MERCHANT_ID") || "mer_jvsys";
const SITES = (Deno.env.get("NUMAX_SITIOS") || "https://numax.jvsys.com.mx").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);
const TESTERS = (Deno.env.get("NEXOPAY_PRUEBA_CORREOS") || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const PAY_RE = /^pay_[0-9a-f]{32}$/;

const key = () => Deno.env.get("NEXOPAY_API_KEY") || "";
const configured = () => /^nxp_(test|live)_[0-9a-f]{64}$/.test(key());
const isTest = () => key().startsWith("nxp_test_");

// ---------- utilidades ----------
function cors(origin: string | null): Record<string, string> {
  const allow = origin && SITES.includes(origin) ? origin : SITES[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
const ok = (h: Record<string, string>, body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { ...h, "Content-Type": "application/json; charset=utf-8" } });
const fallo = (h: Record<string, string>, error: string, code = "") => ok(h, { ok: false, error, code });

class NexoError extends Error {
  constructor(readonly code: string, msg: string, readonly status = 0) { super(msg); }
}

const fromMinor = (m: { minor_units: string }) => Number(m.minor_units) / 100;

async function nexo(method: string, path: string, body?: unknown, idem?: string): Promise<any> {
  const headers: Record<string, string> = { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" };
  if (idem) headers["Idempotency-Key"] = idem;
  let res: Response;
  try {
    res = await fetch(NEXOPAY_URL + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
  } catch (_e) {
    throw new NexoError("network", "Sin conexión con NexoPay");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    const e = data?.error ?? {};
    throw new NexoError(String(e.code || "http_" + res.status), String(e.message || "HTTP " + res.status), res.status);
  }
  return data;
}

async function quoteMinor(merchantMinor: number): Promise<number> {
  const q = await nexo("POST", "/v1/quotes", { merchant_id: MERCHANT, merchant_amount: { minor_units: String(merchantMinor), currency: "MXN" } });
  return Number(q.customer_total.minor_units);
}

// Busca (búsqueda binaria) el mayor monto para NUMAX cuyo total para el cliente no pase de
// totalMinor. La cotización de NexoPay crece con el monto. Unas 12 consultas como máximo.
async function merchantForCustomerTotal(totalMinor: number): Promise<number> {
  let lo = 1000, hi = totalMinor; // NexoPay cobra mínimo $10
  if ((await quoteMinor(lo)) > totalMinor) throw new NexoError("amount_out_of_range", "El precio es muy bajo para cobrar con NexoPay");
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if ((await quoteMinor(mid)) <= totalMinor) lo = mid; else hi = mid - 1;
  }
  return lo;
}

// El cliente paga la comisión: total = precio + comisión, redondeado hacia arriba a pesos cerrados.
// Busca el monto para NUMAX cuyo total para el cliente sea ese número redondo.
const cache = new Map<number, { at: number; merchant: number; total: number }>();
async function roundQuote(precioMinor: number): Promise<{ merchant: number; total: number }> {
  const c = cache.get(precioMinor);
  if (c && Date.now() - c.at < 10 * 60 * 1000) return c;
  let target = Math.ceil((await quoteMinor(precioMinor)) / 100) * 100;
  for (let tries = 0; tries < 3; tries++, target += 100) {
    const m = await merchantForCustomerTotal(target);
    const t = await quoteMinor(m);
    if (m >= precioMinor && t % 100 === 0) {
      const r = { at: Date.now(), merchant: m, total: t };
      cache.set(precioMinor, r);
      return r;
    }
  }
  throw new NexoError("no_round_total", "No se encontró un total redondo");
}

async function currentUser(req: Request): Promise<{ id: string; email: string } | null> {
  const auth = req.headers.get("Authorization") || "";
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
    headers: { Authorization: auth, apikey: Deno.env.get("SUPABASE_ANON_KEY") || "" },
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const u = await res.json().catch(() => null);
  return u?.id ? { id: String(u.id), email: String(u.email || "") } : null;
}

// ---------- confirmar un cobro ----------
// Marca pagado solo si el cobro es el que guardamos y NUMAX recibe el monto esperado.
async function confirm(p: any): Promise<string> {
  if (p.estado !== "pendiente de pago") return p.estado;
  if (!p.referencia_pago || !PAY_RE.test(p.referencia_pago)) return p.estado;
  // Un cobro hecho con la llave de prueba no existe para la llave real (y al revés):
  // lo tratamos como vencido para que "Pagar ahora" genere un cobro nuevo.
  if (!!p.pago_prueba !== isTest()) return "vencido";
  const pay = await nexo("GET", `/v1/payments/${p.referencia_pago}`);
  const expected = Number(p.pago_monto_comercio);
  if (pay.status === "succeeded") {
    if (pay.payment_id !== p.referencia_pago || Math.abs(fromMinor(pay.merchant_amount) - expected) > 0.005) {
      await sql`insert into numax.eventos (user_id, tipo, detalle) values (${p.user_id}, 'pago_no_coincide', ${p.folio + " " + pay.payment_id})`.catch(() => {});
      return p.estado;
    }
    const paidAt = pay.paid_at || new Date().toISOString();
    const upd = await sql`
      update numax.pedidos set estado = 'pagado', pagado_en = ${paidAt}::timestamptz,
             metodo_pago = ${pay.environment === "test" ? "NexoPay prueba" : "NexoPay"}
       where folio = ${p.folio} and estado = 'pendiente de pago' and referencia_pago = ${p.referencia_pago}
       returning folio`;
    if (upd.length) await sql`insert into numax.eventos (user_id, tipo, detalle) values (${p.user_id}, 'pago', ${p.folio})`.catch(() => {});
    return "pagado";
  }
  if (pay.status === "expired" || pay.status === "failed") return "vencido";
  return p.estado;
}

// ---------- servidor ----------
Deno.serve(async (req) => {
  const h = cors(req.headers.get("Origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return fallo(h, "Método no permitido.");

  const user = await currentUser(req);
  if (!user) return fallo(h, "Tu sesión terminó. Vuelve a entrar.", "session");

  let body: any = {};
  try { body = await req.json(); } catch { /* cuerpo vacío */ }
  const accion = String(body.accion || "");
  const folio = String(body.folio || "").slice(0, 40);

  if (!configured()) return fallo(h, "El pago en línea se activa muy pronto. Tu pedido quedó guardado con su folio.", "no_disponible");

  if (accion === "cotizar") {
    try {
      const [aj] = await sql`select precio_paquete, comision_cliente from numax.ajustes`;
      const precioMinor = Math.round(Number(aj.precio_paquete) * 100);
      const total = aj.comision_cliente ? (await roundQuote(precioMinor)).total : precioMinor;
      return ok(h, { ok: true, precio: precioMinor / 100, comision: (total - precioMinor) / 100, total: total / 100, cliente_paga_comision: !!aj.comision_cliente });
    } catch (err) {
      console.error("numax-pagos cotizar", (err as NexoError).code || "", (err as Error).message);
      return fallo(h, "No pudimos calcular la comisión en este momento.", "nexopay");
    }
  }

  try {
    if (accion === "revisar_todos") {
      const rows = await sql`select * from numax.pedidos where user_id = ${user.id} and estado = 'pendiente de pago'
                              and referencia_pago is not null and creado_en > now() - interval '15 days' order by creado_en desc limit 10`;
      const pagados: string[] = [];
      for (const p of rows) { try { if ((await confirm(p)) === "pagado") pagados.push(p.folio); } catch (e) { console.error("numax-pagos revisar_todos", p.folio, (e as Error).message); } }
      return ok(h, { ok: true, pagados });
    }

    const [p] = await sql`select * from numax.pedidos where folio = ${folio} and user_id = ${user.id}`;
    if (!p) return fallo(h, "No encontré ese pedido.");

    if (accion === "revisar") {
      const estado = await confirm(p);
      return ok(h, { ok: true, folio, estado: estado === "vencido" ? "pendiente de pago" : estado, vencido: estado === "vencido" });
    }

    if (accion !== "cobrar") return fallo(h, "Acción no válida.");
    if (p.estado !== "pendiente de pago") return ok(h, { ok: true, folio, estado: p.estado });

    // Con la llave de PRUEBA solo pagan los correos de prueba y los admin.
    if (isTest()) {
      const [perf] = await sql`select es_admin from numax.perfiles where id = ${user.id}`;
      if (!(perf?.es_admin || TESTERS.includes(user.email.toLowerCase()))) {
        return fallo(h, "El pago en línea se activa muy pronto. Tu pedido quedó guardado con su folio y te avisaremos para pagarlo.", "no_disponible");
      }
    }

    // ¿Ya tiene un cobro vigente? Primero revisamos si ya se pagó o venció.
    if (p.referencia_pago) {
      const estado = await confirm(p);
      if (estado === "pagado") return ok(h, { ok: true, folio, estado: "pagado" });
      const vigente = estado !== "vencido" && p.pago_url && (!p.pago_vence || new Date(p.pago_vence).getTime() > Date.now() + 5 * 60 * 1000);
      if (vigente) return ok(h, { ok: true, folio, estado: p.estado, pay_url: p.pago_url, total: Number(p.pago_total_cliente), precio: Number(p.total_mxn),
                                  comision: Math.round((Number(p.pago_total_cliente) - Number(p.total_mxn)) * 100) / 100 });
    }

    // Nuevo cobro.
    const [aj] = await sql`select precio_paquete, comision_cliente from numax.ajustes`;
    const precio = Number(p.total_mxn);
    const merchantMinor = aj.comision_cliente ? (await roundQuote(Math.round(precio * 100))).merchant : await merchantForCustomerTotal(Math.round(precio * 100));
    const intento = Number(p.pago_intento) + 1;
    const reference = intento === 1 ? p.folio : `${p.folio}-${intento}`;
    const origin = req.headers.get("Origin");
    const site = origin && SITES.includes(origin) ? origin : SITES[0];
    const returnUrl = `${site}/?folio=${encodeURIComponent(p.folio)}&pago=nexopay`;
    const vence = new Date(Date.now() + 48 * 3600 * 1000);

    const pay = await nexo("POST", "/v1/payments", {
      merchant_id: MERCHANT,
      app_reference: reference,
      merchant_amount: { minor_units: String(merchantMinor), currency: "MXN" },
      description: `NUMAX - ${p.producto} de combinaciones sugeridas (no es boleto de Melate)`.slice(0, 120),
      customer: { customer_id: user.id, email: user.email },
      return_url: returnUrl.startsWith("https://") ? returnUrl : null,
      expires_at: vence.toISOString().replace(/\.\d{3}Z$/, "Z"),
      metadata: { folio: p.folio, app: "numax" },
    }, reference);

    if (!PAY_RE.test(String(pay.payment_id)) || !String(pay.checkout_url || "").startsWith("https://")) {
      throw new NexoError("bad_response", "NexoPay no devolvió la liga de pago");
    }
    const totalCliente = fromMinor(pay.customer_total);
    await sql`
      update numax.pedidos set referencia_pago = ${pay.payment_id}, pago_url = ${String(pay.checkout_url).slice(0, 500)},
             pago_prueba = ${pay.environment === "test"}, pago_total_cliente = ${totalCliente},
             pago_monto_comercio = ${fromMinor(pay.merchant_amount)}, pago_intento = ${intento}, pago_vence = ${vence.toISOString()}::timestamptz
       where folio = ${p.folio} and estado = 'pendiente de pago'`;
    await sql`insert into numax.eventos (user_id, tipo, detalle) values (${user.id}, 'cobro', ${p.folio + " " + pay.payment_id})`.catch(() => {});
    return ok(h, { ok: true, folio, estado: "pendiente de pago", pay_url: pay.checkout_url, total: totalCliente, precio,
                   comision: Math.round((totalCliente - precio) * 100) / 100, prueba: pay.environment === "test" });
  } catch (err) {
    const e = err as NexoError;
    console.error("numax-pagos", accion, folio, e.code || "", e.status || "", e.message);
    return fallo(h, "No pudimos conectar con NexoPay en este momento. Tu pedido sigue guardado; intenta de nuevo en unos minutos.", "nexopay");
  }
});
