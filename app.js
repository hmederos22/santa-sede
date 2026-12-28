/* ⚜ Santa Sede · la aplicación del móvil (la cáscara).
 *
 * Aquí no hay datos ni llaves. La Sede (Ajustes › «La aplicación del móvil» › «Abrir la aplicación») abre esta aplicación con un enlace
 * que solo dice dónde está la Sede; eso se guarda en este aparato. Desde entonces:
 *  · La aplicación habla con la Sede por un puente: una página mínima de la propia Sede, escondida aquí dentro, que carga con tu sesión
 *    de Google de Chrome (sin ella no abre nada) y solo atiende a esta aplicación.
 *  · La interfaz es la de la propia Sede: se trae entera y se guarda; al abrir, sale al momento la guardada y, si en la Sede hay versión
 *    nueva, se trae por detrás y se avisa. Cada cambio de la Sede llega así al móvil sin reinstalar nada.
 *  · La Sede habla con su servidor por google.script.run; aquí esa llamada va por el puente. Lo que se lee se guarda, para enseñarlo sin
 *    conexión. Lo que se escribe pasa por una bandeja de salida guardada en el móvil: sin red, se queda ahí y se manda en orden al volver;
 *    cada cosa lleva su número, y la Sede no repite lo que ya hizo si le llega dos veces.
 *  · Lo demás es de aplicación: atrás va por las secciones y cierra lo que esté abierto, los enlaces de fuera se abren en Chrome, la barra
 *    del sistema toma el color de la plantilla y un aviso pequeño dice si no hay conexión o queda algo por mandar.
 */
(function () {
'use strict';
const CASCARA = '1.2 · 28/12/2026';
const W = window, D = document;
const T = Object.assign({ puente: 40000, leer: 60000, cola: 120000, version: 30000, interfaz: 180000, directo: 330000 }, W.__TIEMPOS_PRUEBA__ || {});
const URL_SEDE = /^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/(?:u\/\d+\/)?s\/[\w-]+\/exec$/;
const ORIGEN_PUENTE = /^https:\/\/[a-z0-9-]+\.googleusercontent\.com$/;   // donde Google pone el código de la Sede, dentro de su página

/* ───────── El almacén del móvil (IndexedDB) ───────── */
function almacenIDB() {
  let base = null;
  const abrir = () => base || (base = new Promise((ok, ko) => {
    const r = indexedDB.open('santa-sede', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      if (!d.objectStoreNames.contains('salida')) d.createObjectStore('salida', { keyPath: 'id' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
    r.onblocked = () => ko(new Error('El almacén del móvil está ocupado'));
  }));
  const hacer = (almacen, modo, fn) => abrir().then(d => new Promise((ok, ko) => {
    const t = d.transaction(almacen, modo), q = fn(t.objectStore(almacen));
    let res;
    if (q) q.onsuccess = () => { res = q.result; };
    t.oncomplete = () => ok(res);
    t.onerror = () => ko(t.error);
    t.onabort = () => ko(t.error || new Error('No se pudo guardar en el móvil'));
  }));
  return {
    get: k => hacer('kv', 'readonly', s => s.get(k)),
    set: (k, v) => hacer('kv', 'readwrite', s => s.put(v, k)),
    del: k => hacer('kv', 'readwrite', s => s.delete(k)),
    salida: () => hacer('salida', 'readonly', s => s.getAll()).then(l => (l || []).sort((a, b) => a.n - b.n)),
    poner: it => hacer('salida', 'readwrite', s => s.put(it)),
    quitar: id => hacer('salida', 'readwrite', s => s.delete(id)),
    vaciar: () => hacer('kv', 'readwrite', s => s.clear()).then(() => hacer('salida', 'readwrite', s => s.clear())),
    claves: () => hacer('kv', 'readonly', s => s.getAllKeys()),
  };
}
function almacenMemoria() {
  const kv = new Map(), sal = new Map(), copia = x => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
  return {
    get: k => Promise.resolve(copia(kv.get(k))), set: (k, v) => { kv.set(k, copia(v)); return Promise.resolve(); }, del: k => { kv.delete(k); return Promise.resolve(); },
    salida: () => Promise.resolve(Array.from(sal.values()).map(copia).sort((a, b) => a.n - b.n)),
    poner: it => { sal.set(it.id, copia(it)); return Promise.resolve(); }, quitar: id => { sal.delete(id); return Promise.resolve(); },
    vaciar: () => { kv.clear(); sal.clear(); return Promise.resolve(); },
    claves: () => Promise.resolve(Array.from(kv.keys())),
  };
}
const A = W.__ALMACEN_PRUEBA__ || (W.indexedDB ? almacenIDB() : almacenMemoria());

/* ───────── Estado ───────── */
let CFG = null;                         // { u: la dirección /exec de la Sede }
let LECTURAS = new Set(), COLA = new Set();
let PENDIENTES = 0, ENVIANDO = false, HUBO_ESPERA = false, SIN_SESION = false, VERSION_NUEVA = false, COPIA = 0, MONTADA = false;
let PROMPT = null, FORZAR_SIN_RED = false, N = 0, T_SYNC = null, ESPERA_SYNC = 4000, OCULTA_DESDE = 0, ULTIMA_MIRADA = Date.now(), MANDANDO_DESDE = 0;
const ESPERAN = {}, EN_VUELO = new Set();
const conRed = () => !FORZAR_SIN_RED && navigator.onLine !== false;
const esApp = () => (W.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: minimal-ui)').matches)) || !!navigator.standalone;
const hora = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const fallo = (msg, tipo) => { const e = new Error(msg); e.tipo = tipo; return e; };
const uid = () => (W.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12)).replace(/[^\w-]/g, '');
function avisar(msg, mal) {
  if (MONTADA && W.SEDE && W.SEDE.tostada) { try { W.SEDE.tostada(msg, !!mal); return; } catch (e) { /* sigue */ } }
  const e = D.getElementById('cascara-estado'); if (e) e.textContent = msg;
}
const AYUDA_SESION = 'La aplicación entra en tu Sede con tu sesión de Google de Chrome. Si hay internet y aun así no llega: abre la Sede en Chrome con el botón de abajo y comprueba que entra sin pedirte nada (si te pide entrar en Google, entra) y vuelve. ' +
  'Si en Chrome abre bien y aquí no, en los ajustes de Chrome ve a Configuración de sitios › Cookies de terceros y añade hmederos22.github.io a los sitios que pueden usarlas.';
function abrirSede() { if (CFG) { try { W.open(CFG.u, '_blank', 'noopener'); } catch (e) { /* nada */ } } }

/* ───────── Dónde está la Sede (del enlace que da la Sede) ───────── */
function sedeDelEnlace() {
  const m = /[#&]sede=([A-Za-z0-9_\-]+={0,2})/.exec(location.hash || '');
  if (!m) return null;
  try {
    const b = m[1].replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/'), bin = atob(b + '==='.slice((b.length + 3) % 4));
    const u = new TextDecoder().decode(Uint8Array.from(bin, ch => ch.charCodeAt(0)));
    if (URL_SEDE.test(u)) return { u: u };
  } catch (e) { /* enlace roto */ }
  return null;
}

/* ───────── El puente con la Sede ───────── */
let PUENTE = null;   // { fr: el marco escondido, w: la ventana de la Sede dentro de él, o: su origen, listo: promesa, malas: fallos seguidos }
const RESP = {};     // lo que espera respuesta del puente: id → { ok, ko, t }
function dentroDelPuente(w, fr) {
  for (let i = 0; i < 6 && w; i++) {
    if (w === fr.contentWindow) return true;
    let p = null; try { p = w.parent; } catch (e) { return false; }
    if (!p || p === w) return false;
    w = p;
  }
  return false;
}
W.addEventListener('message', ev => {
  const m = ev.data;
  if (!m || m.sede !== 'puente' || !PUENTE || !ORIGEN_PUENTE.test(String(ev.origin || ''))) return;
  if (m.listo) {
    // El puente dice que está listo: solo vale si viene de dentro del marco que se abrió aquí
    if (!PUENTE.w && PUENTE.fr && dentroDelPuente(ev.source, PUENTE.fr)) { PUENTE.w = ev.source; PUENTE.o = ev.origin; PUENTE.hecho(); }
    return;
  }
  if (ev.source !== PUENTE.w || ev.origin !== PUENTE.o || !m.id) return;
  const r = RESP[m.id]; if (!r) return;
  delete RESP[m.id]; clearTimeout(r.t);
  if (m.error != null) {
    PUENTE.malas = (PUENTE.malas || 0) + 1;
    const txt = String(m.error || 'sin motivo');
    r.ko(fallo(/authoriz|autoriz/i.test(txt) ? 'La Sede pide permiso: ábrela una vez en Chrome' : 'Sin conexión con la Sede (' + txt.slice(0, 120) + ')', /authoriz|autoriz/i.test(txt) ? 'SESION' : 'RED'));
    if (PUENTE.malas >= 2) tirarPuente();
  } else { PUENTE.malas = 0; r.ok(String(m.texto == null ? '' : m.texto)); }
});
function tirarPuente() {
  const P = PUENTE; PUENTE = null;
  if (P && P.fr) { try { P.fr.remove(); } catch (e) { /* ya no está */ } }
  Object.keys(RESP).forEach(id => { const r = RESP[id]; delete RESP[id]; clearTimeout(r.t); r.ko(fallo('Se cortó la conexión con la Sede', 'RED')); });
}
function puente() {
  if (PUENTE && PUENTE.fr && PUENTE.fr.isConnected !== false) return PUENTE.listo;
  if (PUENTE) tirarPuente();
  const fr = D.createElement('iframe');
  fr.setAttribute('title', 'Santa Sede · puente');
  fr.setAttribute('aria-hidden', 'true');
  fr.setAttribute('tabindex', '-1');
  fr.style.cssText = 'position:fixed;left:-20px;top:-20px;width:2px;height:2px;border:0;opacity:0;pointer-events:none';
  const P = PUENTE = { fr: fr, w: null, o: '', malas: 0 };
  P.listo = new Promise((ok, ko) => {
    const t = setTimeout(() => { if (PUENTE === P) tirarPuente(); ko(fallo('No llego a la Sede', 'SESION')); }, T.puente);
    P.hecho = () => { clearTimeout(t); ok(P); };
  });
  P.listo.catch(() => {});
  fr.src = CFG.u + '?puente=1';
  (D.body || D.documentElement).appendChild(fr);
  return P.listo;
}
async function descomprimir(b64) {
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
async function peticion(f, a, op, tiempo) {
  if (!CFG) throw fallo('Esta aplicación aún no sabe dónde está tu Sede', 'CFG');
  if (!conRed()) throw fallo('Sin conexión', 'RED');
  let P;
  try { P = await puente(); }
  catch (e) { if (conRed()) { SIN_SESION = true; pintarPildora(); } throw e; }
  const id = uid();
  const texto = await new Promise((ok, ko) => {
    const t = setTimeout(() => {
      delete RESP[id];
      if (PUENTE === P) { P.malas = (P.malas || 0) + 1; if (P.malas >= 2) tirarPuente(); }
      ko(fallo('La Sede no contestó a tiempo', 'RED'));
    }, tiempo || T.directo);
    RESP[id] = { ok: ok, ko: ko, t: t };
    try { P.w.postMessage({ sede: 'puente', id: id, f: f, a: a || [], op: op || '' }, P.o); }
    catch (e) { clearTimeout(t); delete RESP[id]; tirarPuente(); ko(fallo('Sin conexión con la Sede', 'RED')); }
  });
  if (SIN_SESION) { SIN_SESION = false; pintarPildora(); }
  let j;
  try { j = JSON.parse(texto); } catch (e) { throw fallo('La Sede contestó algo que no se entiende', 'RED'); }
  if (j && typeof j.z === 'string') j = JSON.parse(await descomprimir(j.z));
  return j;
}
const ocupada = j => !!(j && j.ok === false && /^SEDE_OCUPADA/.test(String(j.error || '')));

/* ───────── google.script.run, por el puente ───────── */
function corredor(op) {
  return new Proxy({}, {
    get(_, nombre) {
      if (nombre === 'withSuccessHandler') return fn => corredor(Object.assign({}, op, { ok: fn }));
      if (nombre === 'withFailureHandler') return fn => corredor(Object.assign({}, op, { ko: fn }));
      if (nombre === 'withUserObject') return o => corredor(Object.assign({}, op, { obj: o }));
      return function () {
        const args = Array.prototype.slice.call(arguments);
        llamarServidor(String(nombre), args).then(r => { if (op.ok) op.ok(r, op.obj); }, e => { if (op.ko) op.ko(e, op.obj); });
      };
    },
  });
}
W.google = W.google || {};
W.google.script = {
  run: corredor({}),
  host: { close() {}, setHeight() {}, setWidth() {}, origin: location.origin, editor: { focus() {} } },
  url: { getLocation(cb) { const q = {}, qs = {}; new URLSearchParams(location.search).forEach((v, k) => { q[k] = v; (qs[k] = qs[k] || []).push(v); }); cb({ hash: location.hash.slice(1), parameter: q, parameters: qs }); } },
  history: { push() {}, replace() {}, setChangeHandler() {} },
};
function llamarServidor(nombre, args) {
  if (nombre !== 'api') return Promise.reject(fallo('La aplicación no sabe hacer «' + nombre + '»', 'APP'));
  const accion = String(args[0] || ''), p = args[1] || {};
  if (LECTURAS.has(accion)) return leer(accion, p);
  if (COLA.has(accion)) return encolar(accion, p);
  return directo(accion, p);
}
/** Una lectura: de la Sede si hay red (y se guarda); sin red, lo último que se leyó. */
async function leer(accion, p) {
  const clave = 'l|' + accion + '|' + JSON.stringify(p);
  try {
    const j = await peticion('api', [accion, p], '', T.leer);
    if (j && j.ok) { A.set(clave, { j: j, t: Date.now() }).catch(() => {}); if (COPIA) { COPIA = 0; pintarPildora(); } }
    return j;
  } catch (e) {
    if (e.tipo === 'CFG') throw e;
    // Con cambios por mandar, lo de este móvil es más nuevo que el día guardado: no se pisa
    if (PENDIENTES > 0 && /^(todo|rango)$/.test(accion)) throw fallo('Sin conexión: lo de este móvil es más nuevo que lo guardado', 'RED');
    const c = await A.get(clave).catch(() => null);
    if (c && c.j) { COPIA = c.t; pintarPildora(); return c.j; }
    throw fallo('Sin conexión, y esto aún no estaba guardado en el móvil', 'RED');
  }
}
/** Lo que necesita a la Sede en directo (Gemini, subir archivos, crear eventos…): sin red, se dice. */
async function directo(accion, p) {
  try { return await peticion('api', [accion, p], '', T.directo); }
  catch (e) { if (e.tipo === 'RED' || e.tipo === 'SESION') throw fallo(e.tipo === 'SESION' && conRed() ? 'No llego a la Sede: toca el aviso de arriba para ver qué hacer' : 'Sin conexión: esto necesita internet. Vuelve a intentarlo cuando tengas red', e.tipo); throw e; }
}

/* ───────── La bandeja de salida ───────── */
async function encolar(accion, p) {
  const it = { id: uid(), n: Date.now() * 1000 + (N++ % 1000), accion: accion, p: p, t: Date.now(), intentos: 0 };
  try { await A.poner(it); } catch (e) { return directo(accion, p); }   // sin almacén, como la web
  PENDIENTES++; HUBO_ESPERA = true; pintarPildora();
  const promesa = new Promise((ok, ko) => { ESPERAN[it.id] = { ok: ok, ko: ko }; });
  if (conRed() && !ENVIANDO) enviar(it).then(r => { if (r !== 'hecho') programar(); });
  else programar();
  return promesa;
}
async function enviar(it) {
  if (EN_VUELO.has(it.id)) return 'vuelo';
  EN_VUELO.add(it.id); if (!MANDANDO_DESDE) MANDANDO_DESDE = Date.now();
  pintarPildora();
  try {
    const j = await peticion('api', [it.accion, it.p], it.id, T.cola);
    if (ocupada(j)) { it.intentos = (it.intentos || 0) + 1; A.poner(it).catch(() => {}); return 'ocupada'; }
    await A.quitar(it.id).catch(() => {});
    PENDIENTES = Math.max(0, PENDIENTES - 1);
    const w = ESPERAN[it.id]; delete ESPERAN[it.id];
    if (w) w.ok(j);
    else if (j && j.ok === false) avisar('No se pudo guardar algo que hiciste sin conexión: ' + (j.error || 'sin motivo'), true);
    return 'hecho';
  } catch (e) {
    return 'red';
  } finally {
    EN_VUELO.delete(it.id); if (!EN_VUELO.size) MANDANDO_DESDE = 0;
    pintarPildora();
  }
}
function programar() { clearTimeout(T_SYNC); T_SYNC = setTimeout(() => sincronizar(), ESPERA_SYNC); ESPERA_SYNC = Math.min(ESPERA_SYNC * 2, 60000); }
/** Manda lo pendiente, en orden: si una no pasa, las de detrás esperan su turno. */
async function sincronizar(aMano) {
  if (ENVIANDO || !CFG) return;
  if (!conRed()) { if (aMano) avisar('Sin conexión: lo pendiente se mandará al volver la red'); pintarPildora(); return; }
  ENVIANDO = true; clearTimeout(T_SYNC);
  let corte = false;
  try {
    for (let vuelta = 0; vuelta < 40 && !corte; vuelta++) {
      const l = await A.salida().catch(() => []);
      PENDIENTES = l.length;
      const libres = l.filter(it => !EN_VUELO.has(it.id));
      if (!libres.length) break;
      for (const it of libres) {
        const r = await enviar(it);
        if (r !== 'hecho' && r !== 'vuelo') { corte = true; break; }
      }
    }
  } finally {
    ENVIANDO = false; pintarPildora();
    if (corte || PENDIENTES) { if (!EN_VUELO.size || corte) programar(); if (aMano && corte) avisar(SIN_SESION ? 'No llego a la Sede: toca el aviso de arriba para ver qué hacer' : 'No se pudo mandar todo: se reintenta solo', true); }
    else {
      ESPERA_SYNC = 4000;
      if (HUBO_ESPERA) { HUBO_ESPERA = false; setTimeout(refrescar, 400); }
      if (aMano) avisar('Todo mandado a la Sede');
    }
  }
}
function refrescar() { try { if (W.SEDE && W.SEDE.cargar) W.SEDE.cargar(true); } catch (e) { /* la Sede se refresca sola */ } }

/* ───────── La interfaz de la Sede ───────── */
async function bajarInterfaz() {
  const j = await peticion('app.bundle', [], '', T.interfaz);
  if (!j || !j.ok || !j.datos || !j.datos.html) throw fallo((j && j.error) || 'La Sede no mandó su interfaz', 'APP');
  const d = j.datos;
  const b = { html: d.html, sello: d.sello, etiqueta: d.etiqueta, diaEmpieza: d.diaEmpieza, lecturas: d.lecturas || [], cola: d.cola || [], guardada: Date.now() };
  await A.set('interfaz', b);
  return b;
}
async function buscarVersion(aMano) {
  ULTIMA_MIRADA = Date.now();
  try {
    const j = await peticion('app.version', [], '', T.version);
    if (!(j && j.ok && j.datos)) { if (aMano) avisar((j && j.error) || 'La Sede no contestó', true); return; }
    const b = await A.get('interfaz').catch(() => null);
    if (b && j.datos.sello === b.sello) { if (aMano) avisar('Ya tienes la última versión de la Sede'); return; }
    await bajarInterfaz();
    VERSION_NUEVA = true; pintarPildora();
    if (aMano) avisar('Versión nueva lista: toca el aviso de arriba para ponerla');
  } catch (e) { if (aMano) avisar(e.message, true); }
}
function meter(nodos, destino) {
  nodos.forEach(n => {
    if (n.nodeType === 1 && n.nodeName === 'SCRIPT') {
      const s = D.createElement('script');
      Array.prototype.forEach.call(n.attributes, at => s.setAttribute(at.name, at.value));
      s.text = n.textContent;
      destino.appendChild(s);   // un script en línea se ejecuta al insertarlo, en su orden
    } else if (n.nodeType === 1 && (n.nodeName === 'BASE' || n.nodeName === 'TITLE')) {
      /* fuera: en la aplicación, los enlaces de fuera se abren en Chrome */
    } else destino.appendChild(D.importNode(n, true));
  });
}
/** Lo leído de lo que la Sede ya no deja guardar en el aparato (lo dice su lista de lecturas) se borra del móvil. */
function limpiarLecturas() {
  if (!A.claves) return Promise.resolve(0);
  return A.claves().then(ks => Promise.all((ks || []).map(k => {
    const m = /^l\|([^|]*)\|/.exec(String(k));
    return m && !LECTURAS.has(m[1]) ? A.del(k).then(() => 1, () => 0) : 0;
  }))).then(l => l.reduce((a, b) => a + b, 0)).catch(() => 0);
}
function montar(b) {
  LECTURAS = new Set(b.lecturas || []); COLA = new Set(b.cola || []);
  limpiarLecturas();
  const q = new URLSearchParams(location.search);
  const inicio = { seccion: q.get('s') || 'mesa', pagina: q.get('p') || '', ymd: '', version: b.etiqueta || '', diaEmpieza: b.diaEmpieza || '06:30', datos: null };
  const html = String(b.html).replace('__INICIO_APP__', JSON.stringify(inicio).replace(/</g, '\\u003c'));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  ['cascara-estilo', 'cascara'].forEach(id => { const e = D.getElementById(id); if (e) e.remove(); });
  D.documentElement.setAttribute('data-app', '1');
  if (doc.documentElement.lang) D.documentElement.lang = doc.documentElement.lang;
  MONTADA = true;
  meter(Array.prototype.slice.call(doc.head.childNodes), D.head);
  meter(Array.prototype.slice.call(doc.body.childNodes), D.body);
  despuesDeMontar();
}

/* ───────── Lo de aplicación ───────── */
const ESTILO_APP = [
  'html[data-app]{-webkit-tap-highlight-color:transparent}',
  'html[data-app],html[data-app] body{overscroll-behavior:none}',
  'html[data-app] button,html[data-app] [data-acc],html[data-app] a{touch-action:manipulation}',
  '#app-pildora{position:fixed;z-index:95;left:50%;top:calc(env(safe-area-inset-top,0px) + 60px);transform:translateX(-50%);max-width:calc(100vw - 28px);box-sizing:border-box;',
  'padding:7px 15px;border-radius:999px;font:600 13px/1.25 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:.01em;color:#F1E8D2;',
  'background:rgba(30,34,41,.95);border:1px solid rgba(205,191,152,.6);box-shadow:0 8px 22px rgba(0,0,0,.28);cursor:pointer;text-align:center;-webkit-user-select:none;user-select:none}',
  '#app-pildora[hidden]{display:none}',
  '#app-pildora.oro{background:#B8924A;color:#16191E;border-color:#E7D5A0}',
  '#app-pildora.mal{background:#7A2430;color:#FBEDEF;border-color:#E3A5AE}',
  '@media (min-width:960px){#app-pildora{top:calc(env(safe-area-inset-top,0px) + 12px)}}',
].join('');
function pintarPildora() {
  const p = D.getElementById('app-pildora');
  if (!p) return;
  let t = '', c = '';
  if (!conRed()) t = 'Sin conexión' + (PENDIENTES ? ' · ' + PENDIENTES + (PENDIENTES === 1 ? ' cambio guardado' : ' cambios guardados') + ' en el móvil' : COPIA ? ' · lo guardado a las ' + hora(COPIA) : '');
  else if (SIN_SESION) { t = 'No llego a la Sede' + (PENDIENTES ? ' · ' + PENDIENTES + ' por mandar' : '') + ' · Toca para ver qué hacer'; c = 'mal'; }
  else if (PENDIENTES && EN_VUELO.size) {
    // «Mandando…» solo si tarda: lo normal es que se mande en un par de segundos sin decir nada
    if (Date.now() - MANDANDO_DESDE > 4000) t = 'Mandando ' + PENDIENTES + (PENDIENTES === 1 ? ' cambio' : ' cambios') + ' a la Sede…';
    else setTimeout(pintarPildora, 4100);
  }
  else if (PENDIENTES) t = PENDIENTES + (PENDIENTES === 1 ? ' cambio' : ' cambios') + ' por mandar · Toca para reintentar';
  else if (VERSION_NUEVA) { t = 'Versión nueva de la Sede · Toca para ponerla'; c = 'oro'; }
  else if (PROMPT && !esApp()) { t = 'Instalar la aplicación'; c = 'oro'; }
  p.textContent = t; p.className = c; p.hidden = !t;
}
function tocarPildora() {
  if (SIN_SESION && conRed()) {
    const html = '<h2>NO LLEGO A LA SEDE</h2><div class="desglose" style="margin:8px 0;line-height:1.5">' + AYUDA_SESION + ' Lo que tengas por mandar sigue guardado aquí y se manda solo en cuanto llegue.</div>' +
      '<div class="botones"><button class="boton" data-acc="app-sede">Abrir la Sede en Chrome</button><button class="boton sec" data-acc="app-reintentar">Reintentar</button></div>';
    if (W.SEDE && W.SEDE.modal) W.SEDE.modal(html); return;
  }
  if (VERSION_NUEVA && !PENDIENTES) { location.reload(); return; }
  if (PROMPT && !esApp() && !PENDIENTES && conRed()) { instalar(); return; }
  sincronizar(true);
}
function instalar() {
  if (!PROMPT) { avisar('Para instalarla: menú ⋮ de Chrome › «Instalar aplicación» (o «Añadir a pantalla de inicio»)'); return; }
  const p = PROMPT; PROMPT = null; pintarPildora();
  p.prompt();
  if (p.userChoice) p.userChoice.then(r => { if (r && r.outcome !== 'accepted') { PROMPT = p; pintarPildora(); } }).catch(() => {});
}
function colorBarra() {
  let m = D.querySelector('meta[name=theme-color]');
  if (!m) { m = D.createElement('meta'); m.name = 'theme-color'; D.head.appendChild(m); }
  const oscura = (D.body && D.body.classList.contains('terciopelo')) || !D.documentElement.classList.contains('catedral');
  m.content = oscura ? '#17100F' : '#3B4149';
}
function cerrarCapa() {
  const m = D.getElementById('modal');
  if (m && !m.hidden) { W.SEDE.cerrarModal(); return 'modal'; }
  const i = D.getElementById('indice');
  if (i && !i.hidden) { i.hidden = true; const v = D.getElementById('velo'); if (v) v.hidden = true; return 'otra'; }
  const mf = D.getElementById('menu-fab');
  if (mf) { mf.remove(); return 'otra'; }
  return '';
}
/** Atrás, como en una aplicación: primero cierra lo que esté abierto encima; si no, vuelve a la sección de antes; desde la primera, sale. */
function engancharAtras() {
  const S = () => W.__sede || {};
  const estado = () => ({ sede: 1, vista: S().vista || 'mesa', pagina: S().pagina || '' });
  const clave = () => (S().vista || '') + '|' + (S().pagina || '');
  let ultima = clave(), desdeAtras = false, ignorar = false;
  history.replaceState(estado(), '');
  setInterval(() => {
    const k = clave();
    if (k === ultima) return;
    ultima = k;
    if (!desdeAtras) history.pushState(estado(), '');
  }, 250);
  const modal = D.getElementById('modal');
  if (modal) new MutationObserver(() => {
    const abierto = !modal.hidden, st = history.state || {};
    if (abierto && !st.modal) history.pushState(Object.assign({}, st, { modal: 1 }), '');
    else if (!abierto && st.modal) { ignorar = true; history.back(); }
  }).observe(modal, { attributes: true, attributeFilter: ['hidden'] });
  W.addEventListener('popstate', ev => {
    if (ignorar) { ignorar = false; return; }
    const capa = cerrarCapa();
    if (capa === 'modal') return;
    if (capa === 'otra') { history.pushState(estado(), ''); return; }
    const st = ev.state;
    if (st && st.sede && st.vista && W.SEDE && W.SEDE.ir) {
      desdeAtras = true;
      try { S().pagina = st.pagina || ''; W.SEDE.ir(st.vista); } finally { ultima = clave(); desdeAtras = false; }
    }
  });
}
function despuesDeMontar() {
  const st = D.createElement('style'); st.id = 'app-estilo'; st.textContent = ESTILO_APP; D.head.appendChild(st);
  const p = D.createElement('div'); p.id = 'app-pildora'; p.hidden = true; p.setAttribute('role', 'status'); p.addEventListener('click', tocarPildora); D.body.appendChild(p);
  if (W.SEDE && W.SEDE.acciones) Object.assign(W.SEDE.acciones, {
    'app-sede': () => abrirSede(),
    'app-reintentar': () => { if (W.SEDE.cerrarModal) W.SEDE.cerrarModal(); tirarPuente(); sincronizar(true); refrescar(); },
  });
  colorBarra();
  new MutationObserver(colorBarra).observe(D.documentElement, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(colorBarra).observe(D.body, { attributes: true, attributeFilter: ['class'] });
  engancharAtras();
  // Los enlaces de fuera (Drive, Docs, Calendar…) se abren en Chrome, sin sacar la Sede de la aplicación
  D.addEventListener('click', ev => {
    const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (!a || ev.defaultPrevented) return;
    const href = a.getAttribute('href') || '';
    if (!href || /^(#|javascript:|mailto:|tel:|sms:|blob:|data:)/i.test(href)) return;
    let u; try { u = new URL(href, location.href); } catch (e) { return; }
    if (u.origin === location.origin) return;
    ev.preventDefault();
    W.open(u.href, '_blank', 'noopener');
  }, true);
  W.addEventListener('online', () => { pintarPildora(); sincronizar(); });
  W.addEventListener('offline', pintarPildora);
  D.addEventListener('visibilitychange', () => {
    if (D.hidden) { OCULTA_DESDE = Date.now(); return; }
    const larga = OCULTA_DESDE && Date.now() - OCULTA_DESDE > 10 * 60000;
    OCULTA_DESDE = 0;
    if (VERSION_NUEVA && larga && !PENDIENTES && !EN_VUELO.size) { location.reload(); return; }   // como una aplicación que se vuelve a abrir
    pintarPildora(); sincronizar();
    if (Date.now() - ULTIMA_MIRADA > 10 * 60000) buscarVersion();
  });
  pintarPildora();
}

/* ───────── La pantalla de la cáscara (antes de que esté la Sede) ───────── */
function cascara(estado, texto, botones) {
  const c = D.getElementById('cascara'); if (!c) return;
  c.classList.toggle('quieta', !!texto);
  D.getElementById('cascara-estado').textContent = estado || '';
  D.getElementById('cascara-texto').innerHTML = texto || '';
  const b = D.getElementById('cascara-botones'); b.innerHTML = '';
  (botones || []).forEach(x => { const e = D.createElement('button'); e.textContent = x.texto; if (x.sec) e.className = 'sec'; e.onclick = x.fn; b.appendChild(e); });
}
function pantallaSinSede() {
  cascara('Esta aplicación aún no sabe dónde está tu Sede.',
    '<ol><li>Abre la Santa Sede en Chrome, como siempre.</li><li>Ve a Ajustes › «La aplicación del móvil» y pulsa «Abrir la aplicación».</li>' +
    '<li>Se abrirá esta aplicación con tu Sede dentro. Para tenerla entre tus aplicaciones: el aviso «Instalar la aplicación» o el menú ⋮ de Chrome › «Instalar aplicación».</li></ol>',
    PROMPT && !esApp() ? [{ texto: 'Instalar ya', fn: instalar }] : []);
}
function pantallaError(e) {
  const sesion = e && e.tipo === 'SESION' && conRed();
  cascara('No he podido traer la Sede: ' + ((e && e.message) || e) + '.', !conRed() ? 'Este aparato está sin conexión. La primera vez hace falta internet; después, ya no.' : sesion ? AYUDA_SESION : '',
    [{ texto: 'Reintentar', fn: () => location.reload() }].concat(conRed() && CFG ? [{ texto: 'Abrir la Sede en Chrome', sec: true, fn: abrirSede }] : []));
}

/* ───────── Arranque ───────── */
W.addEventListener('beforeinstallprompt', ev => {
  ev.preventDefault(); PROMPT = ev; pintarPildora();
  if (!CFG && D.getElementById('cascara')) pantallaSinSede();
});
W.addEventListener('appinstalled', () => { PROMPT = null; pintarPildora(); avisar('Instalada: ya la tienes entre tus aplicaciones'); });
async function arrancar() {
  if ('serviceWorker' in navigator && !W.__PRUEBA_APP__) navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
  const nuevo = sedeDelEnlace();
  if (/[#&]sede=/.test(location.hash || '')) history.replaceState(null, '', location.pathname + location.search);   // el enlace no se queda en la barra
  CFG = await A.get('cfg').catch(() => null);
  if (CFG && !URL_SEDE.test(String(CFG.u || ''))) CFG = null;
  if (nuevo && !(CFG && CFG.u === nuevo.u)) {
    // Otra Sede: solo con tu permiso, y sin dejarle nada de la anterior
    if (!CFG || W.confirm('Esta aplicación ya estaba unida a tu Sede. ¿La une a la del enlace? Se borra todo lo guardado en este aparato.')) {
      if (CFG) { await A.vaciar().catch(() => {}); try { localStorage.clear(); } catch (e) { /* nada */ } }
      await A.set('cfg', nuevo).catch(() => {}); CFG = nuevo;
    }
  }
  if (!CFG) { pantallaSinSede(); return; }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  let b = await A.get('interfaz').catch(() => null);
  if (!b) {
    cascara(nuevo ? 'Preparando tu Sede por primera vez…' : 'Preparando la Sede…');
    try { b = await bajarInterfaz(); } catch (e) { pantallaError(e); return; }
  }
  montar(b);
  PENDIENTES = (await A.salida().catch(() => [])).length;
  pintarPildora();
  if (nuevo) setTimeout(() => avisar(esApp() ? 'Lista: la Sede ya está en tu aplicación' : 'Lista. Para tenerla como aplicación, toca «Instalar la aplicación» arriba (o menú ⋮ › «Instalar aplicación»)'), 1500);
  setTimeout(() => { sincronizar(); buscarVersion(); }, 2500);
}

W.SEDE_APP = {
  cascara: CASCARA,
  nombre: '',
  estado() {
    const b = [];
    b.push(!conRed() ? 'Sin conexión.' : SIN_SESION ? 'No llega a la Sede ahora mismo.' : PENDIENTES ? PENDIENTES + (PENDIENTES === 1 ? ' cambio por mandar.' : ' cambios por mandar.') : 'Todo mandado a la Sede.');
    if (VERSION_NUEVA) b.push('Hay una versión nueva lista: toca el aviso de arriba.');
    b.push('Cáscara ' + CASCARA + '.');
    return b.join(' ');
  },
  sincronizar: aMano => sincronizar(aMano),
  buscarVersion: aMano => buscarVersion(aMano),
  pendientes: () => PENDIENTES,
  instalar: instalar,
  _sinRed(v) { FORZAR_SIN_RED = !!v; pintarPildora(); if (!v) sincronizar(); },   // para probarla sin quitar la red
};
if (W.__PRUEBA_APP__) W.__APP_INTERNA__ = { arrancar, leer, encolar, sincronizar, enviar, sedeDelEnlace, montar, llamarServidor, peticion, tirarPuente, limpiarLecturas,
  estado: () => ({ CFG, PENDIENTES, COPIA, SIN_SESION, VERSION_NUEVA, LECTURAS, COLA, PUENTE }), poner: o => { if ('CFG' in o) CFG = o.CFG; if ('LECTURAS' in o) LECTURAS = new Set(o.LECTURAS); if ('COLA' in o) COLA = new Set(o.COLA); } };
else arrancar();
})();
