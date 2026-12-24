/**
 * Convierte la «Lista maestra de inspección periódica de polipastos» que
 * entrega el organismo certificador (formato 3.04.P37.F41: una hoja por área,
 * tabla desde la fila 8) al Excel que acepta Importar del inventario: una
 * hoja «Tecle» con la cabecera en la fila 1.
 *
 * No toca la base: solo lee el archivo del certificador y escribe el
 * convertido. Lo que cambia respecto del original queda en el informe que
 * imprime, para revisarlo antes de pasar el archivo por la vista previa.
 *
 *   node scripts/convertir-lista-maestra-tecles.cjs <lista.xlsx> <salida.xlsx>
 *
 * El código del equipo es su TAG (210HS01…), sin espacios. El tipo
 * «Tecle» tiene que existir en Tipos de equipo con las características de
 * CARACTERISTICAS (mismas etiquetas) antes de importar.
 */
const ExcelJS = require('exceljs');

/** Hoja del certificador → área del maestro y ubicación. */
const HOJAS = {
  Chancado: { area: 'Chancado', ubicacion: 'Taller de chancado' },
  Molino: { area: 'Molienda', ubicacion: 'Taller de molienda' },
  Flotacion: { area: 'Flotacion', ubicacion: 'Taller de flotacion' },
  Filtro: { area: 'Filtros', ubicacion: 'Taller de filtros' },
  Soldadura: { area: 'Taller Soldadura', ubicacion: 'TALLER DE SOLDADURA' },
  Lubricacion: { area: 'Lubricacion', ubicacion: 'Taller de lubricacion' },
  Electrico: { area: 'Electrico', ubicacion: 'taller electrico' },
  TTM: { area: 'Contratista TTMB', ubicacion: 'TTM Taller Gomeria' },
  Generador: { area: 'Generacion', ubicacion: 'Taller de generadores' },
};
/** Hojas que no se cargan todavía (Modificaciones: falta definir su área). */
const OMITIR = new Set(['Modificacion', 'Sheet2']);

const CLASIFICACION = 'Herramientas_de_izaje';

/** Correcciones de tipeo confirmadas en la lista 2026, por TAG. */
const CORRECCIONES = {
  '250HS064': { tension: '2260' }, // 22260 kg para un tecle de 2 t
  '710HS119': { cap: '1' }, // capacidad escrita en kg (1000)
  '230HS027': { cadena: '8X24' }, // 18X24
  '250HS017': { serie: '653B121070' }, // 365B…: dígitos invertidos
};

/** Valores que en la lista significan «no hay dato». */
const SIN_DATO =
  /^(n\/?i|n\/?d|nd|no posee|no identificado|no disponible|no asignad[oa]|sin fecha|no realizada|asignar certificado|-)$/i;

const MARCAS = new Map([
  ['yale', 'Yale'],
  ['columbus mckinnon', 'Columbus McKinnon'],
  ['cm', 'Columbus McKinnon'],
  ['konecranes', 'Konecranes'],
  ['konecrane', 'Konecranes'],
  ['korecrane', 'Konecranes'],
]);
const MODELOS = new Map([
  ['653 b', '653B'],
  ['vs plus', 'VS Plus'],
  ['cm 2000', 'CM2000'],
  ['km serie ii', 'KM Serie II'],
  ['km series ii', 'KM Serie II'],
  ['vs', 'VS'],
]);

const texto = (c) => {
  let v = c.value;
  if (v && typeof v === 'object') {
    if (v.richText) v = v.richText.map((t) => t.text).join('');
    else if ('result' in v) v = v.result;
    else if (v instanceof Date) v = v.toISOString().slice(0, 10);
    else if (v.text) v = v.text;
  }
  return v === null || v === undefined
    ? ''
    : String(v).replace(/\s+/g, ' ').trim();
};
const dato = (v) => (SIN_DATO.test(v) ? '' : v);
const fechaIso = (v) => {
  const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
};

const CABECERA = [
  'Cód. Nuevo Asig',
  'Item',
  'Clasificación',
  'Area',
  'Ubicación',
  'Descripción del equipo',
  'Marca',
  'Modelo',
  'Número de serie',
  'Estado',
  'Observaciones',
  // Características del tipo «Tecle» (por etiqueta):
  'Accionamiento',
  'Capacidad',
  'Cadena',
  'Color',
  'Año de fabricación',
  'Carga de prueba',
  'Organismo certificador',
  'N° de certificado',
  'Fecha de certificación',
  'Vencimiento del certificado',
];

async function main() {
  const [entrada, salida] = process.argv.slice(2);
  if (!entrada || !salida) {
    console.error(
      'Uso: node scripts/convertir-lista-maestra-tecles.cjs <lista.xlsx> <salida.xlsx>',
    );
    process.exit(1);
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(entrada);
  const informe = [];
  const filas = [];

  for (const ws of wb.worksheets) {
    if (OMITIR.has(ws.name)) {
      informe.push(`Hoja «${ws.name}»: omitida.`);
      continue;
    }
    const destino = HOJAS[ws.name];
    if (!destino) {
      informe.push(
        `Hoja «${ws.name}»: no está en HOJAS, se omite. Agregarla si corresponde.`,
      );
      continue;
    }
    const organismo = texto(ws.getCell('E4'));
    const fechaCert = fechaIso(texto(ws.getCell('E6')));
    ws.eachRow({ includeEmpty: false }, (row, r) => {
      if (r <= 8) return;
      const v = [];
      row.eachCell({ includeEmpty: true }, (c, i) => (v[i] = texto(c)));
      const nota = v.slice(15).filter(Boolean).join(' ');
      const crudo = v[2] ?? '';
      if (!crudo) {
        if (v[3])
          informe.push(
            `«${ws.name}» fila ${r}: sin código (${v[3]} ${v[4] ?? ''} ${v[7] ?? ''} t${nota ? `, «${nota}»` : ''}); no se carga.`,
          );
        return;
      }
      const codigo = crudo.replace(/\s+/g, '').toUpperCase();
      if (codigo !== crudo)
        informe.push(`${crudo} → ${codigo}: código sin espacios.`);
      const f = {
        hoja: ws.name,
        fila: r,
        codigo,
        nota,
        ...destino,
        tipo: v[3] ?? '',
        marca: dato(v[4] ?? ''),
        modelo: dato(v[5] ?? ''),
        serie: dato(v[6] ?? ''),
        cap: dato(v[7] ?? ''),
        color: dato(v[8] ?? ''),
        cadena: dato(v[9] ?? ''),
        anio: dato(v[10] ?? ''),
        tension: dato(v[11] ?? ''),
        cert: dato(v[12] ?? ''),
        venc: v[13] ?? '',
        com: v[14] ?? '',
      };
      for (const [campo, valor] of Object.entries(CORRECCIONES[codigo] ?? {})) {
        informe.push(`${codigo}: ${campo} «${f[campo]}» → «${valor}».`);
        f[campo] = valor;
      }
      f.certificado = /^\d{4}-\d{2}-\d{2}$/.test(f.venc);
      f.organismo = f.certificado ? organismo : '';
      f.fechaCert = f.certificado ? fechaCert : '';
      filas.push(f);
    });
  }

  // Un TAG repetido: si es el mismo equipo (misma serie, o mismos datos) se
  // queda la fila certificada; si son equipos distintos, el que la lista marca
  // como «repetido» (o el segundo) recibe el sufijo -1, -2…
  const porCodigo = new Map();
  for (const f of filas)
    porCodigo.set(f.codigo, [...(porCodigo.get(f.codigo) ?? []), f]);
  const finales = [];
  for (const [codigo, grupo] of porCodigo) {
    if (grupo.length === 1) {
      finales.push(grupo[0]);
      continue;
    }
    const firma = (f) => f.serie || `${f.marca}|${f.modelo}|${f.cap}|${f.tipo}`;
    if (new Set(grupo.map(firma)).size === 1) {
      const elegida = grupo.find((f) => f.certificado) ?? grupo[0];
      finales.push(elegida);
      informe.push(
        `${codigo}: mismo equipo en ${grupo.map((f) => `«${f.hoja}» fila ${f.fila}`).join(' y ')}; se queda «${elegida.hoja}» fila ${elegida.fila}${elegida.certificado ? ' (certificada)' : ''}.`,
      );
      continue;
    }
    const orden = [...grupo].sort(
      (a, b) =>
        Number(/repetido/i.test(a.nota)) - Number(/repetido/i.test(b.nota)),
    );
    orden.forEach((f, i) => {
      if (i > 0) {
        f.codigo = `${codigo}-${i}`;
        informe.push(
          `${codigo}: equipos distintos con el mismo TAG; «${f.hoja}» fila ${f.fila} (${f.tipo} ${f.cap} t) pasa a ${f.codigo}.`,
        );
      }
      finales.push(f);
    });
  }

  // Normalización de valores.
  const salidaWb = new ExcelJS.Workbook();
  const hoja = salidaWb.addWorksheet('Tecle');
  hoja.addRow(CABECERA);
  hoja.getRow(1).font = { bold: true };
  const dudas = [];
  for (const f of finales) {
    let marca = MARCAS.get(f.marca.toLowerCase()) ?? f.marca;
    let modelo = MODELOS.get(f.modelo.toLowerCase()) ?? f.modelo;
    // Bravo y Tralift son modelos de Tractel; en algunas filas vienen como marca.
    if (/^bravo$/i.test(marca)) [marca, modelo] = ['Tractel', 'Bravo'];
    if (/^tralift$/i.test(marca)) [marca, modelo] = ['Tractel', 'Tralift'];
    if (/^chain hoist$/i.test(marca))
      [marca, modelo] = ['', modelo || 'Chain Hoist'];
    if (/^t+ractel$/i.test(modelo)) modelo = 'Bravo';
    const accionamiento = /palanca|señorita/i.test(f.tipo)
      ? 'Palanca'
      : 'Cadena';
    const cap = f.cap.replace(',', '.');
    let anio = /^\d{4}$/.test(f.anio) ? f.anio : '';
    if (anio && (Number(anio) < 1950 || Number(anio) > 2100)) {
      informe.push(`${f.codigo}: año «${anio}» descartado.`);
      anio = '';
    }
    const tension = /^\d+(\.\d+)?$/.test(f.tension) ? f.tension : '';
    if (tension && cap) {
      const r = Number(tension) / (Number(cap) * 1000);
      if (r < 0.9 || r > 1.5)
        dudas.push(
          `${f.codigo}: carga de prueba ${tension} kg para ${cap} t; revisar.`,
        );
    }
    const noCumple = /no cumple/i.test(f.venc);
    // Solo se inspecciona lo operativo, y un tecle sin certificación vigente
    // no lo es. Ojo: un estado vacío el sistema lo toma como «Operativo».
    const observaciones = [
      /^inspeccion y mantenimiento$/i.test(f.com) ? '' : f.com,
      noCumple ? 'Certificación: no cumple' : '',
      !noCumple && !f.certificado ? 'Sin certificación vigente' : '',
      f.nota,
    ]
      .filter(Boolean)
      .join('. ');
    hoja.addRow([
      f.codigo,
      'Tecle',
      CLASIFICACION,
      f.area,
      f.ubicacion,
      `Tecle a ${accionamiento.toLowerCase()}${cap ? ` ${cap} t` : ''}`,
      marca,
      modelo,
      f.serie,
      f.certificado && !noCumple ? 'Operativo' : 'Inoperativo',
      observaciones,
      accionamiento,
      cap,
      f.cadena
        .toUpperCase()
        .replace(/\s+/g, '')
        .replace('RODILLOS', 'Rodillos'),
      f.color,
      anio,
      tension,
      f.organismo,
      f.cert,
      f.fechaCert,
      f.certificado ? f.venc : '',
    ]);
  }
  hoja.columns.forEach((c) => (c.width = 18));
  await salidaWb.xlsx.writeFile(salida);

  const porArea = new Map();
  for (const f of finales) porArea.set(f.area, (porArea.get(f.area) ?? 0) + 1);
  console.log(`Convertidos: ${finales.length} tecles → ${salida}`);
  console.log(
    `Por área: ${[...porArea].map(([a, n]) => `${a} ${n}`).join(', ')}`,
  );
  console.log(
    `Sin certificación vigente: ${finales.filter((f) => !f.certificado).length}`,
  );
  console.log('\nCambios respecto de la lista:\n  ' + informe.join('\n  '));
  if (dudas.length)
    console.log('\nPara revisar (no se cambiaron):\n  ' + dudas.join('\n  '));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
