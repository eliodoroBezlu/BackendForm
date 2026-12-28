import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Difusion } from './schemas/difusion.schema';
import { Asistencia } from './schemas/asistencia.schema';
import type { MetaCharlas } from './schemas/meta-charlas.schema';
import { CharlasCatalogoService } from './charlas-catalogo.service';
import { CharlasPersonasService } from './charlas-personas.service';
import {
  avanceDelMes,
  claveDeCharla,
  resumenHastaHoy,
  type AvanceMes,
  type ListaCerrada,
  type MetaDelMes,
} from './domain/avance';
import {
  diaEnBolivia,
  mesDeDia,
  sumarDias,
  ultimoDiaDelMes,
  type Mes,
} from './domain/fecha-bolivia';
import { nombresGuardados } from '../area/domain/areas-juntas';
import { EMPRESA_TITULAR } from './domain/personas';
import { DIAS_ENTRE_DIFUSIONES, DIFUSIONES_POR_CHARLA } from './domain/tipos';

const MESES = Array.from({ length: 12 }, (_, i) => i + 1);

/** Los tipos que se piden por cantidad y se pueden programar. */
const POR_CANTIDAD = ['hsdms', 'ambiente'] as const;

interface Alcance {
  /** Cuántos de MSC firmaron, sin pasar del total. */
  alcanzados: number;
  /** Los de otras empresas, que no suman. */
  otrasEmpresas: number;
}

/** Lo que se ve: el inicio de la tablet, un mes y la gestión completa. */
@Injectable()
export class CharlasVistasService {
  constructor(
    @InjectModel(Difusion.name) private readonly difusiones: Model<Difusion>,
    @InjectModel(Asistencia.name)
    private readonly asistencias: Model<Asistencia>,
    private readonly catalogo: CharlasCatalogoService,
    private readonly personas: CharlasPersonasService,
  ) {}

  /** Los 12 meses de un área. */
  async gestion(area: string, anio: number) {
    const hoy = mesDeDia(diaEnBolivia());
    const { meses } = await this.avances(area, anio, hoy);
    return { area, anio, hoy, meses, resumen: resumenHastaHoy(meses, hoy) };
  }

  /** Un mes: sus charlas del PGR con el alcance, y todas las demás listas. */
  async mes(area: string, { anio, mes }: Mes) {
    const hoy = mesDeDia(diaEnBolivia());
    const [meta, listas] = await Promise.all([
      this.catalogo.meta(area, anio, mes),
      this.difusiones
        .find({
          area: { $in: nombresGuardados(area) },
          anio,
          mes,
          estado: { $ne: 'anulada' },
        })
        .sort({ inicio: 1 })
        .lean<Difusion[]>()
        .exec(),
    ]);
    const cerradas = listas.filter((l) => l.estado === 'cerrada');
    const firmas = await this.firmasPorLista(cerradas);

    return {
      area,
      avance: avanceDelMes(
        { anio, mes },
        meta ? aMeta(meta) : null,
        cerradas.map(aLista),
        hoy,
      ),
      pgr: await this.charlasPgr(area, meta, cerradas),
      programadas: programadasDe(meta, cerradas),
      otras: cerradas
        .filter((l) => l.tipo !== 'pgr')
        .reverse()
        .map((l) => ({
          id: String(l._id),
          dia: l.dia,
          tipo: l.tipo,
          tema: l.tema,
          organizador: l.organizador,
          firmas: firmas.get(String(l._id)) ?? 0,
        })),
      abiertas: listas
        .filter((l) => l.estado === 'abierta')
        .map((l) => ({
          id: String(l._id),
          tipo: l.tipo,
          tema: l.tema,
          dia: l.dia,
          vez: l.vez,
        })),
    };
  }

  /** Inicio de la tablet: el mes en curso y lo que quedó de los anteriores. */
  async inicio(area: string) {
    const dia = diaEnBolivia();
    const hoy = mesDeDia(dia);
    const [actual, { meses, metas, cerradas }] = await Promise.all([
      this.mes(area, hoy),
      this.avances(area, hoy.anio, hoy),
    ]);
    const deAntes = meses.filter((m) => m.mes < hoy.mes && m.faltan > 0);

    return {
      dia,
      ...actual,
      limite: sumarDias(ultimoDiaDelMes(hoy), -DIAS_ENTRE_DIFUSIONES),
      pendientes: await this.pendientes(area, deAntes, metas, cerradas),
    };
  }

  // ── Interno ───────────────────────────────────────────────────────────────

  private async avances(area: string, anio: number, hoy: Mes) {
    const [metas, listas] = await Promise.all([
      this.catalogo.metasDelAnio(area, anio),
      this.difusiones
        .find({
          area: { $in: nombresGuardados(area) },
          anio,
          estado: 'cerrada',
        })
        .select('tipo charlaId tema anio mes dia')
        .lean<Difusion[]>()
        .exec(),
    ]);
    const cerradas = listas.map(aLista);
    const meses: AvanceMes[] = MESES.map((mes) => {
      const meta = metas.find((m) => m.mes === mes);
      return avanceDelMes(
        { anio, mes },
        meta ? aMeta(meta) : null,
        cerradas,
        hoy,
      );
    });
    return { meses, metas, cerradas: listas };
  }

  /** Lo que no se dio en meses que ya terminaron. */
  private async pendientes(
    area: string,
    meses: readonly AvanceMes[],
    metas: readonly MetaCharlas[],
    cerradas: readonly Difusion[],
  ) {
    const detalle = await Promise.all(
      meses.map(async (m) => {
        const vista = m.pgr.includes('falta')
          ? await this.pgrDelMes(area, m, metas)
          : [];
        const sinDar = programadasDe(
          metas.find((x) => x.mes === m.mes) ?? null,
          cerradas.filter((l) => l.mes === m.mes),
        ).filter((p) => p.dias.length === 0);
        /** Las que eran a elección: lo que falta sin contar las programadas. */
        const aEleccion = (tipo: (typeof POR_CANTIDAD)[number]) =>
          m[tipo].filter((e) => e === 'falta').length -
          sinDar.filter((p) => p.tipo === tipo).length;
        return [
          ...vista
            .filter((c) => c.difusiones.length < DIFUSIONES_POR_CHARLA)
            .map((c) => ({
              anio: m.anio,
              mes: m.mes,
              tipo: 'pgr' as const,
              charlaId: c.charlaId,
              tema: c.titulo,
              cantidad: DIFUSIONES_POR_CHARLA - c.difusiones.length,
            })),
          ...sinDar.map(({ tipo, charlaId, tema }) => ({
            anio: m.anio,
            mes: m.mes,
            tipo,
            charlaId,
            tema,
            cantidad: 1,
          })),
          ...POR_CANTIDAD.filter((tipo) => aEleccion(tipo) > 0).map((tipo) => ({
            anio: m.anio,
            mes: m.mes,
            tipo,
            charlaId: undefined,
            tema: undefined,
            cantidad: aEleccion(tipo),
          })),
        ];
      }),
    );
    return detalle.flat();
  }

  private async pgrDelMes(
    area: string,
    { anio, mes }: Mes,
    metas: readonly MetaCharlas[],
  ) {
    const cerradas = await this.difusiones
      .find({
        area: { $in: nombresGuardados(area) },
        anio,
        mes,
        tipo: 'pgr',
        estado: 'cerrada',
      })
      .sort({ inicio: 1 })
      .lean<Difusion[]>()
      .exec();
    return this.charlasPgr(
      area,
      metas.find((m) => m.mes === mes) ?? null,
      cerradas,
    );
  }

  private async charlasPgr(
    area: string,
    meta: MetaCharlas | null,
    cerradas: readonly Difusion[],
  ) {
    if (!meta?.pgr.length) return [];
    const catalogo = new Map(
      (await this.catalogo.listar('pgr')).map((c) => [String(c._id), c]),
    );
    return Promise.all(
      meta.pgr.map(async ({ charlaId, grupoId }) => {
        const suyas = cerradas.filter(
          (l) => l.tipo === 'pgr' && l.charlaId === charlaId,
        );
        const ultima = suyas.at(-1);
        // Con una lista cerrada manda el grupo de ese día; sin ninguna, el de hoy.
        const grupo = ultima
          ? { nombre: ultima.grupoNombre, total: ultima.grupo.length }
          : await this.personas
              .grupo(area, grupoId)
              .then((g) => ({ nombre: g.nombre, total: g.miembros.length }))
              .catch(() => ({ nombre: 'Grupo no disponible', total: 0 }));
        return {
          charlaId,
          titulo: catalogo.get(charlaId)?.titulo ?? ultima?.tema ?? 'Charla',
          grupo: grupo.nombre,
          total: grupo.total,
          ...(await this.alcance(suyas, grupo.total)),
          difusiones: suyas.map((l) => ({ id: String(l._id), dia: l.dia })),
          segundaDesde:
            suyas.length === 1
              ? sumarDias(suyas[0].dia, DIAS_ENTRE_DIFUSIONES)
              : null,
        };
      }),
    );
  }

  /** Personas distintas: quien firmó las dos difusiones cuenta una vez. */
  private async alcance(
    listas: readonly Difusion[],
    total: number,
  ): Promise<Alcance> {
    if (listas.length === 0) return { alcanzados: 0, otrasEmpresas: 0 };
    const grupos = await this.asistencias.aggregate<{
      _id: boolean;
      personas: string[];
    }>([
      {
        $match: {
          difusionId: { $in: listas.map((l) => l._id as Types.ObjectId) },
          vigente: true,
        },
      },
      {
        $group: {
          // Por la empresa y no solo por `cuenta`: las firmas de antes de esta
          // regla la tienen en falso aunque sean de MSC.
          _id: { $or: ['$cuenta', { $eq: ['$empresa', EMPRESA_TITULAR] }] },
          personas: { $addToSet: '$persona' },
        },
      },
    ]);
    const cuantas = (suma: boolean) =>
      grupos.find((g) => g._id === suma)?.personas.length ?? 0;
    return {
      alcanzados: Math.min(cuantas(true), total),
      otrasEmpresas: cuantas(false),
    };
  }

  private async firmasPorLista(listas: readonly Difusion[]) {
    const filas = await this.asistencias.aggregate<{
      _id: Types.ObjectId;
      n: number;
    }>([
      {
        $match: {
          difusionId: { $in: listas.map((l) => l._id as Types.ObjectId) },
          vigente: true,
        },
      },
      { $group: { _id: '$difusionId', n: { $sum: 1 } } },
    ]);
    return new Map(filas.map((f) => [String(f._id), f.n]));
  }
}

const aMeta = (m: MetaCharlas): MetaDelMes => ({
  anio: m.anio,
  mes: m.mes,
  pgr: m.pgr.map((c) => c.charlaId),
  hsdms: m.hsdms,
  ambiente: m.ambiente,
  programadas: {
    hsdms: (m.hsdmsProgramadas ?? []).map(claveDeCharla),
    ambiente: (m.ambienteProgramadas ?? []).map(claveDeCharla),
  },
});

/** Las HSDMS y los temas programados en un mes, con los días en que se dieron. */
function programadasDe(meta: MetaCharlas | null, listas: readonly Difusion[]) {
  const fijadas = {
    hsdms: meta?.hsdmsProgramadas ?? [],
    ambiente: meta?.ambienteProgramadas ?? [],
  };
  return POR_CANTIDAD.flatMap((tipo) =>
    fijadas[tipo].map((p) => ({
      tipo,
      charlaId: p.charlaId,
      tema: p.tema,
      dias: listas
        .filter((l) => l.tipo === tipo && claveDeCharla(l) === claveDeCharla(p))
        .map((l) => l.dia)
        .sort(),
    })),
  );
}

const aLista = (d: Difusion): ListaCerrada => ({
  anio: d.anio,
  mes: d.mes,
  tipo: d.tipo,
  charlaId: d.charlaId,
  tema: d.tema,
  dia: d.dia,
});
