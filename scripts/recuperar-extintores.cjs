/**
 * Vuelve a activar los extintores que se inspeccionaron y quedaron
 * desactivados. Pasó en Flotación el 14/11/2026: se desactivó la lista entera y,
 * al guardar la inspección, los que ya existían no se reactivaron.
 *
 * Toma la inspección de un TAG y un mes, y de sus extintores reactiva los que hoy
 * están desactivados, con la ubicación que se anotó en ella. No crea ninguno, no
 * toca los que ya están activos y no cambia inspecciones. Se salta los que la
 * inspección marcó con X (no se encontraron).
 *
 * Idempotente. Simulación por defecto.
 *
 * Antes de --apply:
 *   node scripts/respaldar-colecciones.cjs extintors
 *
 * Uso (sin datos, Flotación en noviembre de 2026):
 *   node scripts/recuperar-extintores.cjs [--tag 710BL727] [--mes NOVIEMBRE] [--anio 2026] [--apply]
 */
const { APLICAR, argumento, conBase } = require('./_comun-inventario.cjs');

const MESES = [
  'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO',
  'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE',
];
const TAG = argumento('tag') ?? '710BL727';
const MES = (argumento('mes') ?? 'NOVIEMBRE').toUpperCase();
const ANIO = Number(argumento('anio') ?? 2026);

const extintoresDe = (inspeccion, mes) =>
  (inspeccion?.meses?.[mes]?.inspeccionesExtintor ?? [])
    .map((e) => ({ ...e, codigo: String(e.codigo ?? '').trim() }))
    .filter((e) => e.codigo);

async function main() {
  if (!MESES.includes(MES)) throw new Error(`El mes «${MES}» no existe`);
  if (!Number.isInteger(ANIO)) throw new Error('El año no es válido');

  await conBase(async (db) => {
    const inspecciones = db.collection('formularioinspeccionemergencias');
    // Puede haber más de un documento del mismo semestre: vale el último.
    const ultima = async (anio, mes) =>
      (await inspecciones.find({ tag: TAG, año: anio }).sort({ fechaUltimaModificacion: -1 }).toArray()).find(
        (i) => extintoresDe(i, mes).length > 0,
      );

    const inspeccion = await ultima(ANIO, MES);
    if (!inspeccion) throw new Error(`No hay extintores inspeccionados en ${TAG}, ${MES} ${ANIO}`);
    console.log(`Inspección: ${inspeccion.area}, ${TAG}, ${MES} ${ANIO}`);

    // Los que ya se inspeccionaron este mes no se vuelven a pedir.
    const bolivia = new Date(Date.now() - 4 * 3600 * 1000);
    const delMes = await ultima(bolivia.getUTCFullYear(), MESES[bolivia.getUTCMonth()]);
    const yaEsteMes = new Set(extintoresDe(delMes, MESES[bolivia.getUTCMonth()]).map((e) => e.codigo));

    const extintores = db.collection('extintors');
    const cuenta = { reactivados: 0, activos: 0, saltados: 0 };
    const vistos = new Set();
    for (const e of extintoresDe(inspeccion, MES)) {
      if (vistos.has(e.codigo)) continue;
      vistos.add(e.codigo);
      const actual = await extintores.findOne({ CodigoExtintor: e.codigo });
      if (!actual) {
        console.log(`  ⚠ ${e.codigo}: no está en la lista de extintores, se salta`);
        cuenta.saltados++;
        continue;
      }
      if (actual.activo !== false) {
        const donde = actual.tag === TAG ? '' : ` (en ${actual.tag})`;
        console.log(`  = ${e.codigo}: ya está activo${donde}`);
        cuenta.activos++;
        continue;
      }
      if (String(e.inspeccionMensual).trim().toUpperCase() === 'X') {
        console.log(`  ⚠ ${e.codigo}: la inspección lo marcó con X, se salta`);
        cuenta.saltados++;
        continue;
      }
      const ubicacion = String(e.ubicacion ?? '').trim() || actual.Ubicacion;
      const deOtro = actual.tag === TAG ? '' : ` — estaba en ${actual.tag}`;
      console.log(`  + ${e.codigo}: ${ubicacion}${deOtro}`);
      cuenta.reactivados++;
      if (APLICAR)
        await extintores.updateOne(
          { _id: actual._id, activo: false },
          {
            $set: {
              activo: true,
              inspeccionado: yaEsteMes.has(e.codigo),
              tag: TAG,
              area: inspeccion.area,
              Ubicacion: ubicacion,
              updatedAt: new Date(),
            },
            $unset: { eliminadaEn: '', eliminadaPor: '' },
          },
        );
    }
    console.log(
      `\nSe reactivan: ${cuenta.reactivados}. Ya activos: ${cuenta.activos}. Saltados: ${cuenta.saltados}.`,
    );
    console.log(`Activos en ${TAG} ${APLICAR ? 'ahora' : 'hoy'}: ${await extintores.countDocuments({ tag: TAG, activo: { $ne: false } })}`);
  });
}

main().catch((e) => {
  console.error('ERROR:', e.message);
  process.exit(1);
});
