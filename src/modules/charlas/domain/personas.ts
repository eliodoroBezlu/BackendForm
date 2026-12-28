/**
 * Quién firma una lista y si cuenta para el alcance. TypeScript puro.
 */

/** Nombre corto de la empresa en la lista de asistencia. */
export const EMPRESA_TITULAR = 'MSC';

/**
 * Si una firma suma al alcance. El total es fijo (el personal del área), pero lo
 * cubre cualquiera de MSC que firme, aunque sea de otra área. Los de otras
 * empresas no suman.
 */
export const sumaAlAlcance = (
  persona: { persona: string; empresa?: string },
  grupo: readonly { trabajadorId: string }[],
): boolean =>
  persona.empresa?.trim().toUpperCase() === EMPRESA_TITULAR ||
  grupo.some((m) => `t:${m.trabajadorId}` === persona.persona);

/** El CI sin espacios ni puntos y en mayúsculas: `6.543.210 lp` → `6543210LP`. */
export const normalizarCi = (ci: string): string =>
  ci.toUpperCase().replace(/[^0-9A-Z]/g, '');

/**
 * Expresión que encuentra un carnet esté escrito como esté: en el padrón hay
 * `3994205-1B`, y quien firma puede poner `39942051b`.
 */
export const patronDeCi = (ci: string): string =>
  normalizarCi(ci).split('').join('[^0-9A-Za-z]*');

/** Sin tildes, en minúsculas y con espacios simples, para comparar nombres. */
export const sinTildes = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Expresión para buscar un texto sin que importen las tildes. */
export function patronSinTildes(texto: string): string {
  const variantes: Record<string, string> = {
    a: '[aá]',
    e: '[eé]',
    i: '[ií]',
    o: '[oó]',
    u: '[uúü]',
    n: '[nñ]',
  };
  return sinTildes(texto)
    .replace(/[.*+?^${}()|[\]\\]/g, (c) => `\\${c}`)
    .replace(/[aeioun]/g, (c) => variantes[c]);
}

/**
 * En el padrón también hay contratistas: su área dice «Contratista TESA». Se
 * muestran con su empresa y no cuentan como personal de la minera.
 */
export function empresaDelPadron(area: string | undefined): {
  empresa: string;
  esMinera: boolean;
} {
  const m = /^contratista\s+(.+)$/i.exec((area ?? '').trim());
  return m
    ? { empresa: m[1].trim(), esMinera: false }
    : { empresa: EMPRESA_TITULAR, esMinera: true };
}
