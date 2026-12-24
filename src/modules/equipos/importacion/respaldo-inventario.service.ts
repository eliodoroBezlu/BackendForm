import { Injectable, Logger } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, mongo } from 'mongoose';
import { promises as fs } from 'fs';
import * as path from 'path';

/**
 * Lo que una importación del Excel puede tocar: el inventario, el catálogo de
 * tipos, las ubicaciones y las clasificaciones.
 */
const COLECCIONES = [
  'equipos',
  'config_formularios',
  'ubicacions',
  'clasificaciones',
] as const;

/**
 * Respaldo del inventario antes de aplicar una importación.
 *
 * Ahora que el sistema es la fuente de la verdad, una hoja vieja puede pisar
 * lo que se cargó en pantalla. Cada importación deja antes una copia en
 * `respaldos/<AAAA-MM-DD_HHMMSS>_importacion/`, con el mismo formato que
 * `scripts/respaldar-colecciones.cjs` (EJSON: conserva ObjectId y fechas), así
 * que se restaura con el mismo script:
 *
 *   node scripts/respaldar-colecciones.cjs --restaurar respaldos/<carpeta>/equipos.json
 */
@Injectable()
export class RespaldoInventarioService {
  private readonly logger = new Logger(RespaldoInventarioService.name);

  constructor(@InjectConnection() private readonly conexion: Connection) {}

  /** Escribe el respaldo y devuelve la carpeta (relativa a la raíz del backend). */
  async respaldar(): Promise<string> {
    const marca = new Date()
      .toISOString()
      .replace('T', '_')
      .replace(/[:]/g, '')
      .slice(0, 17);
    const relativa = path.join('respaldos', `${marca}_importacion`);
    const carpeta = path.join(process.cwd(), relativa);
    await fs.mkdir(carpeta, { recursive: true });

    for (const nombre of COLECCIONES) {
      const coleccion = this.conexion.collection(nombre);
      const [docs, indices] = await Promise.all([
        coleccion.find({}).toArray(),
        coleccion.indexes().catch(() => []),
      ]);
      await fs.writeFile(
        path.join(carpeta, `${nombre}.json`),
        mongo.BSON.EJSON.stringify(
          { coleccion: nombre, indices, docs },
          undefined,
          2,
          { relaxed: false },
        ),
      );
    }
    this.logger.log(`Respaldo del inventario en ${relativa}`);
    return relativa.replace(/\\/g, '/');
  }
}
