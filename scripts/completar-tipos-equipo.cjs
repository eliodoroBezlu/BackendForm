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
 *      Si el tipo ya declaraba esa característica con otra escritura que ningún
 *      equipo usa (`rpms` y los datos están en `RPMs`), se corrige la clave
 *      declarada en vez de dejar dos, una siempre vacía.
 *   5. Una característica obligatoria que no todos los equipos tienen pasa a
 *      opcional: si no, esos equipos no se pueden editar hasta completarla.
 *
 * No cambia ningún equipo. La clave del tipo no se toca (para corregir la clave de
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

/** «Diametro de disco» y «diametro_disco» son la misma característica. */
const escritura = (clave) =>
  clave
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((p) => p && p !== 'de')
    .join(' ');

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
    const cuantos = new Map();
    for await (const e of equipos.find(
      { activo: { $ne: false } },
      { projection: { tipo_equipo: 1, especificaciones: 1 } },
    )) {
      cuantos.set(e.tipo_equipo, (cuantos.get(e.tipo_equipo) ?? 0) + 1);
      const claves = enUso.get(e.tipo_equipo) ?? new Map();
      for (const [k, v] of Object.entries(e.especificaciones ?? {})) {
        if (v === null || v === undefined || v === '') continue;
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
      const usadas = enUso.get(t.tipo_equipo) ?? new Map();
      const corregidas = [];
      for (const c of campos) {
        if (usadas.has(c.name)) continue;
        const conDatos = [...usadas.keys()].filter(
          (k) =>
            escritura(k) === escritura(c.name) &&
            !campos.some((otro) => otro.name === k),
        );
        if (conDatos.length !== 1) continue;
        corregidas.push(`${c.name} → ${conDatos[0]}`);
        c.name = conDatos[0];
      }
      const total = cuantos.get(t.tipo_equipo) ?? 0;
      const opcionales = campos.filter(
        (c) => c.required && (usadas.get(c.name) ?? 0) < total,
      );
      for (const c of opcionales) c.required = false;
      const declaradas = new Set(campos.map((c) => c.name));
      const faltan = [...usadas]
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
        corregidas.length && `corrige la clave ${corregidas.join(', ')}`,
        opcionales.length &&
          `deja opcional ${opcionales
            .map((c) => `${c.name} (la tienen ${usadas.get(c.name) ?? 0} de ${total})`)
            .join(', ')}`,
        faltan.length &&
          `agrega ${faltan.map(([k, n]) => `${k} (${n} equipos)`).join(', ')}`,
        set.campos &&
          !faltan.length &&
          !corregidas.length &&
          !opcionales.length &&
          'completa tipo/orden/obsoleto de sus características',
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
