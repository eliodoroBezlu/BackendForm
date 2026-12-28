/**
 * Áreas que dan sus charlas juntas. En el maestro siguen siendo dos (tienen sus
 * equipos e inspecciones aparte); en las charlas son una sola, con el personal
 * de las dos. TypeScript puro.
 */
import { sinTildes } from './personas';

export interface AreaDeCharlas {
  nombre: string;
  /** Las áreas del maestro que reúne. */
  incluye: string[];
}

const JUNTAS: readonly AreaDeCharlas[] = [
  {
    nombre: 'Lubricación y Maq. Herramientas',
    incluye: ['Lubricacion', 'Maq Herramientas'],
  },
  {
    nombre: 'Recursos Hídricos y Vías Férreas',
    incluye: ['Recursos Hidricos', 'Vias ferreas'],
  },
];

const iguales = (a: string, b: string) => sinTildes(a) === sinTildes(b);

const junta = (area: string): AreaDeCharlas | undefined =>
  JUNTAS.find((j) => [j.nombre, ...j.incluye].some((n) => iguales(n, area)));

/** El nombre con el que un área da sus charlas. */
export const areaDeCharlas = (area: string): string =>
  junta(area)?.nombre ?? area;

/** Las áreas del maestro cuyo personal va a sus charlas. */
export const areasQueReune = (area: string): string[] =>
  junta(area)?.incluye ?? [area];

/**
 * Los nombres con los que pudo guardarse algo suyo: el de ahora y los de cuando
 * iban separadas. Así lo que ya estaba cargado no se pierde.
 */
export const nombresGuardados = (area: string): string[] => {
  const j = junta(area);
  return j ? [j.nombre, ...j.incluye] : [area];
};

/** Las áreas para elegir en charlas, a partir de las activas del maestro. */
export function paraElegir(delMaestro: readonly string[]): AreaDeCharlas[] {
  const porNombre = new Map<string, AreaDeCharlas>();
  for (const area of delMaestro) {
    const nombre = areaDeCharlas(area);
    const incluye = porNombre.get(nombre)?.incluye ?? [];
    porNombre.set(nombre, { nombre, incluye: [...incluye, area] });
  }
  return [...porNombre.values()].sort((a, b) =>
    a.nombre.localeCompare(b.nombre, 'es'),
  );
}
