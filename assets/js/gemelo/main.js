// Orquestador de gemelo.html (único módulo que conoce a todos). Conecta:
//   fuentes (joystick, gestos, giroscopio, voz) → input-controller → DEMO: twin-motion · REAL: twin-rest (REST)
//   WSS (core/ws.js) → twin-sync (validación) → twin-motion (solo REAL armado) → twin-scene (render)
// Reutiliza de CONTROL: core/api.js, core/ws.js, core/events.js, core/health.js, core/sesion.js, core/layout.js,
// core/selector-unidad.js y control/joystick.js. No cambia contratos ni la infraestructura.
import { APP_NAME, ROUTES, VEHICLE_ID } from '../core/config.js';
import { request } from '../core/api.js';
import { startHealthChecks } from '../core/health.js';
import { createWebSocket } from '../core/ws.js';
import { registerMessageHandler } from '../core/events.js';
import { montarNavegacion, montarCreditos } from '../core/layout.js';
import { montarSelectorUnidad } from '../core/selector-unidad.js';
import { alCambiarSesion, cerrarSesion, iniciarSesion, obtenerSesion, tokenActual } from '../core/sesion.js';
import { setupJoystick } from '../control/joystick.js';
import { JOINTS, MOTIONS, SAFETY, TOGGLES } from './twin-config.js';
import { createKinematics, RAD } from './twin-kinematics.js';
import { createTwinMotion, describeCode } from './twin-motion.js';
import { createTwinSync, KNOWN_TYPES } from './twin-sync.js';
import { createTwinRest } from './twin-rest.js';
import { createInputController, MODES } from './input-controller.js';
import { AI_PROVIDERS } from './fuentes-config.js';

const $ = (id) => document.getElementById(id);
const fmtMs = (ms) => (Number.isFinite(ms) ? `${Math.round(ms)} ms` : '—');

// ===================== registro =====================
const logList = $('twin-log');
function log(msg, nivel = 'info') {
  const li = document.createElement('li');
  li.dataset.nivel = nivel;
  li.textContent = `${new Date().toLocaleTimeString('es-MX', { hour12: false })} · ${msg}`;
  logList.prepend(li);
  while (logList.children.length > 150) logList.lastChild.remove();
  if (nivel === 'err') console.warn('[gemelo]', msg);
}

// ===================== cabecera, navegación, sesión =====================
montarNavegacion(document.querySelector('[data-nav]'), 'gemelo');
montarCreditos($('app-credits'));
void montarSelectorUnidad(document.querySelector('[data-selector-unidad]'));
document.title = `${APP_NAME} · Gemelo digital`;
$('real-vehicle').textContent = `ID ${VEHICLE_ID}`;

const settings = $('settings-sheet');
$('settings-open').addEventListener('click', () => settings.showModal());
document.querySelector('[data-close="settings-sheet"]').addEventListener('click', () => settings.close());

function renderSession() {
  const s = obtenerSesion();
  $('session-info').textContent = s ? `Sesión: ${s.usuario.nombre} (${s.usuario.rol}).` : 'Sin sesión: DEMO funciona sin cuenta; REAL y la voz la necesitan.';
  $('login-form').hidden = Boolean(s);
  $('logout').hidden = !s;
}
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.currentTarget.querySelector('button');
  btn.disabled = true;
  try {
    await iniciarSesion($('login-email').value.trim(), $('login-password').value);
    $('login-password').value = '';
    log('Sesión iniciada.', 'ok');
  } catch (err) { log(`No se pudo iniciar sesión: ${err.message}`, 'err'); }
  finally { btn.disabled = false; }
});
$('logout').addEventListener('click', async () => { await cerrarSesion(); log('Sesión cerrada.', 'info'); });

// ===================== núcleo (antes que cualquier render) =====================
const kin = createKinematics();
const motion = createTwinMotion({ kinematics: kin });
const sync = createTwinSync({ vehicleId: VEHICLE_ID });
const rest = createTwinRest({ request, routes: ROUTES });
let poseKnown = true;

// ===================== estado de servicios =====================
const health = { api: null, db: null, ws: 'Conectando', wsOk: false, device: null };
function setCard(id, estado, texto) {
  const card = $(id);
  card.dataset.estado = estado;
  card.querySelector('p').textContent = texto;
}
startHealthChecks((which, r) => {
  if (which === 'api') {
    health.api = r.checking ? null : Boolean(r.ok);
    setCard('api-status', r.checking ? 'cargando' : r.ok ? 'ok' : 'error', r.checking ? 'Comprobando' : r.ok ? 'En línea' : 'Sin conexión');
  } else {
    health.db = r.ok ? true : r.unknown ? null : false;
    // Sin evidencia no se afirma nada: "Sin verificar".
    setCard('db-status', r.ok ? 'ok' : r.unknown ? 'cargando' : 'error', r.ok ? 'Conectada' : r.unknown ? 'Sin verificar' : 'No disponible');
  }
  renderRequirements();
});

// ===================== núcleo del gemelo =====================

function canArm() {
  const reqs = requirements();
  const missing = reqs.filter((r) => !r.ok);
  return missing.length ? { ok: false, reason: `falta ${missing.map((r) => r.text.toLowerCase()).join(', ')}` } : { ok: true };
}
function requirements() {
  return [
    { ok: Boolean(tokenActual()), text: 'Sesión iniciada' },
    { ok: rest.catalog.byCode.size > 0, text: 'Catálogo real cargado' },
    { ok: health.api === true, text: 'API en línea' },
    { ok: health.wsOk, text: 'WSS en línea' },
    { ok: $('real-safety').checked, text: 'Verificación física confirmada' }
  ];
}
function renderRequirements() {
  const ul = $('real-reqs');
  ul.replaceChildren(...requirements().map((r) => { const li = document.createElement('li'); li.dataset.ok = String(r.ok); li.textContent = r.text; return li; }));
}
$('real-safety').addEventListener('change', renderRequirements);

const controller = createInputController({ motion, rest, sync, canArm, log, onChange: renderControllerState });

function label(code) { return code === 0 ? 'DETENER' : describeCode(code)?.label ?? `código ${code}`; }
function renderControllerState(s = controller.state) {
  const real = s.mode === MODES.REAL;
  $('mode-demo').setAttribute('aria-checked', String(!real));
  $('mode-real').setAttribute('aria-checked', String(real));
  $('real-panel').hidden = !real;
  $('real-armed').textContent = s.armed ? 'ARMADO' : 'DESARMADO';
  $('real-armed').dataset.armado = String(s.armed);
  const hm = $('hud-mode');
  hm.textContent = real ? (s.armed ? 'REAL · ARMADO' : 'REAL · desarmado') : 'DEMO';
  hm.dataset.modo = s.mode; hm.dataset.armado = String(s.armed);
  $('hud-source').textContent = `Fuente: ${s.source}`;
  $('st-requested').textContent = s.requested ? `${label(s.requested.code)} · ${s.requested.source}` : '—';
  $('st-accepted').textContent = s.accepted ? `${label(s.accepted.code)} · ${s.accepted.estado}${s.accepted.latencyMs ? ` · ${fmtMs(s.accepted.latencyMs)}` : ''}` : '—';
  $('st-reported').textContent = s.reported ? `${label(s.reported.code)} · ${s.reported.phase}` : real ? 'esperando evento WSS' : '—';
  $('st-stop').textContent = s.stop ? `${s.stop.state} · ${s.stop.reason}` : '—';
  if (s.requested) $('hud-last').textContent = `${label(s.requested.code)} (${s.requested.source})`;
  $('joints-list').toggleAttribute('inert', real && s.armed);
  renderRequirements();
}

$('mode-demo').addEventListener('click', () => controller.setMode(MODES.DEMO));
$('mode-real').addEventListener('click', () => {
  controller.setMode(MODES.REAL);
  setPoseKnown(false, 'Al entrar a REAL la pose física no se conoce: alinea el vehículo con la pose inicial y pulsa «Pose inicial».');
  if (tokenActual() && !rest.catalog.byCode.size) void loadCatalog();
});
$('real-arm').addEventListener('click', () => controller.arm());
$('real-disarm').addEventListener('click', () => { controller.disarm('desarme manual'); void controller.stop('desarme manual'); });
$('stop-button').addEventListener('click', () => controller.stop('botón DETENER'));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) void controller.stop('tecla Esc'); });

function setPoseKnown(known, why = '') {
  poseKnown = known;
  const el = $('hud-pose');
  el.dataset.pose = known ? 'estimada' : 'desconocida';
  el.textContent = known ? 'Pose estimada' : 'Pose desconocida';
  if (why) log(why, known ? 'info' : 'warn');
}

// ===================== catálogo real =====================
async function loadCatalog() {
  try {
    const r = await rest.loadCatalog();
    sync.setCatalog(r.list);
    log(`Catálogo real: ${r.byCode.size} comandos · ${[...r.byCode.values()].map((c) => `${c.codigo}=${c.nombre}`).join(', ')}`, 'ok');
    if (r.missing.length) log(`Códigos sin comando en esta unidad (se rechazarán): ${r.missing.join(', ')}`, 'warn');
  } catch (e) { log(`No se pudo cargar el catálogo real: ${e.message}`, 'err'); }
  renderRequirements();
}
alCambiarSesion((s) => {
  renderSession();
  if (s) void loadCatalog();
  else { controller.disarm('sesión cerrada'); renderRequirements(); }
});
renderSession();
if (tokenActual()) void loadCatalog();

// ===================== WSS =====================
let lastWsOk = false;
let lastLatency = null;
const wsContext = {
  setStatus(text, estado) {
    health.wsOk = estado === 'ok';
    setCard('ws-status', estado === 'ok' ? 'ok' : estado === 'cargando' ? 'cargando' : 'error', text);
    if (lastWsOk && !health.wsOk) {
      // Solo afecta a REAL: en DEMO el simulador no depende del WSS.
      if (controller.state.mode === MODES.REAL) {
        controller.connectionLost(`WSS ${text.toLowerCase()}`);
        setPoseKnown(false, 'Se perdió el WSS: la pose real ya no se puede seguir.');
      }
    }
    if (!lastWsOk && health.wsOk && wsEverOpened) {
      sync.resetPending(); // reconexión: nada pendiente se reproduce
      log('WSS reconectado. No se reproducen órdenes antiguas; rearme manual requerido.', 'warn');
    }
    if (health.wsOk) wsEverOpened = true;
    lastWsOk = health.wsOk;
    renderRequirements();
  },
  logUnknownEvent(m) { log(`Evento ignorado: ${m?.motivo || m?.error || m?.tipo || 'desconocido'}`, 'info'); },
  logEvent() {},
  logAction(msg, nivel) { log(msg, nivel === 'error' ? 'err' : nivel); },
  setVehicleName(name) { $('vehicle-name').textContent = `${name} · ID ${VEHICLE_ID}`; $('real-vehicle').textContent = `${name} (ID ${VEHICLE_ID})`; },
  setBackendConnectivity(c) { health.device = c; },
  demoCompleted() {}, demoEnded() {}, notifyDemoStateUnknown() {},
  onAccesoDenegado(e) { log(`WSS sin acceso a la unidad ${VEHICLE_ID} (${e?.status ?? e?.codigo ?? ''}). Inicia sesión con una cuenta autorizada.`, 'err'); }
};
let wsEverOpened = false;

function onWsMessage(message) {
  const receivedAt = performance.now();
  const r = sync.classify(message, receivedAt);
  const real = controller.state.mode === MODES.REAL;
  switch (r.action) {
    case 'state':
      if (message.estado?.[0]?.vehiculo) wsContext.setVehicleName(message.estado[0].vehiculo);
      log(`Telemetría inicial: último comando registrado ${r.lastCommand ?? '—'} (no es pose medida).`, 'info');
      if (real) setPoseKnown(false);
      return;
    case 'device':
      log(`El vehículo se ${r.connected ? 'conectó' : 'desconectó'} del servidor.`, r.connected ? 'ok' : 'warn');
      health.device = r.connected;
      return;
    case 'dispatch':
      log(`WSS: orden ${label(r.code)} despachada (aún no ejecutada).`, 'info');
      return;
    case 'ignore':
      log(`WSS ignorado: ${r.reason}`, 'info');
      return;
    case 'info':
      return;
    default: break;
  }
  // motion | stop | toggle (eventos de ejecución reportada)
  const fuente = r.own ? 'propio' : 'externo';
  if (!real) { log(`WSS ${r.phase}: ${label(r.code)} (${fuente}). En DEMO no mueve el gemelo.`, 'info'); return; }
  if (r.action === 'stop') {
    motion.stop('DETENER reportado por WSS', receivedAt);
  } else if (!controller.state.armed && r.own) {
    log(`WSS: ${label(r.code)} llegó con el sistema desarmado; no se anima.`, 'warn');
    return;
  } else {
    // Externo (p. ej. Postman) o propio: el gemelo REAL refleja lo que el vehículo REPORTA hacer.
    motion.start({ code: r.code, durationMs: r.own ? Math.min(r.durationMs, SAFETY.maxMoveMs) : r.durationMs, origin: `WSS ${fuente}`, now: receivedAt, requestId: r.requestId });
  }
  controller.reported({ code: r.code, phase: `${r.phase} · ${fuente}`, firmware: r.firmware });
  log(`WSS ${r.phase}: ${label(r.code)} (${fuente}${r.latencyMs ? `, API→WSS ${fmtMs(r.latencyMs)}` : ''}).`, r.firmware ? 'ok' : 'warn');
  // Latencia recepción → renderizado: el siguiente cuadro dibujado ya contiene la nueva pose.
  scene?.nextFrame().then((t) => { lastLatency = t - receivedAt; });
}
for (const tipo of KNOWN_TYPES) registerMessageHandler(tipo, onWsMessage);
createWebSocket(wsContext);

// ===================== fuentes de entrada =====================
const emitFrom = (source) => (intent) => controller.intent(source, intent);

// Joystick: se reutiliza control/joystick.js con un adaptador hacia el controlador común.
const ALL_CODES = [...Object.keys(MOTIONS), ...Object.keys(TOGGLES)].map((c) => ({ codigo: Number(c), activo: true }));
const joystickCatalog = () => (controller.state.mode === MODES.REAL && rest.rawCatalog.length ? rest.rawCatalog : ALL_CODES);
const joystickCommands = {
  enviarComando: (code) => controller.intent('joystick', { type: 'move', code }),
  detener: (reason) => controller.intent('joystick', { type: 'stop', reason: `joystick: ${reason}` })
};
setupJoystick($('joy-orugas'), $('joy-orugas-knob'), joystickCommands, joystickCatalog, { arriba: 12, abajo: 10, izquierda: 4, derecha: 2 });
setupJoystick($('joy-pala'), $('joy-pala-knob'), joystickCommands, joystickCatalog, { arriba: 1, abajo: 3, izquierda: 11, derecha: 9 });
$('toggles').replaceChildren(...Object.entries(TOGGLES).map(([code, t]) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'tecla'; b.textContent = t.label;
  b.addEventListener('click', () => controller.intent('joystick', { type: 'toggle', code: Number(code) }));
  return b;
}));

const sourceFactories = {
  joystick: async () => ({ name: 'joystick', activate() {}, deactivate() {} }),
  gestos: async () => (await import('./fuentes/gestos-source.js')).createGestosSource({
    els: { video: $('gest-video'), status: $('gest-status'), invert: $('gest-invert') }, emit: emitFrom('gestos'), log
  }),
  giroscopio: async () => (await import('./fuentes/giroscopio-source.js')).createGiroscopioSource({
    els: { status: $('giro-status'), calibrate: $('giro-calibrate'), readings: $('giro-readings') }, emit: emitFrom('giroscopio'), log
  }),
  voz: async () => (await import('./fuentes/voz-source.js')).createVozSource({
    els: { status: $('voz-status'), record: $('voz-record'), recordLabel: $('voz-record-label'), finish: $('voz-finish'), cancel: $('voz-cancel'), wave: $('voz-wave'), progress: $('voz-progress'), time: $('voz-time'), text: $('voz-text'), send: $('voz-send'), provider: $('voz-provider'), proposal: $('voz-proposal'), confirm: $('voz-confirm'), discard: $('voz-discard') },
    emit: emitFrom('voz'), log, getToken: tokenActual
  })
};
$('voz-provider').replaceChildren(...AI_PROVIDERS.map((p) => new Option(p.etiqueta, p.id)));
const sources = {};
let activeSource = null;
async function selectSource(name) {
  controller.setSource(name); // DETENER al cambiar
  for (const tab of document.querySelectorAll('[data-source]')) {
    const on = tab.dataset.source === name;
    tab.setAttribute('aria-selected', String(on));
    $(`src-${tab.dataset.source}`).hidden = !on;
  }
  if (activeSource && activeSource.name !== name) activeSource.deactivate();
  try {
    sources[name] ??= await sourceFactories[name]();
    activeSource = sources[name];
    await activeSource.activate();
  } catch (e) { log(`No se pudo activar ${name}: ${e.message}`, 'err'); }
}
for (const tab of document.querySelectorAll('[data-source]')) tab.addEventListener('click', () => void selectSource(tab.dataset.source));

// ===================== prueba de articulaciones (DEMO) =====================
const jointInputs = {};
$('joints-list').replaceChildren(...Object.entries(JOINTS).map(([name, j]) => {
  const row = document.createElement('label');
  row.className = 'joint-row';
  const t = document.createElement('span'); t.textContent = `${j.label} (${j.minDeg}° … ${j.maxDeg}°)`;
  const out = document.createElement('output'); out.textContent = `${j.initDeg}°`;
  const input = document.createElement('input');
  Object.assign(input, { type: 'range', min: j.minDeg, max: j.maxDeg, step: 1, value: j.initDeg });
  input.setAttribute('aria-label', `${j.label} en grados`);
  input.addEventListener('input', () => {
    if (controller.state.mode === MODES.REAL) return;
    motion.stop('prueba de articulación', performance.now());
    kin.setJoint(name, Number(input.value) * RAD);
  });
  jointInputs[name] = { input, out };
  row.append(t, out, input);
  return row;
}));
// Pose inicial: regresa SOLO el modelo 3D (grúa, cabina y posición) a la pose básica. Antes detiene todo; el
// vehículo físico no se mueve. En REAL sirve para realinear el gemelo cuando acomodas la grúa real a mano.
function poseInicial() {
  void controller.stop('pose inicial');
  motion.reset();
  setPoseKnown(true, 'Pose inicial: el modelo volvió a la posición básica (el vehículo físico no se mueve).');
}
$('pose-reset').addEventListener('click', poseInicial);
$('pose-home').addEventListener('click', poseInicial);

// ===================== visor 3D =====================
let scene = null;
let hudAt = 0;
function onTick(dt, now) {
  for (const ev of motion.step(dt, now)) {
    if (ev.type === 'limit') log(`Límite alcanzado (${ev.kind}): movimiento detenido en el gemelo.`, 'warn');
    if (ev.type === 'deadline') log(`Duración autorizada vencida: ${label(ev.code)} detenido en el gemelo.`, 'info');
  }
  const pose = kin.pose;
  scene.setPose(pose);
  const st = motion.status;
  scene.setLamp(st.lamp);
  if (now - hudAt > 120) {
    hudAt = now;
    $('hud-active').textContent = st.active ? `${st.active.label} · ${st.active.origin}` : `detenido${st.lastStop ? ` (${st.lastStop.reason})` : ''}`;
    $('hud-fps').textContent = `${Math.round(scene.fps)} FPS`;
    $('hud-latency').textContent = `evento→render ${fmtMs(lastLatency)}`;
    for (const [name, { input, out }] of Object.entries(jointInputs)) {
      const deg = pose[name] / RAD;
      out.textContent = `${deg.toFixed(0)}°`;
      if (document.activeElement !== input) input.value = String(Math.round(deg));
    }
  }
}

(async () => {
  try {
    const { createTwinScene } = await import('./twin-scene.js');
    scene = createTwinScene($('twin-container'), { onTick });
    $('twin-loading').hidden = true;
    const s = scene.stats();
    log(`Modelo listo: ${s.meshes} mallas, ${s.triangles.toLocaleString('es-MX')} triángulos (procedural, sin GLB).`, 'ok');
    // Depuración y Prueba D: `gemelo.simularWss({...})` inyecta un evento sintético por el MISMO camino que el WSS real.
    window.gemelo = { kin, motion, sync, controller, scene, nodes: scene.nodes, simularWss: (m) => onWsMessage(m) };
  } catch (e) {
    const box = $('twin-loading');
    box.dataset.estado = 'error';
    $('twin-loading-text').textContent = `No se pudo cargar el visor 3D (${e.message}). El control sigue disponible.`;
    log(`Visor 3D: ${e.message}`, 'err');
  }
})();
$('view-reset').addEventListener('click', () => scene?.resetView());
$('axes-toggle').addEventListener('change', (e) => scene?.setAxesVisible(e.target.checked));
const fsTarget = $('twin-container');
if (!fsTarget.requestFullscreen) $('view-fullscreen').hidden = true;
$('view-fullscreen').addEventListener('click', () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void fsTarget.requestFullscreen().catch((e) => log(`Pantalla completa no disponible: ${e.message}`, 'err'));
});

renderControllerState();
log('DEMO activo: las órdenes solo mueven el simulador; no sale tráfico físico.', 'info');
