/**
 * De qué dato del equipo sale un campo de la cabecera de una plantilla
 * (`VerificationField.datoEquipo`).
 *
 * Antes el formulario lo adivinaba comparando la etiqueta del campo con
 * nombres de atributos («MARCA», «UBICACION», palabras en común con la
 * característica). Ahora la plantilla lo dice: «MARCA/MODELO» ← `marca_modelo`,
 * «RESPONSABLE» ← `responsables`, «VOLTAJE» ← `espec:voltaje`. Un campo sin
 * `datoEquipo` sigue con la heurística de siempre (plantillas viejas).
 *
 * El frontend tiene la misma lista en
 * `herra-equipos/domain/models/DatoEquipo.ts`.
 *
 * TypeScript puro.
 */

export const DATOS_FIJOS_EQUIPO = [
  'codigo',
  'placa',
  'rfid',
  'descripcion',
  'marca',
  'modelo',
  'marca_modelo',
  'num_serie',
  'tipo',
  'estado',
  'ubicacion',
  'area',
  'superintendencia',
  'gerencia',
  'responsables',
] as const;

export type DatoFijoEquipo = (typeof DATOS_FIJOS_EQUIPO)[number];

/** Prefijo de una característica del tipo: `espec:<clave>`. */
export const PREFIJO_CARACTERISTICA = 'espec:';

export const esDatoEquipoValido = (dato: string): boolean =>
  (DATOS_FIJOS_EQUIPO as readonly string[]).includes(dato) ||
  (dato.startsWith(PREFIJO_CARACTERISTICA) &&
    dato.length > PREFIJO_CARACTERISTICA.length);

/** La clave de la característica de un `espec:<clave>`, o `undefined`. */
export const claveDeCaracteristica = (dato: string): string | undefined =>
  dato.startsWith(PREFIJO_CARACTERISTICA)
    ? dato.slice(PREFIJO_CARACTERISTICA.length)
    : undefined;

/**
 * Los `espec:<clave>` de una plantilla que ninguno de sus tipos de equipo
 * tiene: el campo quedaría siempre vacío.
 */
export function caracteristicasInexistentes(
  datos: readonly (string | undefined)[],
  clavesDeLosTipos: ReadonlySet<string>,
): string[] {
  return datos
    .map((d) => (d ? claveDeCaracteristica(d) : undefined))
    .filter((c): c is string => !!c && !clavesDeLosTipos.has(c));
}
