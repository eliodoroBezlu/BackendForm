/**
 * Textos de la pantalla que administración puede cambiar sin publicar una
 * versión nueva. TypeScript puro.
 *
 * El texto original vive en el frontend (`features/textos/domain/models/textos.ts`,
 * con las mismas claves): aquí solo se guarda el que lo reemplaza. Lo que no está
 * en esta lista no se puede cambiar, y cada uno tiene su largo máximo para que no
 * se salga de su sitio.
 */
const BURBUJAS = [
  'inspeccion',
  'herramientas',
  'planes',
  'pgr',
  'qr',
  'reportes',
  'reportes-pdf',
  'configuracion',
  'mis-inspecciones',
  'charlas',
  'matriz-inspecciones',
  'fuera-de-uso',
  'linternas',
  'spcc-prestamos',
] as const;
const CHARLAS = ['pgr', 'hsdms', 'ambiente', 'libre'] as const;

const LARGOS = {
  inicio: { titulo: 34, detalle: 45 },
  charlas: { titulo: 24, detalle: 110 },
} as const;

/** Clave de cada texto que se puede cambiar y su largo máximo. */
export const TEXTOS_EDITABLES: ReadonlyMap<string, number> = new Map(
  (
    [
      ['inicio', BURBUJAS],
      ['charlas', CHARLAS],
    ] as const
  ).flatMap(([lugar, ids]) =>
    ids.flatMap((id) =>
      (['titulo', 'detalle'] as const).map((parte): [string, number] => [
        `${lugar}.${id}.${parte}`,
        LARGOS[lugar][parte],
      ]),
    ),
  ),
);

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
  const maximo = TEXTOS_EDITABLES.get(clave);
  if (maximo === undefined) return 'Ese texto no se puede cambiar.';
  if (texto.length > maximo)
    return `«${texto.slice(0, 30)}…» es muy largo: el máximo es ${maximo} letras.`;
  if (/[<>{}]/.test(texto)) return 'No use los signos < > { }.';
  if (/https?:|www\.|javascript:/i.test(texto))
    return 'No se pueden poner enlaces.';
  if (/[\p{Cc}\p{Cf}]/u.test(texto))
    return 'El texto tiene caracteres que no se ven. Escríbalo a mano.';
  return null;
}
