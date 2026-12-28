import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Area } from '../area/schemas/area.schema';
import { Equipo } from '../equipos/schemas/equipo.schema';
import { claseDeEstado } from '../equipos/domain/estado-equipo';
import { TemplateHerraEquiposService } from '../template-herra-equipos/template-herra-equipos.service';
import { MatrizInspecciones } from './schemas/matriz-inspecciones.schema';
import type { GuardarMatrizDto } from './dto/guardar-matriz.dto';
import {
  agruparAreas,
  matrizInicial,
  problemaDeLaMatriz,
  SISTEMAS_DE_EMERGENCIA,
  type GrupoDeAreas,
} from './domain/matriz';

const CLAVE = 'matriz';
const CLAVE_DUPLICADA = 11000;

/** Cuántos equipos hay de cada tipo. */
type PorTipo = Record<string, number>;

/** La matriz de inspecciones, con lo que el inventario dice de cada área. */
@Injectable()
export class MatrizInspeccionesService {
  constructor(
    @InjectModel(MatrizInspecciones.name)
    private readonly matrices: Model<MatrizInspecciones>,
    @InjectModel(Area.name) private readonly areas: Model<Area>,
    @InjectModel(Equipo.name) private readonly equipos: Model<Equipo>,
    private readonly plantillas: TemplateHerraEquiposService,
  ) {}

  async obtener() {
    const [guardada, grupos, inventario, plantillas] = await Promise.all([
      this.guardada(),
      this.grupos(),
      this.inventario(),
      this.plantillas.findAll(),
    ]);
    const { columnas, filas } = guardada ?? matrizInicial(grupos);

    const orden = (g: GrupoDeAreas) =>
      filas.findIndex((f) => f.areas.some((a) => g.areas.includes(a)));
    return {
      version: guardada?.version ?? 0,
      actualizadoPor: guardada?.actualizadoPor,
      actualizadoEn: guardada?.updatedAt,
      columnas,
      confirmadas: guardada?.confirmadas ?? [],
      filas: grupos
        .map((g) => {
          const suyas = filas.filter((f) =>
            f.areas.some((a) => g.areas.includes(a)),
          );
          return {
            nombre: g.nombre,
            areas: g.areas,
            enLaMatriz: suyas.length > 0,
            columnas: [...new Set(suyas.flatMap((f) => f.columnas))],
            equipos: sumar(g.areas.map((a) => inventario.get(a) ?? {})),
            orden: suyas.length > 0 ? orden(g) : filas.length,
          };
        })
        .sort((a, b) => a.orden - b.orden)
        .map(({ orden: _, ...fila }) => fila),
      formatos: [
        {
          codigo: SISTEMAS_DE_EMERGENCIA,
          nombre: 'Módulo de sistemas de emergencia',
          tipos: [] as string[],
        },
        // Una por código: si quedaran dos vigentes, vale la más nueva.
        ...plantillas
          .filter(
            (p, i) => plantillas.findIndex((o) => o.code === p.code) === i,
          )
          .map((p) => ({
            codigo: p.code,
            nombre: p.name,
            tipos: p.tiposEquipo ?? [],
          }))
          .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
      ],
    };
  }

  async guardar(dto: GuardarMatrizDto, usuario: string) {
    const problema = problemaDeLaMatriz(dto.columnas, dto.filas);
    if (problema) throw new BadRequestException(problema);

    const [guardada, grupos] = await Promise.all([
      this.guardada(),
      this.grupos(),
    ]);
    // Un área dada de baja no se ve en pantalla: lo suyo se conserva.
    const activas = new Set(grupos.flatMap((g) => g.areas));
    const enPantalla = new Set(dto.filas.flatMap((f) => f.areas));
    const deBaja = (guardada?.filas ?? []).filter((f) =>
      f.areas.every((a) => !activas.has(a) && !enPantalla.has(a)),
    );
    const cambios = {
      columnas: dto.columnas,
      filas: [...dto.filas, ...deBaja],
      confirmadas: [...new Set(dto.confirmadas)],
      actualizadoPor: usuario,
    };

    if (dto.version === 0) {
      try {
        await this.matrices.create({ clave: CLAVE, version: 1, ...cambios });
      } catch (e) {
        if ((e as { code?: number }).code === CLAVE_DUPLICADA)
          throw this.otroGuardo();
        throw e;
      }
    } else {
      const res = await this.matrices
        .updateOne(
          { clave: CLAVE, version: dto.version },
          { $set: cambios, $inc: { version: 1 } },
        )
        .exec();
      if (res.matchedCount === 0) throw this.otroGuardo();
    }
    return this.obtener();
  }

  // ── Interno ───────────────────────────────────────────────────────────────

  private guardada() {
    return this.matrices
      .findOne({ clave: CLAVE })
      .lean<MatrizInspecciones>()
      .exec();
  }

  private async grupos(): Promise<GrupoDeAreas[]> {
    const areas = await this.areas
      .find({})
      .select('nombre')
      .sort({ _id: 1 })
      .lean<{ _id: Types.ObjectId; nombre: string }[]>()
      .exec();
    return agruparAreas(
      areas.map((a) => ({ id: String(a._id), nombre: a.nombre })),
    );
  }

  /** Los equipos de cada área por tipo, sin los dados de baja. */
  private async inventario(): Promise<Map<string, PorTipo>> {
    const grupos = await this.equipos.aggregate<{
      _id: { area?: Types.ObjectId; tipo: string; estado?: string };
      n: number;
    }>([
      {
        $group: {
          _id: { area: '$area_id', tipo: '$tipo_equipo', estado: '$estado' },
          n: { $sum: 1 },
        },
      },
    ]);
    const porArea = new Map<string, PorTipo>();
    for (const { _id, n } of grupos) {
      if (!_id.area || claseDeEstado(_id.estado) === 'de-baja') continue;
      const area = String(_id.area);
      porArea.set(area, sumar([porArea.get(area) ?? {}, { [_id.tipo]: n }]));
    }
    return porArea;
  }

  private otroGuardo() {
    return new ConflictException(
      'Alguien guardó cambios en la matriz mientras usted la editaba. Recargue la página para verlos.',
    );
  }
}

function sumar(cuentas: readonly PorTipo[]): PorTipo {
  const total: PorTipo = {};
  for (const c of cuentas)
    for (const [tipo, n] of Object.entries(c))
      total[tipo] = (total[tipo] ?? 0) + n;
  return total;
}
