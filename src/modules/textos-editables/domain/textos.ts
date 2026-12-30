/**
 * Textos de la pantalla que administración puede cambiar sin publicar una
 * versión nueva. TypeScript puro.
 *
 * El texto original y la lista de cuáles se muestran viven en el frontend
 * (`features/textos/domain/models/textos.ts`): una clave que no esté allí no
 * aparece en ningún lado. Aquí se decide en qué **lugares** se puede cambiar
 * texto y cuánto cabe en cada uno, y que sea solo texto.
 */
const LARGOS = new Map<string, { titulo: number; detalle?: number }>(
  Object.entries({
    /** Burbujas del inicio. */
    inicio: { titulo: 34, detalle: 45 },
    /** Tarjetas de Charlas. */
    charlas: { titulo: 24, detalle: 110 },
    menu: { titulo: 60 },
    /** Tarjetas de Configuración. */
    configuracion: { titulo: 60, detalle: 150 },
    /** Título y explicación de cada pantalla. */
    pagina: { titulo: 60, detalle: 220 },
  }),
);

const CLAVE = /^([a-z]+)\.[a-z0-9-]{1,60}\.(titulo|detalle)$/;

/** Cuánto puede medir un texto; `null` si no es de los que se pueden cambiar. */
export function largoMaximo(clave: string): number | null {
  const [, lugar, parte] = CLAVE.exec(clave) ?? [];
  return LARGOS.get(lugar)?.[parte as 'titulo' | 'detalle'] ?? null;
}

/** Cuántos cambios anteriores se recuerdan de cada texto. */
export const MAXIMO_HISTORIAL = 20;

/** Un solo renglón, sin espacios de más. */
export const limpiarTexto = (texto: string): string =>
  texto.replace(/\s+/g, ' ').trim();

/**
 * Por qué no se puede guardar un texto, o `null`. Es solo texto: sin etiquetas,
 * enlaces ni caracteres invisibles, que podrían disfrazar lo que dice.
 */
export function problemaDelTexto(clave: string, texto: string): string | null {
  const maximo = largoMaximo(clave);
  if (maximo === null) return 'Ese texto no se puede cambiar.';
  if (texto.length > maximo)
    return `«${texto.slice(0, 30)}…» es muy largo: el máximo es ${maximo} letras.`;
  if (/[<>{}]/.test(texto)) return 'No use los signos < > { }.';
  if (/https?:|www\.|javascript:/i.test(texto))
    return 'No se pueden poner enlaces.';
  if (/[\p{Cc}\p{Cf}]/u.test(texto))
    return 'El texto tiene caracteres que no se ven. Escríbalo a mano.';
  return null;
}
