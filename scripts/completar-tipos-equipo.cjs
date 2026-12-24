/**
 * Deja el catálogo de tipos de equipo (`config_formularios`) en la forma del
 * inventario dinámico:
 *
 *   1. Cada tipo con `nombre` visible, `alias` y `version`.
 *   2. Cada característica con `type` válido, `obsoleto`, `orden` y `required`.
 *   3. Los tipos que usan los equipos y no estaban en el catálogo
 *      (EquiposSoldar, TALADRO…) se crean.
 *   4. Las claves que los equipos tienen en `especificaciones` y su tipo no
 *      declara (EquiposSoldar `VOLTAJE`, TALADRO `amperaje`…) se agregan como
 *      características de texto **con esa misma clave**: los datos no se
 *      mueven, quedan declarados y se pueden revisar desde «Tipos de equipo».
 *
 * No cambia ningún equipo. Las claves no se tocan (para corregir la clave de
 * un tipo está `renombrar-tipo-equipo.cjs`).
 *
 * Idempotente: una segunda corrida no encuentra nada que hacer.
 *
 * Antes de `--apply`:
 *   node scripts/respaldar-colecciones.cjs config_formularios
 *
 * Uso:
 *   node scripts/completar-tipos-equipo.cjs           → simulación
 *   node scripts/completar-tipos-equipo.cjs --apply   → aplica
 */
const { APLICAR, conBase } = require('./_comun-inventario.cjs');

const TIPOS_VALIDOS = ['text', 'number', 'select', 'boolean', 'date'];

/** Nombre visible de las claves que se escribieron pegadas o sin tildes. */
const NOMBRES = {
  Arnes: 'Arnés',
  Autoretractil: 'Autorretráctil',
  Retractil: 'Retráctil',
  ConectorTT: 'Conector TT',
  ConectorAN: 'Conector AN',
  EquiposSoldar: 'Equipos de soldar',
  TALADRO: 'Taladro',
  Vehiculos: 'Vehículos',
  'Taldro de banco': 'Taladro de banco',
};

/** «VOLTAJE» → «Voltaje»; lo demás queda como está. */
const etiquetaDe = (clave) =>
  clave === clave.toUpperCase() && /[A-Z]/.test(clave)
    ? clave.charAt(0) + clave.slice(1).toLowerCase()
    : clave;

const caracteristica = (clave, orden) => ({
  name: clave,
  label: etiquetaDe(clave),
  type: 'text',
  required: false,
  obsoleto: false,
  orden,
});

async function main() {
  await conBase(async (db) => {
    const tipos = db.collection('config_formularios');
    const equipos = db.collection('equipos');

    // Las claves de especificaciones que usa cada tipo de equipo activo.
    const enUso = new Map();
    for await (const e of equipos.find(
      { activo: { $ne: false } },
      { projection: { tipo_equipo: 1, especificaciones: 1 } },
    )) {
      const claves = enUso.get(e.tipo_equipo) ?? new Map();
      for (const k of Object.keys(e.especificaciones ?? {})) {
        claves.set(k, (claves.get(k) ?? 0) + 1);
      }
      enUso.set(e.tipo_equipo, claves);
    }

    const todos = await tipos.find({}).toArray();
    const porClave = new Map(todos.map((t) => [t.tipo_equipo, t]));
    let cambiados = 0;

    for (const t of todos) {
      if (t.activo === false) continue;
      const set = {};
      if (!t.nombre) set.nombre = NOMBRES[t.tipo_equipo] ?? t.tipo_equipo;
      if (!Array.isArray(t.alias)) set.alias = [];
      if (!t.version) set.version = 1;

      const campos = (t.campos ?? []).map((c, i) => ({
        ...c,
        type: TIPOS_VALIDOS.includes(c.type) ? c.type : 'text',
        required: !!c.required && !c.obsoleto,
        obsoleto: !!c.obsoleto,
        orden: Number.isInteger(c.orden) ? c.orden : i,
      }));
      const declaradas = new Set(campos.map((c) => c.name));
      const faltan = [...(enUso.get(t.tipo_equipo) ?? new Map())]
        .filter(([k]) => !declaradas.has(k))
        .sort((a, b) => b[1] - a[1]);
      for (const [k] of faltan) campos.push(caracteristica(k, campos.length));
      if (JSON.stringify(campos) !== JSON.stringify(t.campos ?? [])) {
        set.campos = campos;
      }

      if (Object.keys(set).length === 0) continue;
      cambiados++;
      const detalle = [
        set.nombre && `nombre «${set.nombre}»`,
        faltan.length &&
          `agrega ${faltan.map(([k, n]) => `${k} (${n} equipos)`).join(', ')}`,
        set.campos && !faltan.length && 'completa tipo/orden/obsoleto de sus características',
      ].filter(Boolean);
      console.log(`  ${t.tipo_equipo}: ${detalle.join('; ') || 'completa campos'}`);
      if (APLICAR) {
        await tipos.updateOne({ _id: t._id }, { $set: set });
      }
    }

    const sinTipo = [...enUso.keys()].filter((k) => !porClave.has(k)).sort();
    const deBaja = [...enUso.keys()].filter((k) => porClave.get(k)?.activo === false);
    for (const clave of sinTipo) {
      const claves = [...enUso.get(clave)].sort((a, b) => b[1] - a[1]);
      const doc = {
        tipo_equipo: clave,
        nombre: NOMBRES[clave] ?? clave,
        alias: [],
        version: 1,
        campos: claves.map(([k], i) => caracteristica(k, i)),
        activo: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      console.log(
        `  ${clave}: tipo NUEVO «${doc.nombre}» con ${claves.map(([k, n]) => `${k} (${n})`).join(', ') || 'sin características'}`,
      );
      if (APLICAR) await tipos.insertOne(doc);
    }
    for (const clave of deBaja) {
      console.log(`  ⚠ ${clave}: hay equipos activos de un tipo dado de baja. Revíselo a mano.`);
    }

    console.log(
      `\nTipos que se completan: ${cambiados} · tipos nuevos: ${sinTipo.length}`,
    );
  });
}

main().catch((e) => {
  console.error('ERROR:', e.message);
  process.exitCode = 1;
});
