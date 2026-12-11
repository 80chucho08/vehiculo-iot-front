// Envío REST del modo REAL. Reutiliza el cliente de CONTROL (core/api.js → request) y las rutas verificadas en
// Swagger (core/config.js → ROUTES); no define contratos nuevos. Recibe todo por inyección (DIP) para probarlo
// sin red. Una respuesta HTTP 2xx significa ACEPTADO por la API, nunca "ejecutado": la ejecución la reporta el
// evento WSS (twin-sync.js).
import { EXCLUDED_CODES, MOTIONS, TOGGLES } from './twin-config.js';

/** Relaciona el catálogo real con los códigos que entiende el gemelo. Pura. */
export function mapCatalog(list) {
  const byCode = new Map();
  for (const c of Array.isArray(list) ? list : []) {
    if (!Number.isInteger(c?.id_comando) || !Number.isInteger(c?.codigo) || c.activo === false) continue;
    if ((c.tipo || 'fabrica') !== 'fabrica' || EXCLUDED_CODES.includes(c.codigo)) continue;
    if (!byCode.has(c.codigo)) byCode.set(c.codigo, c);
  }
  const known = [...Object.keys(MOTIONS), ...Object.keys(TOGGLES)].map(Number);
  const missing = known.filter((code) => !byCode.has(code));
  return { byCode, missing };
}

/**
 * @param {object} o
 * @param {(path:string, opts?:object)=>Promise<any>} o.request  core/api.js
 * @param {{commands:string, executeCommand:(id:number)=>string, stop:string}} o.routes
 * @param {number} [o.stopTimeoutMs] el backend espera el ACK del firmware hasta 3 s
 */
export function createTwinRest({ request, routes, stopTimeoutMs = 4500 }) {
  let catalog = { byCode: new Map(), missing: [] };
  let raw = [];

  return {
    async loadCatalog() {
      const r = await request(routes.commands);
      raw = Array.isArray(r?.comandos) ? r.comandos : [];
      catalog = mapCatalog(raw);
      return { list: raw, ...catalog };
    },
    get catalog() { return catalog; },
    get rawCatalog() { return raw; },
    supports(code) { return catalog.byCode.has(Number(code)); },
    /** POST …/comandos/{id}/ejecutar. Devuelve la respuesta (estado, id_solicitud) o lanza ApiError. */
    async execute(code, { signal } = {}) {
      const entry = catalog.byCode.get(Number(code));
      if (!entry) throw new Error(`El código ${code} no está en el catálogo real de la unidad.`);
      return request(routes.executeCommand(entry.id_comando), { method: 'POST', signal });
    },
    /** POST …/detener con tiempo límite propio. */
    async stop() {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(new DOMException('Tiempo agotado', 'TimeoutError')), stopTimeoutMs);
      try { return await request(routes.stop, { method: 'POST', signal: ctl.signal }); }
      finally { clearTimeout(timer); }
    }
  };
}
