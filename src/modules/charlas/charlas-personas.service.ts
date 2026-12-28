import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Trabajador } from '../trabajadores/schemas/trabajador.schema';
import { Area } from '../area/schemas/area.schema';
import { PgrCatalogoService } from '../pgr/pgr-catalogo.service';
import { Contratista } from './schemas/contratista.schema';
import { Asistencia } from './schemas/asistencia.schema';
import type { DatosContratistaDto } from './dto/charlas.dto';
import {
  empresaDelPadron,
  normalizarCi,
  patronDeCi,
  patronSinTildes,
} from './domain/personas';
import { sinTildes } from '../../common/utils/sin-tildes.util';
import {
  areasQueReune,
  paraElegir,
  type AreaJunta,
} from '../area/domain/areas-juntas';
import type { MiembroDelGrupo } from './schemas/difusion.schema';

export interface PersonaDeLaLista {
  /** `t:<id>` del padrón o `c:<id>` de contratistas. */
  persona: string;
  nombre: string;
  ci: string;
  empresa: string;
  gerencia: string;
  cargo: string;
}

interface FichaPadron {
  _id: unknown;
  ci?: string;
  nomina: string;
  puesto: string;
  area: string;
  superintendencia: string;
}

const MAXIMO_RESULTADOS = 8;
const CAMPOS_PADRON = 'ci nomina puesto area superintendencia';

/** Personas que pueden firmar: el padrón y los contratistas ya registrados. */
@Injectable()
export class CharlasPersonasService {
  constructor(
    @InjectModel(Trabajador.name)
    private readonly trabajadores: Model<Trabajador>,
    @InjectModel(Contratista.name)
    private readonly contratistas: Model<Contratista>,
    @InjectModel(Asistencia.name)
    private readonly asistencias: Model<Asistencia>,
    @InjectModel(Area.name) private readonly areas: Model<Area>,
    private readonly catalogoPgr: PgrCatalogoService,
  ) {}

  /** Busca por el principio del carnet o por cualquier parte del nombre. */
  async buscar(texto: string): Promise<PersonaDeLaLista[]> {
    const q = texto.trim();
    if (q.length < 3) return [];
    const ci = normalizarCi(q);
    const nombre = { $regex: patronSinTildes(q), $options: 'i' };
    const porCi =
      ci.length >= 3
        ? [{ ci: { $regex: `^${patronDeCi(ci)}`, $options: 'i' } }]
        : [];

    const [padron, contratistas] = await Promise.all([
      this.trabajadores
        .find({ $or: [...porCi, { nomina: nombre }] })
        .select(CAMPOS_PADRON)
        .sort({ nomina: 1 })
        .limit(MAXIMO_RESULTADOS)
        .lean<FichaPadron[]>()
        .exec(),
      this.contratistas
        .find({ $or: [...porCi, { nombre }] })
        .sort({ nombre: 1 })
        .limit(MAXIMO_RESULTADOS)
        .lean<Contratista[]>()
        .exec(),
    ]);
    return [
      ...padron.map((t) => this.delPadron(t)),
      ...contratistas.map((c) => this.contratista(c)),
    ].slice(0, MAXIMO_RESULTADOS);
  }

  /** Las áreas para elegir. Las que dan sus charlas juntas salen como una. */
  async areasDeCharlas(): Promise<AreaJunta[]> {
    const areas = await this.areas
      .find({})
      .select('nombre')
      .lean<Pick<Area, 'nombre'>[]>()
      .exec();
    return paraElegir(areas.map((a) => a.nombre));
  }

  /** El personal de un área, por orden alfabético. */
  async personal(area: string): Promise<PersonaDeLaLista[]> {
    return (await this.fichasDelArea(area)).map((t) => this.delPadron(t));
  }

  /** Las fichas de estas personas del padrón, por orden alfabético. */
  async delPadronPorId(ids: readonly string[]): Promise<PersonaDeLaLista[]> {
    const fichas = await this.trabajadores
      .find({ _id: { $in: ids } })
      .select(CAMPOS_PADRON)
      .sort({ nomina: 1 })
      .lean<FichaPadron[]>()
      .exec();
    return fichas.map((t) => this.delPadron(t));
  }

  async porClave(persona: string): Promise<PersonaDeLaLista> {
    const [origen, id] = persona.split(':');
    if (origen === 't') {
      const t = await this.trabajadores
        .findById(id)
        .select(CAMPOS_PADRON)
        .lean<FichaPadron>()
        .exec();
      if (t) return this.delPadron(t);
    } else {
      const c = await this.contratistas.findById(id).lean<Contratista>().exec();
      if (c) return this.contratista(c);
    }
    throw new NotFoundException('No se encontró a esa persona');
  }

  /**
   * Guarda a un contratista la primera vez, o actualiza sus datos si cambió de
   * empresa o de cargo. Las listas ya firmadas no cambian: guardan su copia.
   */
  async guardarContratista(
    datos: DatosContratistaDto,
    usuario: string,
  ): Promise<PersonaDeLaLista> {
    const ci = normalizarCi(datos.ci);
    const delPadron = await this.trabajadores
      .findOne({ ci: { $regex: `^${patronDeCi(ci)}$`, $options: 'i' } })
      .select(CAMPOS_PADRON)
      .lean<FichaPadron>()
      .exec();
    if (delPadron)
      throw new ConflictException(
        `Ese carnet es de ${delPadron.nomina}, que ya está en el padrón. Búsquelo por su carnet.`,
      );

    const guardado = await this.contratistas
      .findOneAndUpdate(
        { ci },
        {
          $set: {
            nombre: datos.nombre.trim(),
            empresa: datos.empresa.trim(),
            gerencia: datos.gerencia?.trim() ?? '',
            cargo: datos.cargo.trim(),
          },
          $setOnInsert: { creadoPor: usuario },
        },
        { new: true, upsert: true },
      )
      .lean<Contratista>()
      .exec();
    return this.contratista(guardado);
  }

  /** La última firma de alguien, para que el facilitador la compare. */
  async ultimaFirma(persona: string) {
    const ultima = await this.asistencias
      .findOne({ persona, vigente: true })
      .sort({ _id: -1 })
      .select('firma.imagen firma.firmadoEn')
      .lean<Asistencia>()
      .exec();
    return ultima
      ? { imagen: ultima.firma.imagen, fecha: ultima.firma.firmadoEn }
      : null;
  }

  /**
   * A quiénes debe llegar una charla: el grupo elegido o, si no hay, todo el
   * personal del área. Los contratistas del padrón no entran.
   */
  async grupo(
    area: string,
    grupoId?: string,
  ): Promise<{ nombre: string; miembros: MiembroDelGrupo[] }> {
    if (grupoId) {
      const [grupos, miembros] = await Promise.all([
        this.catalogoPgr.listarGrupos(),
        this.catalogoPgr.miembrosDelGrupo(grupoId),
      ]);
      return {
        nombre: grupos.find((g) => String(g._id) === grupoId)?.nombre ?? '',
        miembros: miembros
          .filter((m) => empresaDelPadron(m.area).esMinera)
          .map((m) => ({ trabajadorId: m.id, nombre: m.nombre })),
      };
    }
    return {
      nombre: 'Todo el personal',
      miembros: (await this.fichasDelArea(area))
        .filter((t) => empresaDelPadron(t.area).esMinera)
        .map((t) => ({ trabajadorId: String(t._id), nombre: t.nomina })),
    };
  }

  private async fichasDelArea(area: string): Promise<FichaPadron[]> {
    const [nombres, todos] = await Promise.all([
      this.nombresDelArea(area),
      this.trabajadores
        .find({})
        .select(CAMPOS_PADRON)
        .sort({ nomina: 1 })
        .lean<FichaPadron[]>()
        .exec(),
    ]);
    return todos.filter((t) => nombres.has(sinTildes(t.area ?? '')));
  }

  /**
   * El área puede llamarse distinto en el padrón del IAM («Taller General») y en
   * forms («Taller Soldadura»): valen los dos nombres. Y si da sus charlas
   * junto con otra, los de las dos.
   */
  private async nombresDelArea(area: string): Promise<Set<string>> {
    const buscadas = areasQueReune(area).map(sinTildes);
    const areas = await this.areas
      .find({})
      .select('nombre nombreIam')
      .lean<Pick<Area, 'nombre' | 'nombreIam'>[]>()
      .exec();
    const nombres = new Set(buscadas);
    for (const a of areas) {
      const suyos = [a.nombre, a.nombreIam ?? '']
        .filter(Boolean)
        .map(sinTildes);
      if (buscadas.some((b) => suyos.includes(b)))
        suyos.forEach((n) => nombres.add(n));
    }
    return nombres;
  }

  private delPadron(t: FichaPadron): PersonaDeLaLista {
    return {
      persona: `t:${String(t._id)}`,
      nombre: t.nomina,
      ci: t.ci ?? '',
      empresa: empresaDelPadron(t.area).empresa,
      gerencia: `Mantenimiento Planta / ${t.area}`,
      cargo: t.puesto,
    };
  }

  private contratista(c: Contratista): PersonaDeLaLista {
    return {
      persona: `c:${String(c._id)}`,
      nombre: c.nombre,
      ci: c.ci,
      empresa: c.empresa,
      gerencia: c.gerencia,
      cargo: c.cargo,
    };
  }
}
