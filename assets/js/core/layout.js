// Piezas de interfaz compartidas por todas las páginas: navegación y créditos.
import { PAGINAS, MODULOS, AUTOR_NOMBRE, MATRICULA, ANIO, PARAMETROS_PERSISTENTES } from './config.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// Trazos de 24x24 (stroke). Agrega aquí el icono de cada página nueva.
const ICONOS = Object.freeze({
  control: ['M6 12h4', 'M8 10v4', 'M15 13h.01', 'M18 11h.01', 'M17.3 5H6.7a4 4 0 0 0-4 3.6l-.7 6.9A2.7 2.7 0 0 0 4.7 18.5c1 0 1.9-.6 2.4-1.5L8 15h8l.9 2c.5.9 1.4 1.5 2.4 1.5a2.7 2.7 0 0 0 2.7-3l-.7-6.9A4 4 0 0 0 17.3 5Z'],
  eventos: ['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3 6h.01', 'M3 12h.01', 'M3 18h.01'],
  monitoreo: ['M3 12h4l3 8 4-16 3 8h4'],
  cerrar: ['M6 6l12 12', 'M18 6 6 18'],
  catalogo: ['M3 7h18', 'M5 7l1.5-3h11L19 7', 'M5 7v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7', 'M9 11a3 3 0 0 0 6 0'],
  gemelo: ['M12 2.5 20.5 7v10L12 21.5 3.5 17V7Z', 'M3.5 7 12 11.5 20.5 7', 'M12 11.5v10'],
  modulos: ['M4 4h6v6H4Z', 'M14 4h6v6h-6Z', 'M4 14h6v6H4Z', 'M14 14h6v6h-6Z'],
  vision: ['M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'],
  sensores: ['M8 2.5h8a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5Z', 'M11 18h2', 'M3 9c-.8 1.9-.8 4.1 0 6', 'M21 9c.8 1.9.8 4.1 0 6'],
  voz: ['M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z', 'M19 11a7 7 0 0 1-14 0', 'M12 18v3'],
  externo: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'],
  administracion: ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z']
});

/** Añade a un href relativo los parámetros que deben sobrevivir a la navegación (unidad elegida, API local). */
export function conParametros(href, extra = {}) {
  const url = new URL(href, location.href);
  const actuales = new URLSearchParams(location.search);
  for (const clave of PARAMETROS_PERSISTENTES) {
    const valor = actuales.get(clave);
    if (valor) url.searchParams.set(clave, valor);
  }
  for (const [clave, valor] of Object.entries(extra)) url.searchParams.set(clave, String(valor));
  return `${url.pathname.split('/').pop()}${url.search}${url.hash}`;
}

export function crearIcono(nombre) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('icono');
  for (const d of ICONOS[nombre] || ICONOS.eventos) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

/**
 * Rellena un <nav data-nav> con enlaces a las demás páginas de PAGINAS.
 * La página actual se omite para ahorrar espacio en la barra superior.
 * Opciones: { mostrarEtiqueta: boolean } para enseñar el texto junto al icono.
 */
export function montarNavegacion(contenedor, paginaActual, { mostrarEtiqueta = false } = {}) {
  if (!contenedor) return;
  const enlaces = PAGINAS.filter((pagina) => pagina.id !== paginaActual).map((pagina) => {
    const enlace = document.createElement('a');
    enlace.className = 'nav-link';
    enlace.href = conParametros(pagina.href); // relativa: funciona en la raíz y en subrutas (/control-iot/)
    enlace.dataset.pagina = pagina.id;
    enlace.setAttribute('aria-label', pagina.etiqueta);
    enlace.title = pagina.etiqueta;
    enlace.append(crearIcono(pagina.icono));
    if (mostrarEtiqueta) {
      const texto = document.createElement('span');
      texto.className = 'nav-label';
      texto.textContent = pagina.etiqueta;
      enlace.append(texto);
    }
    return enlace;
  });
  contenedor.replaceChildren(...enlaces, crearBotonModulos(paginaActual));
}

let hojaModulos = null;
/** Botón «Módulos»: abre una hoja con acceso a todas las prácticas que se controlan desde CONTROL. */
function crearBotonModulos(paginaActual) {
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = 'nav-link nav-modulos';
  boton.setAttribute('aria-label', 'Módulos: gemelo 3D, visión, sensores y voz');
  boton.title = 'Módulos';
  boton.setAttribute('aria-haspopup', 'dialog');
  const texto = document.createElement('span');
  texto.className = 'nav-label';
  texto.textContent = 'Módulos';
  boton.append(crearIcono('modulos'), texto);
  boton.addEventListener('click', () => {
    hojaModulos ??= crearHojaModulos(paginaActual);
    hojaModulos.showModal();
  });
  return boton;
}

function crearHojaModulos(paginaActual) {
  const hoja = document.createElement('dialog');
  hoja.className = 'sheet vidrio hoja-modulos';
  hoja.setAttribute('aria-labelledby', 'hoja-modulos-titulo');
  const cerrar = document.createElement('button');
  cerrar.type = 'button'; cerrar.className = 'sheet-close'; cerrar.setAttribute('aria-label', 'Cerrar módulos');
  cerrar.append(crearIcono('cerrar'));
  cerrar.addEventListener('click', () => hoja.close());
  const titulo = document.createElement('h2');
  titulo.id = 'hoja-modulos-titulo'; titulo.textContent = 'Módulos y páginas';
  const nota = document.createElement('p');
  nota.className = 'modulos-nota';
  nota.textContent = 'Las prácticas externas abren su propia página y piden iniciar sesión con la misma cuenta.';
  const item = (m, externo) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.className = 'modulo-enlace';
    a.href = externo ? m.href : conParametros(m.href);
    if (externo) a.rel = 'noopener';
    if (m.id === paginaActual) a.setAttribute('aria-current', 'page');
    const cuerpo = document.createElement('span');
    cuerpo.className = 'modulo-texto';
    const nombre = document.createElement('strong'); nombre.textContent = m.etiqueta;
    cuerpo.append(nombre);
    if (m.detalle) { const detalle = document.createElement('small'); detalle.textContent = m.detalle; cuerpo.append(detalle); }
    a.append(crearIcono(m.icono), cuerpo);
    if (externo) { const ext = crearIcono('externo'); ext.classList.add('modulo-externo'); a.append(ext); }
    li.append(a);
    return li;
  };
  const lista = document.createElement('ul');
  lista.className = 'modulos-lista';
  lista.append(...MODULOS.map((m) => item(m, m.externo)));
  // En pantallas angostas los íconos de páginas no caben en la barra: aquí quedan todas.
  const subtitulo = document.createElement('h3');
  subtitulo.className = 'modulos-subtitulo';
  subtitulo.textContent = 'Páginas de CONTROL';
  const paginas = document.createElement('ul');
  paginas.className = 'modulos-lista modulos-paginas';
  paginas.append(...PAGINAS.filter((p) => p.id !== 'gemelo').map((p) => item(p, false)));
  hoja.append(cerrar, titulo, nota, lista, subtitulo, paginas);
  hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); }); // clic fuera = cerrar
  document.body.append(hoja);
  return hoja;
}

export function textoCreditos() {
  return `Desarrollado por ${AUTOR_NOMBRE} · ${MATRICULA} · ${ANIO}`;
}

export function montarCreditos(elemento) {
  if (elemento) elemento.textContent = textoCreditos();
}
