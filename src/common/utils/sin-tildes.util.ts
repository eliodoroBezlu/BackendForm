/** Sin tildes, en minúsculas y con espacios simples, para comparar nombres. */
export const sinTildes = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
