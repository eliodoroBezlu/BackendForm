/**
 * Deja configurado el control de usos de una plantilla («cada N inspecciones
 * de esta plantilla, el equipo exige la siguiente») y ordena las cuentas que
 * ya existen.
 *
 * Antes la regla de los tecles estaba en el código (TemplateConfigService);
 * desde 2026-12-05 vive en la plantilla. Sin este paso, al desplegar, el
 * pre-uso F24 deja de exigir la frecuente F25 hasta que alguien la configure
 * en el constructor.
 *
 * Además normaliza las cuentas guardadas de esa plantilla: el código del
 * equipo pasa a ir sin espacios y en mayúsculas («710 HS 182» → «710HS182»),
 * que es como lo busca ahora el backend. Si dos cuentas quedan con el mismo
 * código, se conserva la de la inspección más reciente.
 *
 * Simulación por defecto; idempotente.
 *
 *   node scripts/configurar-control-de-usos.cjs \
 *     --plantilla 3.04.P37.F24 --usos 6 --siguiente 3.04.P37.F25 [--apply]
 *
 * Antes de --apply:
 *   node scripts/respaldar-colecciones.cjs templateherraequipos equipment_inspection_tracking
 */
const { APLICAR, argumento, conBase } = require('./_comun-inventario.cjs');

const plantilla = argumento('plantilla');
const siguiente = argumento('siguiente');
const usos = Number(argumento('usos'));

if (
  !plantilla ||
  !siguiente ||
  !Number.isInteger(usos) ||
  usos < 1 ||
  usos > 100
) {
  console.error(
    'Uso: node scripts/configurar-control-de-usos.cjs --plantilla <código> --usos <1-100> --siguiente <código> [--apply]',
  );
  process.exit(1);
}
if (plantilla === siguiente) {
  console.error('La plantilla siguiente no puede ser la misma.');
  process.exit(1);
}

const VIGENTE = { estadoRevision: { $nin: ['borrador', 'obsoleta'] } };
const normalizar = (c) =>
  String(c ?? '')
    .replace(/\s+/g, '')
    .toUpperCase();

conBase(async (db) => {
  const plantillas = db.collection('templateherraequipos');
  const propia = await plantillas.findOne({ code: plantilla, ...VIGENTE });
  if (!propia) throw new Error(`No hay una revisión vigente de ${plantilla}.`);
  const otra = await plantillas.findOne({ code: siguiente, ...VIGENTE });
  if (!otra) throw new Error(`No hay una revisión vigente de ${siguiente}.`);

  const regla = { activo: true, usos, plantillaSiguiente: siguiente };
  const actual = propia.controlDeUsos;
  const igual =
    actual?.activo === true &&
    actual.usos === usos &&
    actual.plantillaSiguiente === siguiente;
  console.log(`${plantilla} «${propia.name}»`);
  console.log(
    igual
      ? `  control de usos: ya configurado (${usos} usos → ${siguiente})`
      : `  control de usos: ${actual ? JSON.stringify(actual) : 'sin configurar'} → ${usos} usos → ${siguiente}`,
  );
  if (!igual && APLICAR) {
    await plantillas.updateOne(
      { _id: propia._id },
      { $set: { controlDeUsos: regla } },
    );
  }

  // Cuentas de la plantilla con el código sin normalizar.
  const seguimiento = db.collection('equipment_inspection_tracking');
  const cuentas = await seguimiento.find({ templateCode: plantilla }).toArray();
  const porCodigo = new Map();
  for (const c of cuentas) {
    const clave = normalizar(c.equipmentId);
    porCodigo.set(clave, [...(porCodigo.get(clave) ?? []), c]);
  }
  let renombradas = 0;
  let descartadas = 0;
  for (const [clave, grupo] of porCodigo) {
    const ordenadas = [...grupo].sort(
      (a, b) =>
        new Date(b.lastInspectionDate ?? b.updatedAt ?? 0) -
        new Date(a.lastInspectionDate ?? a.updatedAt ?? 0),
    );
    const [queda, ...sobran] = ordenadas;
    for (const s of sobran) {
      console.log(
        `  cuenta «${s.equipmentId}» (${s.preUsoCount ?? 0} usos): se descarta, queda «${queda.equipmentId}»`,
      );
      descartadas++;
      if (APLICAR) await seguimiento.deleteOne({ _id: s._id });
    }
    if (queda.equipmentId !== clave) {
      console.log(
        `  cuenta «${queda.equipmentId}» → «${clave}» (${queda.preUsoCount ?? 0} usos)`,
      );
      renombradas++;
      if (APLICAR)
        await seguimiento.updateOne(
          { _id: queda._id },
          { $set: { equipmentId: clave } },
        );
    }
  }
  console.log(
    `\nCuentas de ${plantilla}: ${cuentas.length}; renombradas ${renombradas}; descartadas ${descartadas}.`,
  );
});
