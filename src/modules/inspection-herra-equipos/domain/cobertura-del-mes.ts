/**
 * Cobertura de una plantilla en un área y un mes: qué equipos del inventario
 * tocaba inspeccionar, cuáles se inspeccionaron y cuáles faltan.
 *
 * - **Se esperan** los equipos que se inspeccionan ese mes
 *   (`equipos/domain/estado-equipo.ts`): los operativos y, en un mes de
 *   parada de planta, también los de parada. Los demás van a «no se esperan».
 * - Una inspección **cuenta** para un equipo si lo eligió (`equipo_id`) o si
 *   alguno de sus códigos escritos coincide con el código, el código antiguo o
 *   el número de serie del equipo (ver `claveDeCodigo`).
 * - Las inspecciones del área que no se reconocen en el inventario se listan
 *   aparte: mientras se completa el inventario se puede omitir la selección
 *   del equipo, y así se ven para vincularlas.
 *
 * TypeScript puro.
 */
import {
  claseDeEstado,
  seInspecciona,
} from '../../equipos/domain/estado-equipo';
import { claveDeCodigo } from './codigos-de-inspeccion';

export interface EquipoDeCobertura {
  id: string;
  codigo: string;
  codigoAntiguo?: string;
  numSerie?: string;
  descripcion?: string;
  ubicacion?: string;
  estado?: string;
  /** `cotidiano` o `parada-de-planta`; vacío es «sin definir». */
  frecuencia?: string;
}

export interface InspeccionDeCobertura {
  id: string;
  equipoId?: string;
  codigos: string[];
  fecha: Date;
  inspector?: string;
}

export interface PendienteDeCobertura {
  id: string;
  codigo: string;
  descripcion?: string;
  ubicacion?: string;
  /** La última vez que se inspeccionó, o `null` si nunca. */
  ultimaInspeccion: Date | null;
}

export interface CoberturaDelMes {
  esMesDeParada: boolean;
  esperados: number;
  inspeccionados: number;
  pendientes: PendienteDeCobertura[];
  noSeEsperan: {
    inoperativos: number;
    mantenimiento: number;
    deBaja: number;
    paradaDePlanta: number;
  };
  sinEquipoReconocido: {
    id: string;
    codigos: string[];
    fecha: Date;
    inspector?: string;
  }[];
}

/** Un número de serie más corto que esto («12», «A1») no identifica a nadie. */
const LARGO_MINIMO_DE_SERIE = 5;

/**
 * Reconoce los equipos de una inspección en el inventario. Gana el código
 * sobre el código antiguo, y este sobre el número de serie: si dos equipos dan
 * la misma clave, se queda el primero en ese orden.
 */
export function reconocedorDeEquipos(
  inventario: readonly EquipoDeCobertura[],
): (
  inspeccion: Pick<InspeccionDeCobertura, 'equipoId' | 'codigos'>,
) => EquipoDeCobertura[] {
  const porId = new Map(inventario.map((e) => [e.id, e]));
  const porClave = new Map<string, EquipoDeCobertura>();
  const anotar = (valor: string | undefined, equipo: EquipoDeCobertura) => {
    const clave = claveDeCodigo(valor);
    if (clave && !porClave.has(clave)) porClave.set(clave, equipo);
  };
  for (const e of inventario) anotar(e.codigo, e);
  for (const e of inventario) anotar(e.codigoAntiguo, e);
  for (const e of inventario)
    if (claveDeCodigo(e.numSerie).length >= LARGO_MINIMO_DE_SERIE)
      anotar(e.numSerie, e);

  return ({ equipoId, codigos }) => {
    const encontrados: EquipoDeCobertura[] = [];
    const sumar = (e: EquipoDeCobertura | undefined) => {
      if (e && !encontrados.includes(e)) encontrados.push(e);
    };
    if (equipoId) sumar(porId.get(equipoId));
    for (const c of codigos) sumar(porClave.get(claveDeCodigo(c)));
    return encontrados;
  };
}

export function coberturaDelMes(datos: {
  /** Los equipos de los tipos de la plantilla en el área. */
  equiposDelArea: readonly EquipoDeCobertura[];
  /** Los equipos de los tipos de la plantilla en todas las áreas. */
  inventario: readonly EquipoDeCobertura[];
  /** Las inspecciones de la plantilla en el mes, de todas las áreas. */
  delMes: readonly InspeccionDeCobertura[];
  /** De esas, las que se anotaron en el área (para «sin equipo reconocido»). */
  idsDelArea: ReadonlySet<string>;
  /** Las inspecciones de la plantilla anteriores al mes (para «hace N días»). */
  anteriores: readonly InspeccionDeCobertura[];
  esMesDeParada: boolean;
}): CoberturaDelMes {
  const {
    equiposDelArea,
    inventario,
    delMes,
    idsDelArea,
    anteriores,
    esMesDeParada,
  } = datos;
  const reconocer = reconocedorDeEquipos(inventario);

  const inspeccionadosEnElMes = new Set<string>();
  const sinEquipoReconocido: CoberturaDelMes['sinEquipoReconocido'] = [];
  for (const i of delMes) {
    const equipos = reconocer(i);
    for (const e of equipos) inspeccionadosEnElMes.add(e.id);
    if (equipos.length === 0 && idsDelArea.has(i.id))
      sinEquipoReconocido.push({
        id: i.id,
        codigos: i.codigos,
        fecha: i.fecha,
        inspector: i.inspector,
      });
  }

  const ultima = new Map<string, Date>();
  for (const i of anteriores)
    for (const e of reconocer(i)) {
      const previa = ultima.get(e.id);
      if (!previa || i.fecha > previa) ultima.set(e.id, i.fecha);
    }

  const noSeEsperan = {
    inoperativos: 0,
    mantenimiento: 0,
    deBaja: 0,
    paradaDePlanta: 0,
  };
  let esperados = 0;
  let inspeccionados = 0;
  const pendientes: PendienteDeCobertura[] = [];
  for (const e of equiposDelArea) {
    // Ya se inspeccionó: cuenta aunque esa inspección lo dejara Inoperativo.
    if (inspeccionadosEnElMes.has(e.id)) {
      esperados++;
      inspeccionados++;
      continue;
    }
    if (!seInspecciona(e.estado, esMesDeParada, e.frecuencia)) {
      const clase = claseDeEstado(e.estado);
      if (clase === 'mantenimiento') noSeEsperan.mantenimiento++;
      else if (clase === 'de-baja') noSeEsperan.deBaja++;
      else if (clase === 'inoperativo') noSeEsperan.inoperativos++;
      else noSeEsperan.paradaDePlanta++;
      continue;
    }
    esperados++;
    pendientes.push({
      id: e.id,
      codigo: e.codigo,
      descripcion: e.descripcion,
      ubicacion: e.ubicacion,
      ultimaInspeccion: ultima.get(e.id) ?? null,
    });
  }

  // Primero los que nunca se inspeccionaron, luego del más atrasado al menos.
  pendientes.sort((a, b) => {
    const ta = a.ultimaInspeccion?.getTime() ?? -Infinity;
    const tb = b.ultimaInspeccion?.getTime() ?? -Infinity;
    return ta - tb || a.codigo.localeCompare(b.codigo);
  });
  sinEquipoReconocido.sort((a, b) => b.fecha.getTime() - a.fecha.getTime());

  return {
    esMesDeParada,
    esperados,
    inspeccionados,
    pendientes,
    noSeEsperan,
    sinEquipoReconocido,
  };
}
