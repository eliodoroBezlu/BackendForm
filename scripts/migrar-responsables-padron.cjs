/**
 * Pasa los responsables de los equipos a su forma final: una lista de
 * `{ trabajador_id?, nombre }` vinculada al padrón.
 *
 * Lee cualquiera de las dos formas viejas:
 *   - `responsable` (texto, «A / B»): la de producción;
 *   - `responsables` como lista de textos: la que tuvo la base local un tiempo.
 *
 * Cada nombre se busca en el padrón con la misma regla que el importador del
 * Excel (nombre exacto; si no, con dos palabras o más, todas en la nómina y una
 * sola coincidencia). Si está, queda vinculado y con el nombre del padrón; si
 * no (talleres, contratistas, grupos), queda como texto libre. Al final se
 * quita el campo viejo `responsable`.
 *
 * Un equipo que ya tiene la lista vinculada no se toca. Idempotente.
 *
 * Reemplaza a `migrar-responsables-lista.cjs` (que nunca se corrió en
 * producción).
 *
 * Antes de `--apply`:
 *   node scripts/respaldar-colecciones.cjs equipos
 *
 * Uso:
 *   node scripts/migrar-responsables-padron.cjs           → simulación
 *   node scripts/migrar-responsables-padron.cjs --apply   → aplica
 */
const { APLICAR, conBase, buscadorDelPadron, normalizarNombre } = require('./_comun-inventario.cjs');

/** «A / B» o ['A', 'B'] → nombres sin vacíos ni repetidos. */
function nombresDe(valor) {
  const crudos = Array.isArray(valor)
    ? valor.map((v) => (typeof v === 'string' ? v : v?.nombre))
    : String(valor ?? '').split('/');
  const vistos = new Set();
  const nombres = [];
  for (const c of crudos) {
    const n = String(c ?? '').replace(/\s+/g, ' ').trim();
    if (!n || vistos.has(normalizarNombre(n))) continue;
    vistos.add(normalizarNombre(n));
    nombres.push(n);
  }
  return nombres;
}

const yaMigrado = (e) =>
  Array.isArray(e.responsables) &&
  e.responsables.every((r) => r && typeof r === 'object' && typeof r.nombre === 'string') &&
  e.responsable === undefined;

async function main() {
  await conBase(async (db) => {
    const equipos = db.collection('equipos');
    const delPadron = await buscadorDelPadron(db);

    const candidatos = await equipos
      .find(
        { $or: [{ responsable: { $exists: true } }, { 'responsables.0': { $type: 'string' } }] },
        { projection: { codigo: 1, tipo_equipo: 1, responsable: 1, responsables: 1 } },
      )
      .toArray();

    const operaciones = [];
    let vinculados = 0;
    const sinPadron = new Map();
    for (const e of candidatos) {
      if (yaMigrado(e)) continue;
      // Si tiene las dos formas, manda la lista (es la más nueva).
      const origen = Array.isArray(e.responsables) ? e.responsables : e.responsable;
      const lista = [];
      const ids = new Set();
      for (const nombre of nombresDe(origen)) {
        const t = delPadron(nombre);
        if (t) {
          if (ids.has(String(t._id))) continue;
          ids.add(String(t._id));
          vinculados++;
          lista.push({ trabajador_id: t._id, nombre: t.nomina });
        } else {
          sinPadron.set(nombre, (sinPadron.get(nombre) ?? 0) + 1);
          lista.push({ nombre });
        }
      }
      operaciones.push({
        updateOne: {
          filter: { _id: e._id },
          update: lista.length
            ? { $set: { responsables: lista }, $unset: { responsable: '' } }
            : { $unset: { responsable: '', responsables: '' } },
        },
      });
    }

    console.log(`Equipos a migrar: ${operaciones.length}`);
    console.log(`  personas vinculadas al padrón: ${vinculados}`);
    console.log(`  nombres que quedan como texto: ${[...sinPadron.values()].reduce((a, b) => a + b, 0)}`);
    for (const [n, c] of [...sinPadron].sort((a, b) => b[1] - a[1])) {
      console.log(`    ${n} (${c})`);
    }

    if (!APLICAR || operaciones.length === 0) return;
    const r = await equipos.bulkWrite(operaciones, { ordered: false });
    console.log(`\nModificados: ${r.modifiedCount}`);
    console.log(
      `Quedan con la forma vieja: ${await equipos.countDocuments({
        $or: [{ responsable: { $exists: true } }, { 'responsables.0': { $type: 'string' } }],
      })}`,
    );
  });
}

main().catch((e) => {
  console.error('ERROR:', e.message);
  process.exitCode = 1;
});
