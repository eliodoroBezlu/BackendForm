/**
 * Deja la frecuencia **mensual** en las plantillas que se inspeccionan una vez
 * al mes por equipo. Con eso la Carpeta virtual muestra su tarjeta de
 * cobertura (qué equipos faltan este mes) y el selector oculta el equipo ya
 * inspeccionado hasta el mes siguiente.
 *
 * Acordado el 2026-12-06: amoladora, esmeril, equipos de soldar, taladro,
 * escaleras y SPCC. Vehículos y tecles (pre-uso) no llevan frecuencia: se
 * inspeccionan antes de usarlos.
 *
 * Además rehace la fecha de «próxima inspección» de los seguimientos que ya
 * existen para esas plantillas: antes era la última inspección + 30 días, y
 * ahora es el 1 del mes siguiente (hora de Bolivia), como calcula el backend
 * (`template-herra-equipos/domain/frecuencia.util.ts`).
 *
 * Simulación por defecto; idempotente.
 *
 *   node scripts/configurar-frecuencias.cjs [--apply]
 *
 * Antes de --apply:
 *   node scripts/respaldar-colecciones.cjs templateherraequipos equipment_inspection_tracking
 */
const { APLICAR, conBase } = require('./_comun-inventario.cjs');

const MENSUALES = [
  '1.02.P06.F39', // Amoladora
  '1.02.P06.F40', // Esmeril de banco
  '1.02.P06.F42', // Equipos de soldar
  '2.03.P10.F05', // Taladro de banco
  '1.02.P06.F33', // Escaleras de mano
  '1.02.P06.F19', // SPCC
];

const VIGENTE = { estadoRevision: { $nin: ['borrador', 'obsoleta'] } };
const HORAS_BOLIVIA = 4;

/** El 1 del mes siguiente a `fecha`, en hora de Bolivia (UTC−4). */
function inicioDelMesSiguiente(fecha) {
  const local = new Date(fecha.getTime() - HORAS_BOLIVIA * 3600 * 1000);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1, HORAS_BOLIVIA),
  );
}

conBase(async (db) => {
  const plantillas = db.collection('templateherraequipos');
  const seguimientos = db.collection('equipment_inspection_tracking');

  for (const code of MENSUALES) {
    const vigentes = await plantillas
      .find({ code, ...VIGENTE }, { projection: { name: 1, frecuencia: 1 } })
      .toArray();
    if (vigentes.length === 0) {
      console.log(`· ${code}: no hay plantilla vigente, se salta`);
      continue;
    }
    for (const p of vigentes) {
      const ya =
        p.frecuencia?.unidad === 'mensual' && p.frecuencia?.activa === true;
      console.log(
        `${ya ? '=' : '+'} ${code} ${p.name}: ${ya ? 'ya es mensual' : `frecuencia ${JSON.stringify(p.frecuencia ?? null)} → mensual`}`,
      );
      if (!ya && APLICAR)
        await plantillas.updateOne(
          { _id: p._id },
          { $set: { frecuencia: { unidad: 'mensual', activa: true } } },
        );
    }

    const conFecha = await seguimientos
      .find({ templateCode: code, lastInspectionDate: { $type: 'date' } })
      .toArray();
    let rehechos = 0;
    for (const s of conFecha) {
      const proxima = inicioDelMesSiguiente(s.lastInspectionDate);
      if (s.nextDueDate && s.nextDueDate.getTime() === proxima.getTime())
        continue;
      rehechos++;
      if (APLICAR)
        await seguimientos.updateOne(
          { _id: s._id },
          { $set: { nextDueDate: proxima } },
        );
    }
    if (conFecha.length)
      console.log(
        `  seguimientos: ${conFecha.length}, con la próxima fecha a rehacer: ${rehechos}`,
      );
  }
});
