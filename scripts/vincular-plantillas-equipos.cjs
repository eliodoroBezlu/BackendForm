/**
 * Conecta las plantillas de herramientas con el inventario de forma explícita:
 *
 *   1. `tiposEquipo`: los tipos que ofrece el selector de cada plantilla. Se
 *      toman del mapa fijo que tenía el frontend (`TEMPLATE_EQUIPMENT_MAP`),
 *      resueltos contra el catálogo (clave, nombre o un nombre anterior).
 *   2. `verificationFields[].datoEquipo`: de qué dato del equipo sale cada
 *      campo de la cabecera. Se **propone** con la misma heurística que usaba
 *      el formulario (`resolveAutofillValue`), así el resultado es el mismo
 *      que hoy, pero escrito en la plantilla y editable desde el constructor.
 *
 * Revise la simulación antes de aplicar: cada propuesta sale en pantalla. Un
 * campo que ya tiene `datoEquipo` no se toca; un campo que la heurística no
 * reconoce queda sin dato (el formulario lo deja para que lo escriba el
 * inspector, como hoy).
 *
 * Idempotente.
 *
 * Antes de `--apply`:
 *   node scripts/respaldar-colecciones.cjs templateherraequipos
 *
 * Uso:
 *   node scripts/vincular-plantillas-equipos.cjs           → simulación
 *   node scripts/vincular-plantillas-equipos.cjs --apply   → aplica
 */
const { APLICAR, conBase, normalizarTexto } = require('./_comun-inventario.cjs');

/** Copia del mapa del frontend al momento de migrar (2026-12-03). */
const MAPA_PLANTILLAS = {
  '1.02.P06.F39': ['Amoladora'],
  '1.02.P06.F40': ['Esmeril de banco'],
  '2.03.P10.F05': ['TALADRO', 'Taldro de banco'],
  '1.02.P06.F42': ['EquiposSoldar'],
  '1.02.P06.F33': ['Escalera'],
  '1.02.P06.F19': ['Arnes', 'ConectorTT', 'ConectorAN', 'Autoretractil', 'Retractil'],
  '3.04.P48.F03': ['Vehiculos'],
};

// ── La heurística del formulario (EquipmentAutofill.ts), traducida a «de qué dato sale» ──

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
const esArea = (l) => norm(l).includes('AREA');
const esUbicacion = (l) => norm(l).includes('UBICACION');
const esMarcaModelo = (l) => norm(l).includes('MARCA') || norm(l).includes('MODELO');
const esSuperintendencia = (l) => norm(l).includes('SUPERINTENDENCIA') && !norm(l).includes('SENIOR');
const esTipo = (l) => norm(l).includes('TIPO') && norm(l) !== 'TIPO VEHICULO';

const VACIAS = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'EL', 'Y']);
const palabras = (t) =>
  norm(t)
    .split(/[^A-Z0-9]+/)
    .filter((p) => p.length >= 3 && !VACIAS.has(p));
const nombranLoMismo = (a, b) => {
  const pa = palabras(a);
  const pb = palabras(b);
  if (!pa.length || !pb.length) return false;
  const [corta, larga] = pa.length <= pb.length ? [pa, pb] : [pb, pa];
  return corta.length >= 2 && corta.every((p) => larga.includes(p));
};
const caracteristicaExacta = (claves, l) =>
  claves.find((k) => norm(k) === norm(l) || nombranLoMismo(k, l));
const caracteristicaParecida = (claves, l) =>
  claves.find((k) => norm(k) === norm(l) || norm(l).includes(norm(k)) || norm(k).includes(norm(l))) ??
  claves.find((k) => nombranLoMismo(k, l));

/** Mismo orden que `resolveAutofillValue`: el primero que reconoce la etiqueta gana. */
function proponer(etiqueta, claves) {
  if (esPlaca(etiqueta)) return 'placa';
  if (esNumeroInterno(etiqueta)) return 'codigo';
  if (esArea(etiqueta)) return 'area';
  if (esUbicacion(etiqueta)) return 'ubicacion';
  if (esMarcaModelo(etiqueta)) return 'marca_modelo';
  if (esSuperintendencia(etiqueta)) return 'superintendencia';
  if (esTipo(etiqueta)) {
    const k = caracteristicaExacta(claves, etiqueta);
    return k ? `espec:${k}` : 'tipo';
  }
  const k = caracteristicaParecida(claves, etiqueta);
  return k ? `espec:${k}` : undefined;
}

async function main() {
  await conBase(async (db) => {
    const catalogo = await db
      .collection('config_formularios')
      .find({ activo: { $ne: false } })
      .toArray();
    const resolver = (texto) => {
      const b = normalizarTexto(texto);
      return (
        catalogo.find((t) => normalizarTexto(t.tipo_equipo) === b) ??
        catalogo.find((t) => t.nombre && normalizarTexto(t.nombre) === b) ??
        catalogo.find((t) => (t.alias ?? []).some((a) => normalizarTexto(a) === b))
      );
    };

    const plantillas = db.collection('templateherraequipos');
    let cambiadas = 0;
    for await (const p of plantillas.find({}, { projection: { code: 1, name: 1, numeroRevision: 1, tiposEquipo: 1, verificationFields: 1 } })) {
      const set = {};
      let tipos = p.tiposEquipo ?? [];
      if (!tipos.length && MAPA_PLANTILLAS[p.code]) {
        const resueltos = MAPA_PLANTILLAS[p.code].map((t) => [t, resolver(t)]);
        for (const [t, r] of resueltos) {
          if (!r) console.log(`  ⚠ ${p.code}: el tipo «${t}» no está en el catálogo (corra antes completar-tipos-equipo.cjs)`);
        }
        tipos = [...new Set(resueltos.filter(([, r]) => r).map(([, r]) => r.tipo_equipo))];
        if (tipos.length) set.tiposEquipo = tipos;
      }
      if (!tipos.length) continue;

      const claves = [
        ...new Set(
          tipos.flatMap((t) => (catalogo.find((c) => c.tipo_equipo === t)?.campos ?? []).map((c) => c.name)),
        ),
      ];
      const propuestas = [];
      const campos = (p.verificationFields ?? []).map((f) => {
        if (f.datoEquipo) return f;
        const dato = proponer(f.label, claves);
        if (!dato) return f;
        propuestas.push(`«${f.label}» ← ${dato}`);
        return { ...f, datoEquipo: dato };
      });
      if (propuestas.length) set.verificationFields = campos;
      if (!Object.keys(set).length) continue;

      cambiadas++;
      console.log(`\n${p.code} rev ${p.numeroRevision ?? '-'} — ${p.name ?? ''}`);
      if (set.tiposEquipo) console.log(`  tipos: ${set.tiposEquipo.join(', ')}`);
      for (const pr of propuestas) console.log(`  ${pr}`);
      if (APLICAR) await plantillas.updateOne({ _id: p._id }, { $set: set });
    }
    console.log(`\nPlantillas que cambian: ${cambiadas}`);
  });
}

main().catch((e) => {
  console.error('ERROR:', e.message);
  process.exitCode = 1;
});
