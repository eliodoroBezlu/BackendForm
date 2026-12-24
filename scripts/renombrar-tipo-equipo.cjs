/**
 * Corrige la **clave** de un tipo de equipo en todos lados
 * («Taldro de banco» → «Taladro de banco»).
 *
 * La clave del tipo (`tipo_equipo`) la guardan los equipos y la usan otros
 * módulos, así que corregirla no es editar un nombre: es una migración. Este
 * script la cambia en:
 *
 *   - config_formularios.tipo_equipo   (el catálogo; la clave vieja pasa a
 *                                       `alias`, así un Excel viejo no vuelve
 *                                       a crear el tipo mal escrito)
 *   - equipos.tipo_equipo
 *   - templateherraequipos.tiposEquipo (los tipos que ofrece cada plantilla)
 *   - plantillas_monitoreo.tipo_equipo, reportes_monitoreo.tipo_equipo
 *   - prestamos_spcc.tipoEquipo, solicitudes_prestamo.solicitado.tipoEquipo
 *
 * Las inspecciones no guardan el tipo: no se tocan. El frontend tiene el mapa
 * de respaldo `TEMPLATE_EQUIPMENT_MAP` (herra-equipos/domain/models/
 * EquipmentAutofill.ts), que también hay que corregir en el código.
 *
 * Idempotente: una segunda corrida no encuentra nada que cambiar.
 *
 * Antes de `--apply`:
 *   node scripts/respaldar-colecciones.cjs config_formularios equipos templateherraequipos plantillas_monitoreo reportes_monitoreo prestamos_spcc solicitudes_prestamo
 *
 * Uso:
 *   node scripts/renombrar-tipo-equipo.cjs --de "Taldro de banco" --a "Taladro de banco"           → simulación
 *   node scripts/renombrar-tipo-equipo.cjs --de "Taldro de banco" --a "Taladro de banco" --apply   → aplica
 */
const { APLICAR, argumento, conBase } = require('./_comun-inventario.cjs');

const DE = (argumento('de') ?? '').trim();
const A = (argumento('a') ?? '').trim();

/** Colección → campo con la clave del tipo (y si es un arreglo o va dentro de uno). */
const LUGARES = [
  { coleccion: 'equipos', campo: 'tipo_equipo' },
  { coleccion: 'templateherraequipos', campo: 'tiposEquipo', arreglo: true },
  { coleccion: 'plantillas_monitoreo', campo: 'tipo_equipo' },
  { coleccion: 'reportes_monitoreo', campo: 'tipo_equipo' },
  { coleccion: 'prestamos_spcc', campo: 'tipoEquipo' },
  {
    coleccion: 'solicitudes_prestamo',
    campo: 'solicitado.tipoEquipo',
    dentroDe: 'solicitado',
    subcampo: 'tipoEquipo',
  },
];

async function main() {
  if (!DE || !A) {
    console.error('Uso: node scripts/renombrar-tipo-equipo.cjs --de "<clave actual>" --a "<clave corregida>" [--apply]');
    process.exitCode = 1;
    return;
  }
  if (DE === A) {
    console.log('La clave nueva es igual a la actual: nada que hacer.');
    return;
  }

  await conBase(async (db) => {
    const tipos = db.collection('config_formularios');
    const viejo = await tipos.findOne({ tipo_equipo: DE });
    const nuevo = await tipos.findOne({ tipo_equipo: A });
    if (viejo && nuevo) {
      console.error(
        `Ya existen los dos tipos («${DE}» y «${A}»). Unirlos es otra cosa: revise a mano qué características conserva.`,
      );
      process.exitCode = 1;
      return;
    }

    console.log(`Clave: «${DE}» → «${A}»\n`);
    if (viejo) {
      const alias = [...new Set([...(viejo.alias ?? []), DE])].filter((a) => a !== A);
      const nombre = !viejo.nombre || viejo.nombre === DE ? A : viejo.nombre;
      console.log(`  config_formularios: el tipo pasa a «${A}» (nombre «${nombre}», alias ${JSON.stringify(alias)})`);
      if (APLICAR) {
        await tipos.updateOne(
          { _id: viejo._id },
          { $set: { tipo_equipo: A, nombre, alias } },
        );
      }
    } else if (nuevo) {
      console.log(`  config_formularios: ya está como «${A}»`);
    } else {
      console.log(`  config_formularios: no hay un tipo «${DE}» en el catálogo`);
    }

    for (const lugar of LUGARES) {
      const col = db.collection(lugar.coleccion);
      const filtro = { [lugar.campo]: DE };
      const cuantos = await col.countDocuments(filtro);
      console.log(`  ${lugar.coleccion}.${lugar.campo}: ${cuantos}`);
      if (!APLICAR || cuantos === 0) continue;
      if (lugar.arreglo) {
        await col.updateMany(filtro, { $set: { [`${lugar.campo}.$[t]`]: A } }, { arrayFilters: [{ t: DE }] });
      } else if (lugar.dentroDe) {
        await col.updateMany(
          filtro,
          { $set: { [`${lugar.dentroDe}.$[l].${lugar.subcampo}`]: A } },
          { arrayFilters: [{ [`l.${lugar.subcampo}`]: DE }] },
        );
      } else {
        await col.updateMany(filtro, { $set: { [lugar.campo]: A } });
      }
    }

    if (APLICAR) {
      console.log('\nQuedan con la clave vieja:');
      for (const lugar of LUGARES) {
        const n = await db.collection(lugar.coleccion).countDocuments({ [lugar.campo]: DE });
        console.log(`  ${lugar.coleccion}: ${n}`);
      }
    }
  });
}

main().catch((e) => {
  console.error('ERROR:', e.message);
  process.exitCode = 1;
});
