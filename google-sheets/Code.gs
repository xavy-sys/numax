/**
 * NUMAX · Registro de usuarios y pedidos en Google Sheets (sin costo)
 * JVSys · versión 1.0.0 · diciembre 2026
 *
 * Cómo funciona:
 *   - La app NUMAX (numax.jvsys.com.mx) manda los datos a este programa.
 *   - Este programa los guarda en las hojas "usuarios", "pedidos" y "eventos".
 *   - Modelo: 3 combinaciones gratis por cuenta; después, paquetes de 5 combinaciones.
 *   - Las contraseñas NUNCA se guardan: solo una huella (hash) con sal.
 *   - El precio lo calcula este programa, no la página, para que nadie lo altere.
 *
 * Instalación: ver GUIA.md. Primero ejecuta la función setup() una vez.
 * Para pasar a Supabase después: exporta cada hoja a CSV; las columnas ya
 * tienen nombres de tabla listos para importar.
 */

var FREE = 3;           // combinaciones gratis por cuenta
var PACK = 5;           // combinaciones por paquete pagado
var PACK_PRICE = 29;    // MXN por paquete (SUPUESTO: cámbialo aquí y en index.html)
var N = 56, K = 6;
var SESSION_DAYS = 30;
var HASH_ROUNDS = 300;

var SHEETS = {
  usuarios: ['id', 'fecha_registro', 'nombre', 'correo', 'fecha_nacimiento', 'acepta_privacidad',
             'acepta_mensajes', 'limite_mensual', 'gratis_usadas', 'ultimo_ingreso', 'ingresos', 'sal', 'huella'],
  pedidos:  ['folio', 'fecha', 'correo', 'nombre', 'producto', 'metodo', 'combinaciones',
             'num_combinaciones', 'total_mxn', 'estado', 'metodo_pago', 'notas'],
  eventos:  ['fecha', 'correo', 'tipo', 'detalle']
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
  var def = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);
  return 'Listo';
}

/* ---------- Entrada de la app ---------- */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var req = JSON.parse(e && e.postData ? e.postData.contents : '{}');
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
  return out({ ok: true, servicio: 'NUMAX', version: '1.0.0' });
}

var ACTIONS = {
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
    var used = Number(u.data.gratis_usadas) || 0, left = Math.max(0, FREE - used);
    var combos = validCombos(d.combinaciones, 1, left);
    if (typeof combos === 'string') return fail(left ? combos : 'Ya usaste tus ' + FREE + ' combinaciones gratis.');
    u.set('gratis_usadas', used + combos.length);
    var folio = newFolio('GRA');
    append('pedidos', { folio: folio, fecha: new Date(), correo: correo, nombre: u.data.nombre, producto: 'Gratis (' + combos.length + ')',
      metodo: clean(d.metodo, 20), combinaciones: fmtCombos(combos), num_combinaciones: combos.length, total_mxn: 0,
      estado: 'entregado', metodo_pago: 'gratis', notas: '' });
    log(correo, 'gratis', folio);
    return { ok: true, folio: folio, gratis_restantes: Math.max(0, FREE - used - combos.length) };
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
      estado: 'pendiente de pago', metodo_pago: '', notas: '' });
    log(correo, 'pedido', folio);
    return { ok: true, folio: folio, total: total, estado: 'pendiente de pago' };
  },

  myOrders: function (d, token) {
    var correo = checkToken(token); if (!correo) return fail('Tu sesión terminó. Vuelve a entrar.', 'session');
    var rows = readAll('pedidos').filter(function (r) { return r.correo === correo; }).reverse().slice(0, 50);
    return { ok: true, pedidos: rows.map(function (r) {
      var visible = r.estado === 'pagado' || r.estado === 'entregado';
      return { folio: r.folio, fecha: r.fecha, producto: r.producto, total: r.total_mxn, estado: r.estado,
               combinaciones: visible ? r.combinaciones : '' };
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
  var v = sheet(name).getDataRange().getValues(), head = v.shift();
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
  return { nombre: d.nombre, correo: d.correo, acepta_mensajes: d.acepta_mensajes === 'sí',
           gratis_restantes: Math.max(0, FREE - (Number(d.gratis_usadas) || 0)),
           limite_mensual: Number(d.limite_mensual) || 0, ingresos: Number(d.ingresos) || 0 };
}
function spentThisMonth(correo) {
  var now = new Date(), y = now.getFullYear(), m = now.getMonth();
  return readAll('pedidos').filter(function (r) {
    var f = new Date(r.fecha);
    return r.correo === correo && f.getFullYear() === y && f.getMonth() === m && r.estado !== 'cancelado';
  }).reduce(function (a, r) { return a + (Number(r.total_mxn) || 0); }, 0);
}
function log(correo, tipo, detalle) { append('eventos', { fecha: new Date(), correo: correo, tipo: tipo, detalle: detalle }); }
