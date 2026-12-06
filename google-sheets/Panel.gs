/**
 * NUMAX · Panel de estadísticas de usuarios (casi en tiempo real)
 * JVSys · versión 1.0.0 · diciembre 2026
 *
 * Este archivo va JUNTO a Code.gs en el mismo proyecto de Apps Script
 * (en el editor: botón "+" > Secuencia de comandos > nombre "Panel").
 * No cambia nada de Code.gs: solo agrega dos acciones nuevas.
 *
 *   - track: la app manda en silencio qué pasa en cada visita (entró, qué
 *     pantalla vio, si pidió combinaciones, cuánto tiempo estuvo). Se guarda en
 *     la hoja "actividad", que este programa crea solo la primera vez.
 *   - adminStats: arma los números del panel (panel.html). Solo responde a los
 *     correos que pongas en Propiedades del script con el nombre ADMINS,
 *     separados por comas. Nadie más puede ver el panel aunque tenga la dirección.
 *
 * No se guardan contraseñas, ni direcciones IP, ni la ubicación de nadie.
 * Cada navegador recibe un número al azar (visitante) para saber si regresa.
 */

var ACT_SHEET = 'actividad';
var ACT_COLS = ['fecha', 'visitante', 'sesion', 'correo', 'tipo', 'detalle', 'dispositivo', 'origen'];
var ACT_TYPES = ['visita', 'pantalla', 'genero', 'genero_fallo', 'registro_intento', 'ingreso_intento', 'instalar', 'pulso', 'salida'];
var TZ = 'America/Mexico_City';
var ONLINE_MIN = 3;          // "en línea" = algo en los últimos 3 minutos
var MAX_ROWS_READ = 40000;   // para que el panel responda rápido aunque la hoja crezca

// Se conecta con Code.gs. (Panel.gs debe quedar DEBAJO de Code.gs en la lista de archivos.)
if (typeof SHEETS !== 'undefined') SHEETS[ACT_SHEET] = ACT_COLS;
if (typeof ACTIONS !== 'undefined') { ACTIONS.track = trackAction; ACTIONS.adminStats = adminStatsAction; }

function trackAction(d, token) {
  var sh = actSheet();
  var correo = token ? checkToken(token) : '';
  var vid = clean(d.v, 40), sid = clean(d.s, 40);
  if (!/^[\w-]{6,40}$/.test(vid) || !/^[\w-]{6,40}$/.test(sid)) return { ok: false };
  var dev = clean(d.dev, 20), src = clean(d.src, 60);
  var list = Array.isArray(d.ev) ? d.ev.slice(0, 40) : [];
  var now = Date.now(), rows = [];
  list.forEach(function (e) {
    var tipo = clean(e && e.k, 30);
    if (ACT_TYPES.indexOf(tipo) < 0) return;
    var t = Number(e.t) || now;
    if (Math.abs(now - t) > 36e5) t = now;           // relojes equivocados: usa la hora del servidor
    rows.push([new Date(t), vid, sid, correo, tipo, clean(e.d, 80), dev, src]);
  });
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, ACT_COLS.length).setValues(rows);
  return { ok: true };
}

function adminStatsAction(d, token) {
  var correo = checkToken(token);
  if (!correo) return fail('Tu sesión terminó. Vuelve a entrar.', 'session');
  if (!isAdmin(correo)) return fail('Este correo no tiene permiso para ver el panel.', 'admin');
  return buildStats(Math.max(1, Math.min(90, Math.round(Number(d.dias) || 7))));
}

function isAdmin(correo) {
  var list = String(PropertiesService.getScriptProperties().getProperty('ADMINS') || '').toLowerCase().split(/[\s,;]+/);
  return !!correo && list.indexOf(String(correo).trim().toLowerCase()) >= 0;
}

function actSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(ACT_SHEET);
  if (!sh) {
    sh = ss.insertSheet(ACT_SHEET);
    sh.appendRow(ACT_COLS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, ACT_COLS.length).setFontWeight('bold');
  }
  return sh;
}

function readRecent(name, cols, max) {
  var sh = name === ACT_SHEET ? actSheet() : sheet(name);
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last < 2) return [];
  var start = Math.max(2, last - max + 1);
  var v = sh.getRange(start, 1, last - start + 1, cols.length).getValues();
  return v.map(function (r) { var o = {}; cols.forEach(function (h, i) { o[h] = r[i]; }); return o; });
}

function hourMx(d) { return Number(Utilities.formatDate(d, TZ, 'H')); }
function dayMx(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); }
function median(a) { if (!a.length) return 0; var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
function inc(o, k, n) { o[k] = (o[k] || 0) + (n || 1); }
function pairs(o) { return Object.keys(o).map(function (k) { return [k, o[k]]; }).sort(function (a, b) { return b[1] - a[1]; }); }

function buildStats(dias) {
  var now = new Date(), since = now.getTime() - dias * 864e5;
  var act = readRecent(ACT_SHEET, ACT_COLS, MAX_ROWS_READ).filter(function (r) { return r.fecha instanceof Date; });
  var ev = readRecent('eventos', SHEETS.eventos, 20000).filter(function (r) { return r.fecha instanceof Date; });
  var ped = readAll('pedidos');
  var usr = readAll('usuarios');

  // ---- Sesiones (todo el historial leído, para saber quién regresa) ----
  var S = {}, firstSeen = {}, visitorSessions = {};
  act.forEach(function (r) {
    var t = r.fecha.getTime(), s = S[r.sesion];
    if (!s) s = S[r.sesion] = { id: r.sesion, v: r.visitante, ini: t, fin: t, correo: '', seg: 0, pantallas: {}, genero: 0,
                                metodos: {}, dev: r.dispositivo, src: r.origen, acceso: false, regIntento: false, logIntento: false, instalar: false, nueva: true };
    s.ini = Math.min(s.ini, t); if (t >= s.fin) s.ultimo = r.tipo; s.fin = Math.max(s.fin, t);
    if (r.correo) s.correo = String(r.correo);
    if (r.tipo === 'pantalla') { s.pantallas[r.detalle] = 1; if (r.detalle === 'acceso') s.acceso = true; }
    if (r.tipo === 'genero') { s.genero++; inc(s.metodos, String(r.detalle).split(':')[0] || 'otro'); }
    if (r.tipo === 'registro_intento') s.regIntento = true;
    if (r.tipo === 'ingreso_intento') s.logIntento = true;
    if (r.tipo === 'instalar') s.instalar = true;
    if (r.tipo === 'visita' && /^regresa/.test(String(r.detalle))) s.nueva = false;
    if ((r.tipo === 'pulso' || r.tipo === 'salida') && Number(r.detalle) > s.seg) s.seg = Math.min(4 * 3600, Number(r.detalle));
    if (!firstSeen[r.visitante] || t < firstSeen[r.visitante]) firstSeen[r.visitante] = t;
  });
  var all = Object.keys(S).map(function (k) { var s = S[k]; s.seg = Math.max(s.seg, Math.round((s.fin - s.ini) / 1000)); return s; })
    .sort(function (a, b) { return a.ini - b.ini; });
  all.forEach(function (s) { (visitorSessions[s.v] = visitorSessions[s.v] || []).push(s); });

  // Correos con combinaciones según el servidor (gratis, ilimitado o pedido)
  var serverGen = {};
  ev.forEach(function (r) { if (['gratis', 'ilimitado', 'pedido'].indexOf(r.tipo) >= 0) (serverGen[r.correo] = serverGen[r.correo] || []).push(r.fecha.getTime()); });
  all.forEach(function (s) {
    if (s.genero || !s.correo || !serverGen[s.correo]) return;
    if (serverGen[s.correo].some(function (t) { return t >= s.ini && t <= s.fin + 6e4; })) s.genero = 1;
  });

  var R = all.filter(function (s) { return s.fin >= since; });
  var visitors = {}; R.forEach(function (s) { visitors[s.v] = 1; });
  var nV = Object.keys(visitors).length;
  var nuevos = Object.keys(visitors).filter(function (v) { return firstSeen[v] >= since; }).length;

  // ---- En línea ahora ----
  var lastOfVisitor = {};
  all.forEach(function (s) { if (!lastOfVisitor[s.v] || s.fin > lastOfVisitor[s.v].fin) lastOfVisitor[s.v] = s; });
  var online = Object.keys(lastOfVisitor).map(function (v) { return lastOfVisitor[v]; })
    .filter(function (s) { return s.ultimo !== 'salida' && now.getTime() - s.fin <= ONLINE_MIN * 6e4; }).map(function (s) {
    return { quien: s.correo || 'anónimo', desde: s.ini, seg: s.seg, pantalla: lastScreen(act, s.id), dev: s.dev };
  });

  // ---- Tiempo de permanencia ----
  var durs = R.map(function (s) { return s.seg; });
  var buckets = [['menos de 10 s', 0, 10], ['10 a 30 s', 10, 30], ['30 s a 1 min', 30, 60], ['1 a 3 min', 60, 180], ['3 a 10 min', 180, 600], ['más de 10 min', 600, 1e9]]
    .map(function (b) { return [b[0], durs.filter(function (x) { return x >= b[1] && x < b[2]; }).length]; });

  // ---- Embudo por visitante ----
  var vf = {};
  R.forEach(function (s) {
    var f = vf[s.v] = vf[s.v] || { cuenta: false, gen: false, generador: false, correo: '' };
    if (s.correo) { f.cuenta = true; f.correo = s.correo; }
    if (s.pantallas.generador) f.generador = true;
    if (s.genero) f.gen = true;
  });
  var paidMails = {}, pagos = 0, ingresosMx = 0, pedidosRango = 0;
  ped.forEach(function (p) {
    var t = new Date(p.fecha).getTime(); if (!(t >= since)) return;
    if (p.metodo_pago !== 'gratis' && p.metodo_pago !== 'ilimitado') pedidosRango++;
    if (p.estado === 'pagado') { pagos++; ingresosMx += Number(p.total_mxn) || 0; paidMails[p.correo] = 1; }
  });
  var fv = Object.keys(vf).map(function (k) { return vf[k]; });
  var embudo = [
    ['Entraron a la app', nV],
    ['Entraron con su cuenta', fv.filter(function (f) { return f.cuenta; }).length],
    ['Abrieron el Generador', fv.filter(function (f) { return f.generador; }).length],
    ['Pidieron combinaciones', fv.filter(function (f) { return f.gen; }).length],
    ['Pagaron un paquete', fv.filter(function (f) { return f.correo && paidMails[f.correo]; }).length]
  ];

  // ---- Entraron y no eligieron ----
  var sinElegir = R.filter(function (s) { return !s.genero; }).reverse().slice(0, 60).map(function (s) {
    return { fecha: s.ini, quien: s.correo || 'anónimo', seg: s.seg, pantallas: Object.keys(s.pantallas).join(', ') || '—',
             nota: !s.correo ? (s.regIntento ? 'intentó crear cuenta' : s.logIntento ? 'intentó entrar' : 'no creó cuenta') : (s.pantallas.generador ? 'vio el Generador y no pidió' : 'no abrió el Generador'),
             src: s.src || 'directo', dev: s.dev };
  });
  var sinElegirTotal = R.filter(function (s) { return !s.genero; }).length;

  // Cuentas registradas que nunca han pedido combinaciones (toda la historia)
  var conPedido = {}; ped.forEach(function (p) { conPedido[p.correo] = 1; });
  var cuentasSinPedido = usr.filter(function (u) { return u.correo && !conPedido[u.correo]; }).map(function (u) {
    return { correo: u.correo, nombre: u.nombre, registro: new Date(u.fecha_registro).getTime(), ultimo: new Date(u.ultimo_ingreso).getTime(),
             ingresos: Number(u.ingresos) || 0, mensajes: u.acepta_mensajes === 'sí' };
  }).sort(function (a, b) { return b.ultimo - a.ultimo; }).slice(0, 100);

  // ---- Qué los hace regresar (pistas, no certezas) ----
  var firstInRange = {};
  R.forEach(function (s) { if (!firstInRange[s.v]) firstInRange[s.v] = s; });
  var grupos = { gen: [0, 0], nogen: [0, 0], cuenta: [0, 0], anon: [0, 0], instalada: [0, 0], web: [0, 0] };
  var srcRet = {};
  Object.keys(firstInRange).forEach(function (v) {
    var s0 = firstInRange[v], list = visitorSessions[v], back = list.some(function (s) { return s.ini > s0.fin + 30 * 6e4; });
    var add = function (g) { grupos[g][0]++; if (back) grupos[g][1]++; };
    add(s0.genero ? 'gen' : 'nogen'); add(s0.correo ? 'cuenta' : 'anon'); add(s0.dev === 'app instalada' ? 'instalada' : 'web');
    var o = s0.src || 'directo'; srcRet[o] = srcRet[o] || [0, 0]; srcRet[o][0]++; if (back) srcRet[o][1]++;
  });
  var regresos = R.filter(function (s) { return !s.nueva; });
  var diaReg = { dom: 0, lun: 0, mar: 0, 'mié': 0, jue: 0, vie: 0, 'sáb': 0 }, DN = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  regresos.forEach(function (s) { diaReg[DN[Number(Utilities.formatDate(new Date(s.ini), TZ, 'u')) % 7]]++; });
  var sorteo = regresos.filter(function (s) { var w = Number(Utilities.formatDate(new Date(s.ini), TZ, 'u')) % 7; return w === 0 || w === 3 || w === 5; }).length;

  // ---- Pantallas, métodos, origen, dispositivo, horas, días ----
  var pantallas = {}, metodos = {}, origen = {}, disp = {}, horas = new Array(24).fill(0), porDia = {};
  R.forEach(function (s) {
    Object.keys(s.pantallas).forEach(function (p) { inc(pantallas, p); });
    Object.keys(s.metodos).forEach(function (m) { inc(metodos, m, s.metodos[m]); });
    inc(origen, s.src || 'directo'); inc(disp, s.dev || '?');
    horas[hourMx(new Date(s.ini))]++;
    inc(porDia, dayMx(new Date(s.ini)));
  });
  var dias14 = [];
  for (var i = Math.min(dias, 30) - 1; i >= 0; i--) { var k = dayMx(new Date(now.getTime() - i * 864e5)); dias14.push([k, porDia[k] || 0]); }

  // ---- Lo último que pasó ----
  var feed = act.filter(function (r) { return r.tipo !== 'pulso'; }).slice(-40).map(function (r) {
    return { t: r.fecha.getTime(), quien: r.correo || ('visitante ' + String(r.visitante).slice(-4)), tipo: r.tipo, det: String(r.detalle) };
  });
  ev.slice(-30).forEach(function (r) { feed.push({ t: r.fecha.getTime(), quien: r.correo || '—', tipo: 'servidor: ' + r.tipo, det: String(r.detalle).slice(0, 40) }); });
  feed.sort(function (a, b) { return b.t - a.t; }); feed = feed.slice(0, 40);

  var registros = ev.filter(function (r) { return r.tipo === 'registro' && r.fecha.getTime() >= since; }).length;

  return {
    ok: true, generado: now.getTime(), dias: dias, filasLeidas: act.length,
    kpi: {
      enLinea: online.length, visitantes: nV, nuevos: nuevos, regresan: nV - nuevos, sesiones: R.length,
      registros: registros, generaron: R.filter(function (s) { return s.genero; }).length, sinElegir: sinElegirTotal,
      pedidos: pedidosRango, pagos: pagos, ingresos: ingresosMx,
      segPromedio: durs.length ? Math.round(durs.reduce(function (a, b) { return a + b; }, 0) / durs.length) : 0, segMediana: Math.round(median(durs)),
      usuariosTotal: usr.length, aceptanMensajes: usr.filter(function (u) { return u.acepta_mensajes === 'sí'; }).length
    },
    online: online, embudo: embudo, duracion: buckets, sinElegir: sinElegir, cuentasSinPedido: cuentasSinPedido,
    regreso: { grupos: grupos, origen: pairs(srcRet).map(function (p) { return [p[0], p[1][0], p[1][1]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 8),
               porDia: DN.map(function (d) { return [d, diaReg[d]]; }), enDiaDeSorteo: sorteo, total: regresos.length },
    pantallas: pairs(pantallas), metodos: pairs(metodos), origen: pairs(origen).slice(0, 10), dispositivo: pairs(disp),
    horas: horas, porDia: dias14, feed: feed
  };
}

function lastScreen(act, sid) {
  for (var i = act.length - 1; i >= 0; i--) if (act[i].sesion === sid && act[i].tipo === 'pantalla') return String(act[i].detalle);
  return '';
}

// Para probar desde el editor: elige "probarPanel" y pulsa Ejecutar.
function probarPanel() {
  var msg;
  if (typeof ACTIONS === 'undefined' || ACTIONS.track !== trackAction) msg = 'Panel.gs no se conectó: revisa que esté en el mismo proyecto que Code.gs y DEBAJO de él en la lista de archivos.';
  else if (!PropertiesService.getScriptProperties().getProperty('ADMINS')) msg = 'Falta la propiedad ADMINS con tu correo (ver GUIA-PANEL, paso 2).';
  else { actSheet(); var r = buildStats(7); msg = 'Panel listo. Pestaña "actividad" con ' + r.filasLeidas + ' filas. Visitantes en 7 días: ' + r.kpi.visitantes + '.'; }
  Logger.log(msg);
  return msg;
}
