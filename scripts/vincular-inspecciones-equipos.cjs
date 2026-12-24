/**
 * Pone `equipo_id` a las inspecciones de herramientas ya hechas, para que el
 * historial de cada equipo incluya lo anterior a la conexión explícita.
 *
 * Por cada inspección sin vínculo:
 *   1. el código del equipo: `codigoEquipo`, o el campo de la cabecera que lo
 *      pide (número interno; si no hay, la placa);
 *   2. los equipos de los tipos que ofrece su plantilla (`tiposEquipo`) con ese
 *      código o esa placa (y ese RFID, si la inspección lo tiene);
 *   3. si hay **uno solo**, se vincula y se completan `codigoEquipo` y
 *      `rfidEquipo` desde el equipo. Si hay varios o ninguno, se deja como
 *      está y va al informe.
 *
 * `verification` no se toca: es la copia de lo que vio el inspector.
 * El SPCC lleva el código dentro de cada sección: no se vincula aquí.
 *
 * Correr después de `vincular-plantillas-equipos.cjs --apply`. Idempotente.
 *
 * Antes de `--apply`:
 *   node scripts/respaldar-colecciones.cjs inspections_herra_equipos
 *
 * Uso:
 *   node scripts/vincular-inspecciones-equipos.cjs           → simulación
 *   node scripts/vincular-inspecciones-equipos.cjs --apply   → aplica
 */
const { APLICAR, conBase } = require('./_comun-inventario.cjs');

const norm = (t) =>
  String(t ?? '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
const esPlaca = (l) => norm(l).includes('PLACA');
const esNumeroInterno = (l) =>
  ['CODIGO', 'TAG', 'NUMERO INTERNO', 'N° INTERNO', 'NRO INTERNO', 'IDENTIFICACION'].some((p) =>
    norm(l).includes(p),
  );
const claveCodigo = (t) => norm(t).replace(/\s+/g, '');

/** Igual que `codigoInspeccionado` del frontend: número interno primero, placa de respaldo. */
function codigoDe(insp) {
  if (insp.codigoEquipo?.trim()) return { valor: insp.codigoEquipo.trim(), esPlaca: false };
  const entradas = Object.entries(insp.verification ?? {});
  const numero = entradas.find(([e, v]) => esNumeroInterno(e) && !esPlaca(e) && String(v ?? '').trim());
  if (numero) return { valor: String(numero[1]).trim(), esPlaca: false };
  const placa = entradas.find(([e, v]) => esPlaca(e) && String(v ?? '').trim());
  return placa ? { valor: String(placa[1]).trim(), esPlaca: true } : undefined;
}

async function main() {
  await conBase(async (db) => {
    const plantillas = await db
      .collection('templateherraequipos')
      .find({}, { projection: { code: 1, tiposEquipo: 1 } })
      .toArray();
    const tiposPorPlantilla = new Map(plantillas.map((p) => [String(p._id), p.tiposEquipo ?? []]));
    const tiposPorCodigo = new Map();
    for (const p of plantillas) {
      if (p.tiposEquipo?.length) tiposPorCodigo.set(p.code, p.tiposEquipo);
    }

    // Índice de equipos por tipo → código (y placa).
    const porTipo = new Map();
    for await (const e of db
      .collection('equipos')
      .find({}, { projection: { tipo_equipo: 1, codigo: 1, placa: 1, rfid: 1 } })) {
      const idx = porTipo.get(e.tipo_equipo) ?? { codigo: new Map(), placa: new Map() };
      for (const [campo, mapa] of [['codigo', idx.codigo], ['placa', idx.placa]]) {
        const k = claveCodigo(e[campo]);
        if (k) mapa.set(k, [...(mapa.get(k) ?? []), e]);
      }
      porTipo.set(e.tipo_equipo, idx);
    }

    const inspecciones = db.collection('inspections_herra_equipos');
    const operaciones = [];
    const informe = { vinculadas: 0, sinTipos: 0, sinCodigo: 0, ninguno: 0, varios: 0 };
    const ejemplos = { ninguno: [], varios: [] };

    for await (const i of inspecciones.find(
      { equipo_id: { $exists: false } },
      { projection: { templateId: 1, templateCode: 1, codigoEquipo: 1, rfidEquipo: 1, verification: 1 } },
    )) {
      const tipos = tiposPorPlantilla.get(String(i.templateId))?.length
        ? tiposPorPlantilla.get(String(i.templateId))
        : (tiposPorCodigo.get(i.templateCode) ?? []);
      if (!tipos.length) {
        informe.sinTipos++;
        continue;
      }
      const codigo = codigoDe(i);
      if (!codigo) {
        informe.sinCodigo++;
        continue;
      }
      const k = claveCodigo(codigo.valor);
      let candidatos = tipos.flatMap((t) => {
        const idx = porTipo.get(t);
        if (!idx) return [];
        return codigo.esPlaca
          ? (idx.placa.get(k) ?? [])
          : [...(idx.codigo.get(k) ?? []), ...(idx.placa.get(k) ?? [])];
      });
      candidatos = [...new Map(candidatos.map((e) => [String(e._id), e])).values()];
      if (i.rfidEquipo) candidatos = candidatos.filter((e) => e.rfid === i.rfidEquipo);

      if (candidatos.length !== 1) {
        const tipo = candidatos.length ? 'varios' : 'ninguno';
        informe[tipo]++;
        if (ejemplos[tipo].length < 10) ejemplos[tipo].push(`${i.templateCode} «${codigo.valor}»`);
        continue;
      }
      const e = candidatos[0];
      informe.vinculadas++;
      operaciones.push({
        updateOne: {
          filter: { _id: i._id, equipo_id: { $exists: false } },
          update: {
            $set: {
              equipo_id: e._id,
              codigoEquipo: e.codigo,
              ...(e.rfid && { rfidEquipo: e.rfid }),
            },
          },
        },
      });
    }

    console.log(`Se vinculan: ${informe.vinculadas}`);
    console.log(`Plantilla sin tipos de equipo: ${informe.sinTipos}`);
    console.log(`Sin código en la cabecera: ${informe.sinCodigo}`);
    console.log(`Código que no es de ningún equipo: ${informe.ninguno}`, ejemplos.ninguno.length ? `(p. ej. ${ejemplos.ninguno.join(', ')})` : '');
    console.log(`Código de varios equipos: ${informe.varios}`, ejemplos.varios.length ? `(p. ej. ${ejemplos.varios.join(', ')})` : '');

    if (!APLICAR || operaciones.length === 0) return;
    const r = await inspecciones.bulkWrite(operaciones, { ordered: false });
    console.log(`\nModificadas: ${r.modifiedCount}`);
  });
}

main().catch((e) => {
  console.error('ERROR:', e.message);
  process.exitCode = 1;
});
