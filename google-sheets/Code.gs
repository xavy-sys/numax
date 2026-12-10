/**
 * NUMAX · Registro de usuarios y pedidos en Google Sheets (sin costo)
 * JVSys · versión 1.4.0 · diciembre 2026
 *
 * Cómo funciona:
 *   - La app NUMAX (numax.jvsys.com.mx) manda los datos a este programa.
 *   - Este programa los guarda en las hojas "usuarios", "pedidos" y "eventos".
 *   - Modelo: 3 solicitudes gratis por participante (cada una entrega 1 combinación);
 *     después, paquetes de 5 combinaciones.
 *   - Gratificaciones: si una combinación entregada por NUMAX acierta 3 o más números
 *     en un sorteo real, el participante gana solicitudes gratis extra (ver PREMIOS).
 *     Los resultados reales se escriben en la pestaña "sorteos" y se revisan desde el
 *     menú NUMAX → Revisar ganadores.
 *   - Bolsa del próximo sorteo: escribe los montos de Melate, Revancha y Revanchita
 *     en la pestaña "bolsa" después de cada sorteo. La app la muestra al entrar.
 *   - Revancha y Revanchita: sus resultados van en las pestañas "sorteos_revancha" y
 *     "sorteos_revanchita" (mismo formato que "sorteos"); la app los usa en su historial.
 *   - Las contraseñas NUNCA se guardan: solo una huella (hash) con sal.
 *   - El precio lo calcula este programa, no la página, para que nadie lo altere.
 *   - Cobro con Mercado Pago (Checkout Pro). La llave secreta (Access Token) se
 *     guarda en Propiedades del script con el nombre MP_ACCESS_TOKEN, nunca aquí
 *     ni en index.html. Sin esa llave, los pedidos quedan "pendiente de pago" y
 *     tú los marcas a mano como antes.
 *   - Acceso ilimitado (sin cobro) para los correos que pongas en Propiedades
 *     del script con el nombre ILIMITADOS, separados por comas. Así los correos
 *     no quedan escritos en el código público.
 *
 * Instalación: ver GUIA.md. Primero ejecuta la función setup() una vez.
 * Para pasar a Supabase después: exporta cada hoja a CSV; las columnas ya
 * tienen nombres de tabla listos para importar.
 */

var VERSION = '1.4.0';
var FREE = 3;              // solicitudes gratis por participante
var FREE_PER_REQUEST = 1;  // combinaciones que entrega cada solicitud gratis (cámbialo aquí y en index.html)
var PACK = 5;           // combinaciones por paquete pagado
var PACK_PRICE = 29;    // MXN por paquete (SUPUESTO: cámbialo aquí y en index.html)
var N = 56, K = 6;
var SESSION_DAYS = 30;
var HASH_ROUNDS = 300;
var SITE_URL = 'https://numax.jvsys.com.mx/';   // a donde regresa el cliente después de pagar
var MP_API = 'https://api.mercadopago.com';

// Gratificaciones por aciertos reales (SUPUESTO: ajústalo a tu gusto).
//   solicitudes: solicitudes gratis extra que se suman a la cuenta.
//   verificar: true = queda "por verificar" y tú lo cambias a "otorgado" después de
//              ver la foto del boleto oficial; false = se otorga solo.
var PREMIOS = {
  3: { solicitudes: 1,  verificar: false, texto: '1 solicitud gratis extra' },
  4: { solicitudes: 5,  verificar: false, texto: '5 solicitudes gratis extra' },
  5: { solicitudes: 20, verificar: true,  texto: '20 solicitudes gratis extra (con foto del boleto)' },
  6: { solicitudes: 50, verificar: true,  texto: '50 solicitudes gratis extra y reconocimiento especial (con foto del boleto)' }
};

// Correos con uso ilimitado: se leen de Propiedades del script (ILIMITADOS), sin importar mayúsculas.
function isUnlimited(correo) {
  var list = String(PropertiesService.getScriptProperties().getProperty('ILIMITADOS') || '').toLowerCase().split(/[\s,;]+/);
  return !!correo && list.indexOf(String(correo).trim().toLowerCase()) >= 0;
}

var SHEETS = {
  usuarios: ['id', 'fecha_registro', 'nombre', 'correo', 'fecha_nacimiento', 'acepta_privacidad',
             'acepta_mensajes', 'limite_mensual', 'gratis_usadas', 'ultimo_ingreso', 'ingresos', 'sal', 'huella'],
  pedidos:  ['folio', 'fecha', 'correo', 'nombre', 'producto', 'metodo', 'combinaciones',
             'num_combinaciones', 'total_mxn', 'estado', 'metodo_pago', 'notas'],
  eventos:  ['fecha', 'correo', 'tipo', 'detalle'],
  sorteos:  ['concurso', 'fecha', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'adicional'],
  sorteos_revancha:   ['concurso', 'fecha', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'],
  sorteos_revanchita: ['concurso', 'fecha', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'],
  bolsa:    ['juego', 'monto_mxn', 'concurso', 'fecha_sorteo'],
  gratificaciones: ['id', 'fecha', 'correo', 'nombre', 'folio', 'concurso', 'fecha_sorteo', 'combinacion',
                    'aciertos', 'premio', 'solicitudes_extra', 'estado', 'notas']
};

/* ---------- Instalación (ejecutar una vez desde el editor) ---------- */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.appendRow(SHEETS[name]);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, SHEETS[name].length).setFontWeight('bold');
    }
  });
  // Ocultar columnas sensibles de la vista normal
  var us = ss.getSheetByName('usuarios');
  us.hideColumns(SHEETS.usuarios.indexOf('sal') + 1, 2);
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SECRET')) props.setProperty('SECRET', Utilities.getUuid() + Utilities.getUuid());
  // Las fechas de "sorteos" se guardan como texto (dd/mm/aaaa) para que no se confundan día y mes.
  ['sorteos', 'sorteos_revancha', 'sorteos_revanchita'].forEach(function (n) { ss.getSheetByName(n).getRange('B:B').setNumberFormat('@'); });
  // Pestaña "bolsa": una fila por juego. Tú solo cambias monto, concurso y fecha después de cada sorteo.
  var bo = ss.getSheetByName('bolsa');
  bo.getRange('D:D').setNumberFormat('@');
  if (bo.getLastRow() < 2) {
    bo.getRange(2, 1, 3, 4).setValues([['Melate', '', '', ''], ['Revancha', '', '', ''], ['Revanchita', '', '', '']]);
    bo.getRange('B2:B4').setNumberFormat('$#,##0');
  }
  var def = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);
  Logger.log('Listo: pestañas preparadas.');
  return 'Listo';
}

/* ---------- Entrada de la app ---------- */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var req = JSON.parse(e && e.postData && e.postData.contents ? e.postData.contents : '{}');
    // Aviso automático de Mercado Pago (webhook): no trae "action" de la app.
    if (e && e.parameter && e.parameter.mp === '1') return out(mpWebhook(e.parameter, req));
    var fn = ACTIONS[req.action];
    if (!fn) return out({ ok: false, error: 'Acción desconocida.' });
    return out(fn(req.data || {}, req.token || ''));
  } catch (err) {
    console.error(err);
    return out({ ok: false, error: 'No pudimos guardar tu información. Intenta de nuevo en un momento.' });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function doGet() {
  return out({ ok: true, servicio: 'NUMAX', version: VERSION, cobro: mpToken() ? 'Mercado Pago' : 'manual' });
}

// Juego → pestaña de resultados. Revancha y Revanchita se juegan con la misma combinación del Melate,
// pero tienen su propio sorteo (otros 6 números, sin adicional) y su propia bolsa.
var JUEGOS = { melate: 'sorteos', revancha: 'sorteos_revancha', revanchita: 'sorteos_revanchita' };

var ACTIONS = {
  // Bolsa del próximo sorteo (la lee la app al entrar). No necesita sesión.
  bolsa: function () {
    var sh = sheet('bolsa');
    if (!sh || sh.getLastRow() < 2) return { ok: true, bolsa: null };
    var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), res = {}, concurso = '', fecha = '';
    sh.getDataRange().getValues().slice(1).forEach(function (r) {
      var j = String(r[0] || '').trim().toLowerCase();
      if (!JUEGOS[j]) return;
      var m = montoMXN(r[1]); if (m) res[j] = m;
      if (!concurso && parseInt(r[2], 10) > 0) concurso = parseInt(r[2], 10);
      var ymd = drawYMD(r[3], tz);
      if (!fecha && ymd) fecha = ('0' + ymd[2]).slice(-2) + '/' + ('0' + ymd[1]).slice(-2) + '/' + ymd[0];
    });
    if (!res.melate && !res.revancha && !res.revanchita) return { ok: true, bolsa: null };
    return { ok: true, bolsa: { melate: res.melate || 0, revancha: res.revancha || 0, revanchita: res.revanchita || 0, concurso: concurso, fecha: fecha } };
  },

  register: function (d) {
    var nombre = clean(d.nombre, 80), correo = clean(d.correo, 120).toLowerCase(), nac = clean(d.fecha_nacimiento, 10);
    if (!nombre) return fail('Escribe tu nombre.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) return fail('Escribe un correo válido.');
    if (String(d.password || '').length < 8) return fail('La contraseña necesita al menos 8 caracteres.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nac) || age(nac) < 18) return fail('NUMAX es solo para mayores de 18 años.');
    if (d.acepta_privacidad !== true) return fail('Necesitas aceptar el aviso de privacidad.');
    if (findUser(correo)) return fail('Ya existe una cuenta con ese correo. Usa "Entrar".');
    var sal = Utilities.getUuid(), now = new Date();
    var row = {
      id: 'U-' + now.getTime().toString(36).toUpperCase(), fecha_registro: now, nombre: nombre, correo: correo,
      fecha_nacimiento: "'" + nac, acepta_privacidad: 'sí', acepta_mensajes: d.acepta_mensajes === true ? 'sí' : 'no',
      limite_mensual: 300, gratis_usadas: 0, ultimo_ingreso: now, ingresos: 1, sal: sal, huella: hashPass(sal, d.password)
    };
    append('usuarios', row);
    log(correo, 'registro', '');
    return { ok: true, token: makeToken(correo), user: publicUser(row) };
  },

  login: function (d) {
    var correo = clean(d.correo, 120).toLowerCase(), u = findUser(correo);
    if (!u || hashPass(u.data.sal, d.password) !== u.data.huella) {
      log(correo, 'ingreso_fallido', '');
      return fail('El correo o la contraseña no coinciden.');
    }
    u.set('ultimo_ingreso', new Date());
    u.set('ingresos', (Number(u.data.ingresos) || 0) + 1);
    log(correo, 'ingreso', '');
    return { ok: true, token: makeToken(correo), user: publicUser(u.data) };
  },

  prefs: function (d, token) {
    var correo = checkToken(token); if (!correo) return fail('Tu sesión terminó. Vuelve a entrar.', 'session');
    var u = findUser(correo); if (!u) return fail('No encontré tu cuenta.', 'session');
    if (typeof d.acepta_mensajes === 'boolean') u.set('acepta_mensajes', d.acepta_mensajes ? 'sí' : 'no');
    if (d.limite_mensual !== undefined) {
      var lim = Math.max(0, Math.min(100000, Math.round(Number(d.limite_mensual) || 0)));
      u.set('limite_mensual', lim);
    }
    log(correo, 'preferencias', JSON.stringify(d).slice(0, 200));
    return { ok: true, user: publicUser(findUser(correo).data) };
  },

  free: function (d, token) {
    var correo = checkToken(token); if (!correo) return fail('Tu sesión terminó. Vuelve a entrar.', 'session');
    var u = findUser(correo); if (!u) return fail('No encontré tu cuenta.', 'session');
    var used = Number(u.data.gratis_usadas) || 0, left = freeLeftFor(correo, used);
    if (isUnlimited(correo)) {
      var vip = validCombos(d.combinaciones, 1, PACK);
      if (typeof vip === 'string') return fail(vip);
      var vfolio = newFolio('ILI');
      append('pedidos', { folio: vfolio, fecha: new Date(), correo: correo, nombre: u.data.nombre, producto: 'Ilimitado (' + vip.length + ')',
        metodo: clean(d.metodo, 20), combinaciones: fmtCombos(vip), num_combinaciones: vip.length, total_mxn: 0,
        estado: 'entregado', metodo_pago: 'ilimitado', notas: '' });
      log(correo, 'ilimitado', vfolio);
      return { ok: true, folio: vfolio, gratis_restantes: PACK, ilimitado: true };
    }
    if (left < 1) return fail('Ya usaste tus solicitudes gratis.');
    var combos = validCombos(d.combinaciones, 1, FREE_PER_REQUEST);
    if (typeof combos === 'string') return fail(combos);
    u.set('gratis_usadas', used + 1);   // cuenta solicitudes, no combinaciones
    var folio = newFolio('GRA');
    append('pedidos', { folio: folio, fecha: new Date(), correo: correo, nombre: u.data.nombre, producto: 'Solicitud gratis (' + combos.length + ')',
      metodo: clean(d.metodo, 20), combinaciones: fmtCombos(combos), num_combinaciones: combos.length, total_mxn: 0,
      estado: 'entregado', metodo_pago: 'gratis', notas: '' });
    log(correo, 'gratis', folio);
    return { ok: true, folio: folio, gratis_restantes: left - 1 };
  },

  order: function (d, token) {
    var correo = checkToken(token); if (!correo) return fail('Tu sesión terminó. Vuelve a entrar.', 'session');
    var u = findUser(correo); if (!u) return fail('No encontré tu cuenta.', 'session');
    var combos = validCombos(d.combinaciones, PACK, PACK);
    if (typeof combos === 'string') return fail(combos);
    var total = PACK_PRICE;
    var lim = Number(u.data.limite_mensual) || 0, spent = spentThisMonth(correo);
    if (lim && spent + total > lim) return fail('Este pedido pasa tu límite mensual de $' + lim + '. Llevas $' + spent + '.', 'limit');
    var folio = newFolio('NMX');
    append('pedidos', { folio: folio, fecha: new Date(), correo: correo, nombre: u.data.nombre, producto: 'Paquete de ' + PACK,
      metodo: clean(d.metodo, 20), combinaciones: fmtCombos(combos), num_combinaciones: combos.length, total_mxn: total,
      estado: 'pendiente de pago', metodo_pago: mpToken() ? 'Mercado Pago' : '', notas: '' });
    log(correo, 'pedido', folio);
    var res = { ok: true, folio: folio, total: total, estado: 'pendiente de pago' };
    if (mpToken()) {
      var link = mpPreference(folio, total, correo, u.data.nombre);
      if (link) res.pay_url = link;
      else res.aviso = 'Tu pedido quedó registrado, pero no pudimos abrir Mercado Pago. Intenta pagar desde Mi cuenta en unos minutos.';
    }
    return res;
  },

  // Botón "Pagar ahora" en Mi cuenta: crea un enlace de pago nuevo para un pedido pendiente.
  payLink: function (d, token) {
    var correo = checkToken(token); if (!correo) return fail('Tu sesión terminó. Vuelve a entrar.', 'session');
    var p = findOrder(clean(d.folio, 40));
    if (!p || p.data.correo !== correo) return fail('No encontré ese pedido.');
    if (p.data.estado !== 'pendiente de pago') return fail('Este pedido ya no está pendiente de pago.');
    if (!mpToken()) return fail('El pago en línea todavía no está activo. Escríbenos para pagar tu pedido.');
    if (mpSync(p)) return { ok: true, estado: 'pagado' };
    var link = mpPreference(p.data.folio, Number(p.data.total_mxn), correo, p.data.nombre);
    return link ? { ok: true, pay_url: link } : fail('No pudimos abrir Mercado Pago. Intenta de nuevo en unos minutos.');
  },

  // Al regresar de Mercado Pago: revisa con Mercado Pago si ese pedido ya se pagó.
  checkPay: function (d, token) {
    var correo = checkToken(token); if (!correo) return fail('Tu sesión terminó. Vuelve a entrar.', 'session');
    var p = findOrder(clean(d.folio, 40));
    if (!p || p.data.correo !== correo) return fail('No encontré ese pedido.');
    if (p.data.estado === 'pendiente de pago' && mpToken()) mpSync(p);
    return { ok: true, folio: p.data.folio, estado: p.data.estado };
  },

  myOrders: function (d, token) {
    var correo = checkToken(token); if (!correo) return fail('Tu sesión terminó. Vuelve a entrar.', 'session');
    if (mpToken()) {
      // Revisa con Mercado Pago hasta 3 pedidos pendientes recientes (por si el aviso automático no llegó).
      readAll('pedidos').filter(function (r) { return r.correo === correo && r.estado === 'pendiente de pago' && r.metodo_pago === 'Mercado Pago'; })
        .reverse().slice(0, 3).forEach(function (r) { var p = findOrder(r.folio); if (p) mpSync(p); });
    }
    var rows = readAll('pedidos').filter(function (r) { return r.correo === correo; }).reverse().slice(0, 50);
    var me = findUser(correo);
    return { ok: true, user: me ? publicUser(me.data) : undefined, pedidos: rows.map(function (r) {
      var visible = r.estado === 'pagado' || r.estado === 'entregado';
      return { folio: r.folio, fecha: r.fecha, producto: r.producto, total: r.total_mxn, estado: r.estado,
               combinaciones: visible ? r.combinaciones : '' };
    }) };
  },

  // Resultados reales registrados en la pestaña "sorteos" (información pública, sin sesión).
  draws: function (d) {
    var juego = JUEGOS[String(d.juego || 'melate').toLowerCase()] ? String(d.juego || 'melate').toLowerCase() : 'melate';
    return { ok: true, juego: juego, sorteos: readDraws(JUEGOS[juego]).map(function (x) { return { c: x.c, f: x.f, n: x.n, a: x.a }; }) };
  },

  // Apartado "Premios": gratificaciones del participante, reglas y último sorteo registrado.
  myRewards: function (d, token) {
    var correo = checkToken(token); if (!correo) return fail('Tu sesión terminó. Vuelve a entrar.', 'session');
    var list = readAll('gratificaciones').filter(function (r) { return r.correo === correo; }).reverse();
    var ds = readDraws(), last = ds.length ? ds[ds.length - 1] : null;
    var reglas = Object.keys(PREMIOS).map(function (k) { return { aciertos: Number(k), premio: PREMIOS[k].texto }; });
    return { ok: true, reglas: reglas, ultimo: last ? { c: last.c, f: last.f, n: last.n, a: last.a } : null,
      premios: list.map(function (r) {
        return { concurso: r.concurso, fecha_sorteo: r.fecha_sorteo, combinacion: r.combinacion, aciertos: Number(r.aciertos),
                 premio: r.premio, estado: r.estado, folio: r.folio };
      }) };
  }
};

/* ---------- Utilidades ---------- */
function out(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
function fail(msg, code) { return { ok: false, error: msg, code: code || '' }; }
function clean(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').replace(/^([=+\-@])/, "'$1").trim().slice(0, max); }
function age(iso) {
  var p = iso.split('-').map(Number), b = new Date(p[0], p[1] - 1, p[2]), n = new Date();
  var a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a;
}
function hex(bytes) { return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
function hashPass(sal, pass) {
  var h = sal + ':' + String(pass || '');
  for (var i = 0; i < HASH_ROUNDS; i++) h = hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + sal, Utilities.Charset.UTF_8));
  return h;
}
function secret() { return PropertiesService.getScriptProperties().getProperty('SECRET'); }
function makeToken(correo) {
  var exp = Date.now() + SESSION_DAYS * 864e5, body = correo + '|' + exp;
  var sig = hex(Utilities.computeHmacSha256Signature(body, secret()));
  return Utilities.base64EncodeWebSafe(body) + '.' + sig;
}
function checkToken(token) {
  try {
    var parts = String(token).split('.'), body = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString();
    if (hex(Utilities.computeHmacSha256Signature(body, secret())) !== parts[1]) return '';
    var bits = body.split('|');
    return Number(bits[1]) > Date.now() ? bits[0] : '';
  } catch (e) { return ''; }
}
function sheet(name) { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name); }
function append(name, obj) { sheet(name).appendRow(SHEETS[name].map(function (k) { return obj[k] === undefined ? '' : obj[k]; })); }
function readAll(name) {
  var sh = sheet(name); if (!sh) return [];   // pestaña aún no creada (vuelve a ejecutar setup)
  var v = sh.getDataRange().getValues(), head = v.shift();
  return v.map(function (r) { var o = {}; head.forEach(function (h, i) { o[h] = r[i]; }); return o; });
}
function findUser(correo) {
  var sh = sheet('usuarios'), v = sh.getDataRange().getValues(), head = v[0], ci = head.indexOf('correo');
  for (var i = 1; i < v.length; i++) {
    if (String(v[i][ci]).toLowerCase() === correo) {
      var data = {}, row = i + 1;
      head.forEach(function (h, j) { data[h] = v[i][j]; });
      return { data: data, set: function (k, val) { sh.getRange(row, head.indexOf(k) + 1).setValue(val); data[k] = val; } };
    }
  }
  return null;
}
function validCombos(list, min, max) {
  if (!Array.isArray(list) || list.length < min || list.length > max) return 'El pedido debe tener ' + (min === max ? min : 'de ' + min + ' a ' + max) + ' combinaciones.';
  for (var i = 0; i < list.length; i++) {
    var c = list[i];
    if (!Array.isArray(c) || c.length !== K) return 'Cada combinación debe tener 6 números.';
    var seen = {};
    for (var j = 0; j < K; j++) {
      var n = Number(c[j]);
      if (!(n >= 1 && n <= N && Math.floor(n) === n) || seen[n]) return 'Los números deben ser distintos y del 1 al 56.';
      seen[n] = true;
    }
  }
  return list.map(function (c) { return c.map(Number).sort(function (a, b) { return a - b; }); });
}
function fmtCombos(list) { return list.map(function (c) { return c.map(function (n) { return ('0' + n).slice(-2); }).join('-'); }).join(' | '); }
function newFolio(p) { return p + '-' + Utilities.formatDate(new Date(), 'America/Mexico_City', 'yyMMdd') + '-' + Utilities.getUuid().slice(0, 6).toUpperCase(); }
function publicUser(d) {
  var ili = isUnlimited(d.correo);
  return { nombre: d.nombre, correo: d.correo, acepta_mensajes: d.acepta_mensajes === 'sí', ilimitado: ili,
           fecha_nacimiento: isoDate(d.fecha_nacimiento),
           gratis_restantes: ili ? PACK : freeLeftFor(d.correo, Number(d.gratis_usadas) || 0),
           gratis_extra: ili ? 0 : bonusFor(d.correo),
           limite_mensual: Number(d.limite_mensual) || 0, ingresos: Number(d.ingresos) || 0 };
}
function spentThisMonth(correo) {
  var now = new Date(), y = now.getFullYear(), m = now.getMonth();
  return readAll('pedidos').filter(function (r) {
    var f = new Date(r.fecha);
    // Cuenta lo pagado y los pedidos pendientes de las últimas 2 horas (pueden estar pagándose).
    var vivo = r.estado === 'pagado' || (r.estado === 'pendiente de pago' && now - f < 2 * 3600e3);
    return r.correo === correo && f.getFullYear() === y && f.getMonth() === m && vivo;
  }).reduce(function (a, r) { return a + (Number(r.total_mxn) || 0); }, 0);
}
// Solicitudes gratis que le quedan: las 3 de regalo + las ganadas por aciertos − las usadas.
function freeLeftFor(correo, used) { return Math.max(0, FREE + bonusFor(correo) - (Number(used) || 0)); }
function bonusFor(correo) {
  return readAll('gratificaciones').filter(function (r) { return r.correo === correo && r.estado === 'otorgado'; })
    .reduce(function (a, r) { return a + (Number(r.solicitudes_extra) || 0); }, 0);
}
function isoDate(v) {
  if (v instanceof Date) return Utilities.formatDate(v, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  var t = String(v || '').replace(/^'/, '');
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : '';
}
function log(correo, tipo, detalle) { append('eventos', { fecha: new Date(), correo: correo, tipo: tipo, detalle: detalle }); }

/* ---------- Mercado Pago ---------- */
function mpToken() { return (PropertiesService.getScriptProperties().getProperty('MP_ACCESS_TOKEN') || '').trim(); }
function mpFetch(method, path, body) {
  var opt = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + mpToken() } };
  if (body) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(body); opt.headers['X-Idempotency-Key'] = Utilities.getUuid(); }
  var r = UrlFetchApp.fetch(MP_API + path, opt), code = r.getResponseCode();
  if (code >= 300) { console.error('Mercado Pago ' + code + ' ' + path + ': ' + r.getContentText().slice(0, 500)); return null; }
  return JSON.parse(r.getContentText());
}
// Crea el enlace de pago (Checkout Pro). Devuelve la URL o '' si falló.
function mpPreference(folio, total, correo, nombre) {
  var back = SITE_URL + '?folio=' + encodeURIComponent(folio) + '&pago=';
  var body = {
    items: [{ id: 'NUMAX-PAQ' + PACK, title: 'NUMAX · Paquete de ' + PACK + ' combinaciones (servicio digital)',
              description: 'Servicio de combinaciones NUMAX. No es un boleto de Melate.', category_id: 'services',
              quantity: 1, unit_price: Number(total), currency_id: 'MXN' }],
    payer: { email: correo, name: String(nombre || '') },
    external_reference: folio,
    back_urls: { success: back + 'ok', pending: back + 'pendiente', failure: back + 'error' },
    auto_return: 'approved',
    statement_descriptor: 'NUMAX'
  };
  var url = '';
  try { url = ScriptApp.getService().getUrl() || ''; } catch (x) {}
  if (/\/exec$/.test(url)) body.notification_url = url + '?mp=1';   // aviso automático cuando se paga
  var pref = mpFetch('post', '/checkout/preferences', body);
  if (!pref || !pref.init_point) return '';
  log(correo, 'mp_enlace', folio);
  return pref.init_point;
}
// Marca un pedido como pagado si Mercado Pago confirma un pago aprobado por el monto correcto.
function mpApply(p, pay) {
  if (!pay || pay.status !== 'approved' || pay.external_reference !== p.data.folio) return false;
  if (pay.currency_id !== 'MXN' || Number(pay.transaction_amount) < Number(p.data.total_mxn)) return false;
  if (p.data.estado !== 'pagado') {
    p.set('estado', 'pagado');
    p.set('metodo_pago', 'Mercado Pago');
    p.set('notas', 'pago MP ' + pay.id + ' · ' + Utilities.formatDate(new Date(), 'America/Mexico_City', 'yyyy-MM-dd HH:mm'));
    log(p.data.correo, 'pagado', p.data.folio + ' MP ' + pay.id);
  }
  return true;
}
// Busca en Mercado Pago pagos de ese folio.
function mpSync(p) {
  var r = mpFetch('get', '/v1/payments/search?sort=date_created&criteria=desc&external_reference=' + encodeURIComponent(p.data.folio));
  var list = (r && r.results) || [];
  for (var i = 0; i < list.length; i++) if (mpApply(p, list[i])) return true;
  return false;
}
// Aviso automático: Mercado Pago solo manda el número de pago; lo consultamos con tu llave
// para confirmar que es real (nadie puede marcar un pedido como pagado con un aviso falso).
function mpWebhook(params, body) {
  var id = (body && body.data && body.data.id) || params['data.id'] || params.id;
  var type = (body && (body.type || body.topic)) || params.type || params.topic;
  if (!id || type !== 'payment' || !mpToken()) return { ok: true };
  var pay = mpFetch('get', '/v1/payments/' + encodeURIComponent(id));
  if (pay && pay.external_reference) {
    var p = findOrder(String(pay.external_reference));
    if (p && p.data.estado === 'pendiente de pago') mpApply(p, pay);
  }
  return { ok: true };
}
function findOrder(folio) {
  if (!folio) return null;
  var sh = sheet('pedidos'), v = sh.getDataRange().getValues(), head = v[0], fi = head.indexOf('folio');
  for (var i = v.length - 1; i >= 1; i--) {
    if (String(v[i][fi]) === folio) {
      var data = {}, row = i + 1;
      head.forEach(function (h, j) { data[h] = v[i][j]; });
      return { data: data, set: function (k, val) { sh.getRange(row, head.indexOf(k) + 1).setValue(val); data[k] = val; } };
    }
  }
  return null;
}
// Para probar desde el editor: elige "probarMercadoPago" y pulsa Ejecutar.
function probarMercadoPago() {
  var msg;
  if (!mpToken()) msg = 'Falta la propiedad MP_ACCESS_TOKEN (ver GUIA.md, paso 8).';
  else {
    var me = mpFetch('get', '/users/me');
    msg = me ? 'Mercado Pago conectado: cuenta ' + (me.nickname || me.id) : 'La llave no funcionó. Revisa que copiaste el Access Token completo.';
  }
  Logger.log(msg);   // se ve en "Registro de ejecución"
  return msg;
}

/* ---------- Sorteos reales y gratificaciones ---------- */
// Menú "NUMAX" en la hoja de Google (aparece al abrirla).
function onOpen() {
  SpreadsheetApp.getUi().createMenu('NUMAX')
    .addItem('Revisar ganadores', 'revisarGanadores')
    .addItem('Preparar pestañas', 'setup')
    .addToUi();
}

// Lee la pestaña "sorteos". Acepta las columnas de NUMAX (concurso, fecha, n1..n6, adicional)
// o las del archivo oficial de la Lotería Nacional (CONCURSO, R1..R6, R7, FECHA).
function readDraws(name) {
  var sh = sheet(name || 'sorteos'); if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getDataRange().getValues(), head = v.shift().map(function (h) { return String(h).trim().toUpperCase(); });
  var col = function (names) { for (var i = 0; i < names.length; i++) { var j = head.indexOf(names[i]); if (j >= 0) return j; } return -1; };
  var iC = col(['CONCURSO']), iF = col(['FECHA']), iA = col(['ADICIONAL', 'R7']);
  var iN = [1, 2, 3, 4, 5, 6].map(function (k) { return col(['N' + k, 'R' + k]); });
  if (iC < 0 || iF < 0 || iN.some(function (i) { return i < 0; })) return [];
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), out = [], seen = {};
  v.forEach(function (r) {
    var c = parseInt(r[iC], 10), n = iN.map(function (i) { return parseInt(r[i], 10); });
    var ok = c > 0 && n.every(function (x) { return x >= 1 && x <= N; }) && n.filter(function (x, i) { return n.indexOf(x) === i; }).length === K;
    if (!ok || seen[c]) return;
    var ymd = drawYMD(r[iF], tz); if (!ymd) return;
    var a = iA >= 0 ? parseInt(r[iA], 10) : NaN;
    seen[c] = true;
    out.push({ c: c, f: ('0' + ymd[2]).slice(-2) + '/' + ('0' + ymd[1]).slice(-2) + '/' + ymd[0],
               n: n.sort(function (x, y) { return x - y; }), a: a >= 1 && a <= N ? a : null,
               // El sorteo es a las 9:00 PM hora del centro de México (UTC-6) = 03:00 UTC del día siguiente.
               t: Date.UTC(ymd[0], ymd[1] - 1, ymd[2] + 1, 3, 0) });
  });
  return out.sort(function (x, y) { return x.c - y.c; });
}
// Acepta 32800000, "$32,800,000" o "32.8" (se entiende como millones).
function montoMXN(v) {
  var x = typeof v === 'number' ? v : parseFloat(String(v || '').replace(/[^0-9.]/g, ''));
  if (!(x > 0)) return 0;
  return Math.round(x < 100000 ? x * 1e6 : x);
}
function drawYMD(v, tz) {
  if (v instanceof Date) { var t = Utilities.formatDate(v, tz, 'yyyy-M-d').split('-').map(Number); return t; }
  var s = String(v || '').trim(), m;
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) return [Number(m[3]), Number(m[2]), Number(m[1])];
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}

// Compara cada combinación entregada (gratis o pagada) contra el PRIMER sorteo real
// posterior a su entrega. Si acierta 3 o más, registra la gratificación. No repite.
// Las cuentas con acceso ilimitado no participan.
function revisarGanadores() {
  var draws = readDraws(), nuevos = 0;
  if (!draws.length) { var m0 = 'La pestaña "sorteos" no tiene resultados todavía.'; Logger.log(m0); toast(m0); return m0; }
  var ya = {};
  readAll('gratificaciones').forEach(function (r) { ya[r.folio + '|' + r.concurso + '|' + r.combinacion] = true; });
  readAll('pedidos').forEach(function (p) {
    if (!(p.estado === 'pagado' || p.estado === 'entregado') || p.metodo_pago === 'ilimitado' || !p.combinaciones) return;
    var t = new Date(p.fecha).getTime(); if (!t) return;
    var dr = null;
    for (var i = 0; i < draws.length; i++) if (draws[i].t > t) { dr = draws[i]; break; }
    if (!dr) return;   // todavía no se registra el sorteo siguiente
    String(p.combinaciones).split(' | ').forEach(function (txt) {
      var c = txt.split('-').map(Number);
      var hits = c.filter(function (x) { return dr.n.indexOf(x) >= 0; }).length;
      var pr = PREMIOS[hits], key = p.folio + '|' + dr.c + '|' + txt;
      if (!pr || ya[key]) return;
      ya[key] = true; nuevos++;
      append('gratificaciones', { id: newFolio('PRE'), fecha: new Date(), correo: p.correo, nombre: p.nombre, folio: p.folio,
        concurso: dr.c, fecha_sorteo: "'" + dr.f, combinacion: txt, aciertos: hits, premio: pr.texto,
        solicitudes_extra: pr.solicitudes, estado: pr.verificar ? 'por verificar' : 'otorgado',
        notas: c.indexOf(dr.a) >= 0 ? 'también acertó el adicional' : '' });
      log(p.correo, 'gratificacion', p.folio + ' concurso ' + dr.c + ' · ' + hits + ' aciertos');
    });
  });
  var msg = nuevos ? 'Listo: ' + nuevos + ' gratificación(es) nueva(s). Revisa la pestaña "gratificaciones".' : 'Listo: no hay ganadores nuevos.';
  Logger.log(msg); toast(msg);
  return msg;
}
function toast(msg) { try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, 'NUMAX', 8); } catch (x) {} }

// Opcional: revisar ganadores sola todos los días a las 11 PM. Ejecútala UNA vez desde el editor.
function activarRevisionDiaria() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'revisarGanadores') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('revisarGanadores').timeBased().everyDays(1).atHour(23).create();
  Logger.log('Listo: NUMAX revisará ganadores todos los días a las 11 PM.');
}
