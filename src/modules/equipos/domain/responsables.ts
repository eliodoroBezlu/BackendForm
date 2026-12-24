/**
 * Los responsables de un equipo: una lista de personas.
 *
 * Cada una es `{ trabajador_id?, nombre }`:
 *   - del padrón: con `trabajador_id` (el vínculo) y el `nombre` del momento
 *     (para mostrar rápido y conservar la historia);
 *   - texto libre: solo `nombre` («GEO AGUAS», «Contratista TESA», «TALLER»).
 *
 * En el Excel del inventario siguen siendo **una sola columna** con los
 * nombres separados por « / » («Gomez Velasco Limbert / Viñola Vargas Jose
 * Luis»): el importador la separa y busca a cada uno en el padrón, y el
 * exportador vuelve a juntar los nombres. El archivo va y vuelve sin cambiar
 * de forma.
 *
 * TypeScript puro.
 */

export interface Responsable {
  trabajador_id?: string;
  nombre: string;
}

/** Lo que se acepta al limpiar: el vínculo puede venir como texto u ObjectId. */
export interface ResponsableEntrada {
  trabajador_id?: string | { toString(): string };
  nombre: string;
}

/** Separador entre personas en la columna del Excel. */
export const SEPARADOR_RESPONSABLES = ' / ';

export const MAX_RESPONSABLES = 10;
export const MAX_LARGO_RESPONSABLE = 120;

/** Misma persona escrita distinto: sin tildes, mayúsculas ni espacios de más. */
export const claveDeNombre = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

const limpiarNombre = (t: unknown): string =>
  String(t ?? '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Sin vacíos y sin repetidos, en el mismo orden. Dos entradas son la misma
 * persona si comparten `trabajador_id`, o, sin vínculo, si se llaman igual
 * (ignorando mayúsculas y tildes). Acepta también nombres sueltos (la forma
 * vieja del campo).
 */
export function limpiarResponsables(
  lista: readonly (ResponsableEntrada | string)[] = [],
): Responsable[] {
  const vistos = new Set<string>();
  const limpios: Responsable[] = [];
  for (const crudo of lista) {
    const r: Responsable =
      typeof crudo === 'string'
        ? { nombre: limpiarNombre(crudo) }
        : {
            nombre: limpiarNombre(crudo?.nombre),
            ...(crudo?.trabajador_id && {
              trabajador_id: String(crudo.trabajador_id),
            }),
          };
    if (!r.nombre) continue;
    const claves = [
      r.trabajador_id ? `id:${r.trabajador_id}` : undefined,
      `nombre:${claveDeNombre(r.nombre)}`,
    ].filter((c): c is string => !!c);
    if (claves.some((c) => vistos.has(c))) continue;
    claves.forEach((c) => vistos.add(c));
    limpios.push(r);
  }
  return limpios;
}

/** La celda «Responsable» del Excel → los nombres. */
export const separarResponsables = (texto?: string): string[] =>
  limpiarResponsables((texto ?? '').split('/')).map((r) => r.nombre);

/** La lista → la celda «Responsable» del Excel. */
export const unirResponsables = (
  lista?: readonly (ResponsableEntrada | string)[],
): string =>
  limpiarResponsables(lista ?? [])
    .map((r) => r.nombre)
    .join(SEPARADOR_RESPONSABLES);
