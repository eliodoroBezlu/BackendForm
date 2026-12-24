/**
 * Control de usos de una plantilla: «cada N inspecciones de esta plantilla, el
 * equipo exige la plantilla siguiente». El caso que lo originó son los
 * tecles: seis pre-usos (F24) y luego la inspección frecuente (F25), que
 * vuelve a poner la cuenta en cero.
 *
 * Antes la regla vivía en el código (`TemplateConfigService` y una lista fija
 * en el frontend); ahora la escribe quien administra la plantilla en el
 * constructor, y sirve para cualquier pareja de plantillas.
 *
 * TypeScript puro: sin Nest, sin Mongoose.
 */
export interface ControlDeUsos {
  activo: boolean;
  /** Cuántas inspecciones de esta plantilla antes de exigir la siguiente. */
  usos: number;
  /** Código de la plantilla que se exige al llegar a `usos` y que reinicia la cuenta. */
  plantillaSiguiente: string;
}

export const USOS_MAXIMOS = 100;

/**
 * La identidad del equipo en la cuenta: su código sin espacios y en
 * mayúsculas. «710 HS 182» y «710hs182» son el mismo tecle.
 */
export const normalizarCodigoEquipo = (codigo: string): string =>
  codigo.replace(/\s+/g, '').toUpperCase();

/** El problema de la regla, o `null` si está bien. */
export function problemaDeControlDeUsos(
  control: ControlDeUsos | undefined,
  codigoPropio: string,
): string | null {
  if (!control?.activo) return null;
  if (
    !Number.isInteger(control.usos) ||
    control.usos < 1 ||
    control.usos > USOS_MAXIMOS
  ) {
    return `El control de usos necesita un número entero de usos entre 1 y ${USOS_MAXIMOS}.`;
  }
  const siguiente = control.plantillaSiguiente?.trim();
  if (!siguiente) {
    return 'El control de usos necesita la plantilla que se exige al completar los usos.';
  }
  if (siguiente === codigoPropio) {
    return 'La plantilla siguiente del control de usos no puede ser la misma plantilla.';
  }
  return null;
}
