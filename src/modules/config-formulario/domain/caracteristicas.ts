/**
 * Las características que pide un tipo de equipo («Voltaje», «Diámetro de
 * disco»…) y cómo se cambian sin perder datos.
 *
 * Cada característica tiene una **clave fija** (`name`), que es con la que se
 * guarda el valor en `equipo.especificaciones`, y una **etiqueta** (`label`)
 * que es lo que se ve y se puede corregir. Corregir una etiqueta no toca
 * ningún dato; cambiar la clave dejaría los valores ya cargados colgando de
 * una clave que nadie pide.
 *
 * Por eso aquí:
 *   - una clave existente no se renombra ni se borra: si deja de enviarse, la
 *     característica queda **obsoleta** (no se pide más, los datos quedan);
 *   - una característica nueva sin clave la toma de su etiqueta
 *     (`diametro_disco`).
 *
 * TypeScript puro, sin Nest ni Mongoose: se prueba solo.
 */

export const TIPOS_CARACTERISTICA = [
  'text',
  'number',
  'select',
  'boolean',
  'date',
] as const;

export type TipoCaracteristica = (typeof TIPOS_CARACTERISTICA)[number];

export interface Caracteristica {
  name: string;
  label: string;
  type: string;
  required?: boolean;
  options?: string[];
  obsoleto?: boolean;
  orden?: number;
  ayuda?: string;
  unidad?: string;
  min?: number;
  max?: number;
}

/** Sin tildes, en minúsculas, solo letras y números separados por un espacio. */
export const normalizarTexto = (texto: string): string =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** «Diámetro de disco (pulg)» → `diametro_de_disco_pulg`. */
export const claveDesdeEtiqueta = (etiqueta: string): string =>
  normalizarTexto(etiqueta).replace(/ /g, '_').slice(0, 60);

export class CambioDeCaracteristicasInvalido extends Error {}

/**
 * Une las características guardadas con las que manda la pantalla.
 *
 * - Las guardadas que vienen: se actualizan (etiqueta, tipo, opciones…), la
 *   clave no cambia.
 * - Las guardadas que no vienen: quedan obsoletas, al final.
 * - Las nuevas: entran con su clave, o con la que sale de la etiqueta.
 *
 * El orden es el que manda la pantalla. Rechaza dos características con la
 * misma clave o con una clave vacía.
 */
export function fusionarCaracteristicas(
  guardadas: readonly Caracteristica[],
  enviadas: readonly Caracteristica[],
): Caracteristica[] {
  const porClave = new Map(guardadas.map((c) => [c.name, c]));
  const vistas = new Set<string>();
  const resultado: Caracteristica[] = [];

  for (const enviada of enviadas) {
    const etiqueta = String(enviada.label ?? '').trim();
    if (!etiqueta) {
      throw new CambioDeCaracteristicasInvalido(
        'Hay una característica sin nombre.',
      );
    }
    const clave =
      String(enviada.name ?? '').trim() || claveDesdeEtiqueta(etiqueta);
    if (!clave) {
      throw new CambioDeCaracteristicasInvalido(
        `La característica «${etiqueta}» no tiene una clave válida.`,
      );
    }
    if (vistas.has(clave)) {
      throw new CambioDeCaracteristicasInvalido(
        `La clave «${clave}» está repetida.`,
      );
    }
    vistas.add(clave);
    const tipo = (TIPOS_CARACTERISTICA as readonly string[]).includes(
      enviada.type,
    )
      ? enviada.type
      : 'text';
    resultado.push({
      ...porClave.get(clave),
      ...enviada,
      name: clave,
      label: etiqueta,
      type: tipo,
      required: !!enviada.required && !enviada.obsoleto,
      obsoleto: !!enviada.obsoleto,
      options:
        tipo === 'select'
          ? [...new Set((enviada.options ?? []).map((o) => o.trim()))].filter(
              Boolean,
            )
          : undefined,
    });
  }

  for (const guardada of guardadas) {
    if (vistas.has(guardada.name)) continue;
    resultado.push({ ...guardada, obsoleto: true, required: false });
  }

  return resultado.map((c, i) => ({ ...c, orden: i }));
}

/**
 * La característica que corresponde a una cabecera del Excel: por su clave o
 * por su etiqueta, sin importar mayúsculas, tildes ni signos.
 */
export function caracteristicaDeCabecera(
  caracteristicas: readonly Caracteristica[],
  cabecera: string,
): Caracteristica | undefined {
  const buscada = normalizarTexto(cabecera);
  if (!buscada) return undefined;
  return (
    caracteristicas.find((c) => normalizarTexto(c.name) === buscada) ??
    caracteristicas.find((c) => normalizarTexto(c.label) === buscada)
  );
}

/** Las vigentes, en su orden. */
export const caracteristicasVigentes = (
  caracteristicas: readonly Caracteristica[],
): Caracteristica[] =>
  [...caracteristicas]
    .filter((c) => !c.obsoleto)
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
