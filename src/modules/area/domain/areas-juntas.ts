/**
 * Áreas que trabajan juntas: dan las mismas charlas y son una sola fila en la
 * matriz de inspecciones. En el maestro siguen siendo dos, con sus equipos e
 * inspecciones aparte. TypeScript puro.
 */
import { sinTildes } from '../../../common/utils/sin-tildes.util';

export interface AreaJunta {
  nombre: string;
  /** Las áreas del maestro que reúne. */
  incluye: string[];
}

const JUNTAS: readonly AreaJunta[] = [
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

const junta = (area: string): AreaJunta | undefined =>
  JUNTAS.find((j) => [j.nombre, ...j.incluye].some((n) => iguales(n, area)));

/** El nombre con el que sale un área: el de las dos, si va con otra. */
export const areaJunta = (area: string): string => junta(area)?.nombre ?? area;

/** Las áreas del maestro que reúne. */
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

/** Las áreas para elegir, a partir de las activas del maestro. */
export function paraElegir(delMaestro: readonly string[]): AreaJunta[] {
  const porNombre = new Map<string, AreaJunta>();
  for (const area of delMaestro) {
    const nombre = areaJunta(area);
    const incluye = porNombre.get(nombre)?.incluye ?? [];
    porNombre.set(nombre, { nombre, incluye: [...incluye, area] });
  }
  return [...porNombre.values()].sort((a, b) =>
    a.nombre.localeCompare(b.nombre, 'es'),
  );
}
