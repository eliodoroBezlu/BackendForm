/**
 * Lo que comparten los scripts del inventario dinámico
 * (FormNext/.../mds/implementation_planInventarioDinamico.md):
 *
 *   - la base: `MONGODB_URI` manda sobre el `.env` (así se corren contra
 *     producción sin editar el `.env` local);
 *   - simulación por defecto: sin `--apply` no se escribe nada;
 *   - las mismas reglas de nombres que el backend.
 *
 * Antes de `--apply`, respaldar con `node scripts/respaldar-colecciones.cjs …`.
 */
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const RAIZ = path.join(__dirname, '..');
const APLICAR = process.argv.includes('--apply');

function uri() {
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI.trim();
  const env = fs.readFileSync(path.join(RAIZ, '.env'), 'utf8');
  const m = env.match(/^MONGODB_URI=(.*)$/m);
  if (!m) throw new Error('No se encontró MONGODB_URI en .env');
  return m[1].trim().replace(/^["']|["']$/g, '');
}

/** Servidor y base, sin usuario ni contraseña: para confirmar a dónde se escribe. */
const destino = (u) => u.replace(/\/\/[^@/]*@/, '//').replace(/\?.*$/, '');

/** El valor de `--nombre valor` en la línea de comandos. */
function argumento(nombre) {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Conecta, muestra a qué base y en qué modo, corre `trabajo(db)` y cierra. */
async function conBase(trabajo) {
  const u = uri();
  console.log(`Base: ${destino(u)}`);
  console.log(APLICAR ? 'Modo: APLICAR\n' : 'Modo: simulación (no escribe nada)\n');
  const cliente = new MongoClient(u);
  await cliente.connect();
  try {
    await trabajo(cliente.db());
    if (!APLICAR) console.log('\nSin --apply: no se escribió nada.');
  } finally {
    await cliente.close();
  }
}

/** Misma regla que `normalizarNombre` del backend: sin tildes, mayúsculas, espacios simples. */
const normalizarNombre = (t) =>
  String(t ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

/** Misma regla que `normalizarTexto` de `config-formulario/domain/caracteristicas.ts`. */
const normalizarTexto = (t) =>
  String(t ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Buscador de personas del padrón por nombre, con la regla del importador
 * (`ResolucionOrganizacionalService.responsableDelPadron`): primero el nombre
 * exacto; si no, con dos palabras o más, todas sus palabras en la nómina y una
 * sola coincidencia.
 */
async function buscadorDelPadron(db) {
  const trabajadores = await db
    .collection('trabajadors')
    .find({ activo: { $ne: false } }, { projection: { nomina: 1 } })
    .toArray();
  const conNombre = trabajadores.map((t) => ({ ...t, clave: normalizarNombre(t.nomina) }));
  return (nombre) => {
    const buscado = normalizarNombre(nombre);
    if (!buscado) return undefined;
    const exactos = conNombre.filter((t) => t.clave === buscado);
    if (exactos.length === 1) return exactos[0];
    if (exactos.length > 1) return undefined;
    const palabras = buscado.split(/[^A-Z0-9]+/).filter((p) => p.length > 2);
    if (buscado.split(/[^A-Z0-9]+/).filter(Boolean).length < 2 || palabras.length === 0) {
      return undefined;
    }
    const hallados = conNombre.filter((t) => palabras.every((p) => t.clave.includes(p)));
    return hallados.length === 1 ? hallados[0] : undefined;
  };
}

module.exports = {
  APLICAR,
  argumento,
  conBase,
  normalizarNombre,
  normalizarTexto,
  buscadorDelPadron,
};
