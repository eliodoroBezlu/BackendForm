/**
 * Completa placa, color y año de los vehículos con la lista revisada a mano
 * (`importaciones/Vehiculos-placa-color-anio-por-revisar.xlsx`), que sale de lo
 * que los inspectores escribieron en el formulario 3.04.P48.F03.
 *
 *   1. El tipo «Vehiculos» gana las características Color y Año, si no las tiene.
 *   2. Cada vehículo recibe lo que le **falta**: un dato ya cargado no se pisa;
 *      si es distinto, se avisa. Una celda vacía no borra nada.
 *   3. El formulario llena solos el color y el año al elegir el vehículo.
 *
 * No toca inspecciones. Idempotente. Simulación por defecto.
 *
 * Antes de --apply:
 *   node scripts/respaldar-colecciones.cjs equipos config_formularios templateherraequipos
 *
 * Uso:
 *   node scripts/completar-vehiculos.cjs --archivo <lista.xlsx> [--apply]
 */
const ExcelJS = require('exceljs');
const { APLICAR, argumento, conBase } = require('./_comun-inventario.cjs');

const TIPO = 'Vehiculos';
const PLANTILLA = '3.04.P48.F03';
const NUEVAS = [
  { name: 'color', label: 'Color', type: 'text' },
  { name: 'ano', label: 'Año', type: 'number', min: 1980, max: 2100 },
];
const CAMPOS_DEL_FORMULARIO = { COLOR: 'espec:color', 'AÑO VEH./EQU.': 'espec:ano' };

const texto = (celda) => {
  const v = celda?.value;
  if (v === null || v === undefined) return '';
  if (v.richText) return v.richText.map((r) => r.text).join('').trim();
  return String(v.result ?? v.text ?? v).trim();
};

async function leerLista(archivo) {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.readFile(archivo);
  const hoja = libro.getWorksheet('Vehiculos');
  if (!hoja) throw new Error('El Excel no tiene la hoja «Vehiculos»');
  const columna = {};
  hoja.getRow(1).eachCell((c, i) => (columna[texto(c)] = i));
  for (const t of ['Código', 'Placa', 'Color', 'Año'])
    if (!columna[t]) throw new Error(`Falta la columna «${t}»`);
  const filas = [];
  hoja.eachRow((r, i) => {
    const de = (t) => texto(r.getCell(columna[t]));
    if (i > 1 && de('Código'))
      filas.push({ codigo: de('Código'), placa: de('Placa'), color: de('Color'), ano: de('Año') });
  });
  return filas;
}

async function main() {
  const archivo = argumento('archivo');
  if (!archivo) throw new Error('Indique la lista: --archivo <lista.xlsx>');
  const filas = await leerLista(archivo);

  await conBase(async (db) => {
    const tipos = db.collection('config_formularios');
    const tipo = await tipos.findOne({ tipo_equipo: TIPO });
    if (!tipo) throw new Error(`No existe el tipo «${TIPO}»`);
    const faltan = NUEVAS.filter((n) => !tipo.campos.some((c) => c.name === n.name));
    console.log(`Tipo Vehículos: ${faltan.length ? `agrega ${faltan.map((c) => c.label).join(' y ')}` : 'ya tiene Color y Año'}`);
    if (faltan.length && APLICAR)
      await tipos.updateOne(
        { _id: tipo._id },
        {
          $push: {
            campos: {
              $each: faltan.map((c, i) => ({
                ...c,
                required: false,
                options: [],
                obsoleto: false,
                orden: tipo.campos.length + i,
              })),
            },
          },
        },
      );

    const equipos = db.collection('equipos');
    const cuenta = { placa: 0, color: 0, ano: 0 };
    let cambiados = 0;
    for (const f of filas) {
      const encontrados = await equipos.find({ tipo_equipo: TIPO, codigo: f.codigo }).toArray();
      if (encontrados.length !== 1) {
        console.log(`  ⚠ ${f.codigo}: ${encontrados.length ? 'hay más de uno' : 'no está en el inventario'}, se salta`);
        continue;
      }
      const e = encontrados[0];
      const ano = f.ano ? Number(f.ano) : undefined;
      if (f.ano && !(Number.isInteger(ano) && ano >= 1980 && ano <= 2100)) {
        console.log(`  ⚠ ${f.codigo}: el año «${f.ano}» no es válido, no se carga`);
      }
      const nuevos = [
        ['placa', 'placa', e.placa, f.placa.toUpperCase().replace(/\s+/g, '')],
        ['color', 'especificaciones.color', e.especificaciones?.color, f.color],
        ['ano', 'especificaciones.ano', e.especificaciones?.ano, ano >= 1980 && ano <= 2100 ? ano : ''],
      ];
      const set = {};
      for (const [nombre, ruta, actual, nuevo] of nuevos) {
        if (nuevo === '' || nuevo === undefined) continue;
        if (actual !== undefined && actual !== null && actual !== '') {
          if (String(actual) !== String(nuevo))
            console.log(`  ⚠ ${f.codigo}: ya tiene ${nombre} «${actual}»; no se pisa con «${nuevo}»`);
          continue;
        }
        set[ruta] = nuevo;
        cuenta[nombre]++;
      }
      if (Object.keys(set).length === 0) continue;
      cambiados++;
      console.log(`  ${f.codigo}: ${Object.values(set).join(' · ')}`);
      if (APLICAR) await equipos.updateOne({ _id: e._id }, { $set: { ...set, updatedAt: new Date() } });
    }
    console.log(`\nVehículos que se completan: ${cambiados} de ${filas.length} (placa ${cuenta.placa}, color ${cuenta.color}, año ${cuenta.ano})`);

    const plantillas = db.collection('templateherraequipos');
    for (const p of await plantillas.find({ code: PLANTILLA, estadoRevision: { $ne: 'obsoleta' } }).toArray()) {
      const set = {};
      p.verificationFields.forEach((c, i) => {
        const dato = CAMPOS_DEL_FORMULARIO[c.label.trim()];
        if (dato && !c.datoEquipo) set[`verificationFields.${i}.datoEquipo`] = dato;
      });
      console.log(`Formulario ${PLANTILLA}: ${Object.keys(set).length ? `${Object.keys(set).length} campos se llenarán solos` : 'ya conectado'}`);
      if (Object.keys(set).length && APLICAR) await plantillas.updateOne({ _id: p._id }, { $set: set });
    }
  });
}

main().catch((e) => {
  console.error('ERROR:', e.message);
  process.exit(1);
});
