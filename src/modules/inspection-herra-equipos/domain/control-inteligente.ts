/**
 * Control inteligente: al terminar una inspección, si una pregunta crítica no
 * cumple, el equipo no debe usarse y pasa a Inoperativo.
 *
 * - **Crítica** es la pregunta marcada «Obligatorio» en el constructor.
 * - **No cumple** es responder No, Malo, Mal o Mantenimiento. «No aplica» no
 *   es una falla, y una pregunta sin responder tampoco: que se respondan todas
 *   lo exige el formulario.
 * - Si el formato termina en una **conclusión** (la inspección frecuente de
 *   tecles: apto, mantenimiento o rechazado), manda la conclusión.
 * - En el SPCC se decide **por elemento**: una falla del conector no deja
 *   fuera de uso al arnés.
 *
 * TypeScript puro.
 */
import { claveDeCodigo } from './codigos-de-inspeccion';

export interface PreguntaDePlantilla {
  text: string;
  obligatorio?: boolean;
  responseConfig?: { type?: string };
}

export interface SeccionDePlantilla {
  title: string;
  questions?: PreguntaDePlantilla[];
  subsections?: SeccionDePlantilla[];
}

export interface FallaCritica {
  /** Título de la sección principal: en el SPCC, el elemento. */
  seccion: string;
  numero: number;
  pregunta: string;
  respuesta: string;
  observacion: string;
}

/** Los tipos de respuesta que dicen si algo cumple; un texto libre no. */
const TIPOS_EVALUABLES = new Set([
  'boolean',
  'si_no_na',
  'bien_mal',
  'bueno_malo_na',
  'operativo_mantenimiento',
]);

const RESPUESTAS_QUE_NO_CUMPLEN: Record<string, string> = {
  no: 'No',
  false: 'No',
  malo: 'Malo',
  mal: 'Mal',
  mantenimiento: 'Mantenimiento',
};

/** «No», «Malo», «Mal» o «Mantenimiento»; `null` si la respuesta cumple. */
export function respuestaQueNoCumple(valor: unknown): string | null {
  if (typeof valor !== 'string' && typeof valor !== 'boolean') return null;
  return RESPUESTAS_QUE_NO_CUMPLEN[String(valor).trim().toLowerCase()] ?? null;
}

/** Cómo queda un equipo que no debe usarse. */
export type EstadoDelControl = 'Inoperativo' | 'Mantenimiento';

/**
 * El estado que le toca al equipo; `null` si puede usarse.
 *
 * La conclusión la decide el inspector después de ver todos los ítems: un tecle
 * «Apto» puede tener anotado un mantenimiento menor. Otros formatos usan el
 * mismo campo para «¿Está fuera de servicio?» (sí/no): ahí no hay conclusión y
 * deciden las preguntas críticas.
 */
export function estadoDelControl(
  hayFalla: boolean,
  conclusion?: unknown,
): EstadoDelControl | null {
  const texto =
    typeof conclusion === 'string' ? conclusion.trim().toLowerCase() : '';
  if (texto === 'apto') return null;
  if (texto === 'mantenimiento') return 'Mantenimiento';
  if (texto === 'rechazado') return 'Inoperativo';
  return hayFalla ? 'Inoperativo' : null;
}

const esObjeto = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Las preguntas críticas que no cumplieron. Las respuestas se guardan como
 * `section_<i>.sub<j>.q<k>`, con el índice de cada una en la plantilla.
 */
export function fallasCriticas(
  secciones: readonly SeccionDePlantilla[],
  responses: unknown,
): FallaCritica[] {
  const fallas: FallaCritica[] = [];
  const recorrer = (
    seccion: SeccionDePlantilla,
    respuestas: unknown,
    raiz: string,
  ) => {
    if (!esObjeto(respuestas)) return;
    (seccion.questions ?? []).forEach((p, i) => {
      if (!p.obligatorio) return;
      if (!TIPOS_EVALUABLES.has(p.responseConfig?.type ?? '')) return;
      const r = respuestas[`q${i}`];
      if (!esObjeto(r)) return;
      const respuesta = respuestaQueNoCumple(r.value);
      if (!respuesta) return;
      fallas.push({
        seccion: raiz,
        numero: i + 1,
        pregunta: p.text.trim(),
        respuesta,
        observacion:
          typeof r.observacion === 'string' ? r.observacion.trim() : '',
      });
    });
    (seccion.subsections ?? []).forEach((s, j) =>
      recorrer(s, respuestas[`sub${j}`], raiz),
    );
  };
  if (!esObjeto(responses)) return fallas;
  secciones.forEach((s, i) =>
    recorrer(s, responses[`section_${i}`], s.title.trim()),
  );
  return fallas;
}

/**
 * Qué sección del SPCC revisa cada tipo de equipo. Se compara por el comienzo
 * del título: detrás llevan ejemplos entre paréntesis que se editan. Es la
 * misma tabla que `SpccElementos.ts` en el frontend.
 */
const SECCION_DE_TIPO: Record<string, string> = {
  Arnes: 'ARNES DE CUERPO ENTERO',
  Autoretractil: 'AUTORETRACTIL PERSONAL',
  Retractil: 'AUTORETRACTIL PERSONAL',
  ConectorTT: 'CONECTORES DE TEJIDO TRENZADO',
  ConectorAN: 'CONECTORES DE ANCLAJE',
};

const normalizar = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();

/** Si la plantilla revisa varios elementos, cada uno en su sección (SPCC). */
export const esPorElemento = (
  secciones: readonly SeccionDePlantilla[],
): boolean =>
  secciones.some((s) =>
    Object.values(SECCION_DE_TIPO).some((prefijo) =>
      normalizar(s.title).startsWith(prefijo),
    ),
  );

/** Las fallas que le tocan a un equipo: en el SPCC, solo las de su sección. */
export function fallasDelEquipo(
  fallas: readonly FallaCritica[],
  tipoEquipo: string,
  porElemento: boolean,
): FallaCritica[] {
  if (!porElemento) return [...fallas];
  const prefijo = SECCION_DE_TIPO[tipoEquipo];
  if (!prefijo) return [];
  return fallas.filter((f) => normalizar(f.seccion).startsWith(prefijo));
}

export interface EquipoConCodigo {
  codigo: string;
  codigoAntiguo?: string;
}

/**
 * El único equipo con ese código. Si dos lo comparten (pasa en el SPCC) no se
 * elige ninguno: dejar inoperativo al equivocado es peor que no reconocerlo.
 */
export function equipoPorCodigo<T extends EquipoConCodigo>(
  inventario: readonly T[],
  codigo: string,
): T | null {
  const clave = claveDeCodigo(codigo);
  if (!clave) return null;
  const conCodigo = inventario.filter((e) => claveDeCodigo(e.codigo) === clave);
  const candidatos = conCodigo.length
    ? conCodigo
    : inventario.filter((e) => claveDeCodigo(e.codigoAntiguo) === clave);
  return candidatos.length === 1 ? candidatos[0] : null;
}
