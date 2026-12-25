import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  ControlInteligente,
  InspectionHerraEquipos,
  InspectionHerraEquiposDocument,
} from './schemas/inspection-herra-equipos.schema';
import { Equipo } from '../equipos/schemas/equipo.schema';
import { normalizarArea } from './domain/area-de-verificacion';

const DIAS_DE_AVISO = 7;
const MAXIMO = 20;

export interface AvisoDeEquipo {
  inspeccionId: string;
  fecha: Date;
  plantilla: string;
  templateCode: string;
  area: string;
  inspector: string;
  /** Los que quedaron inoperativos, de `revisados`. */
  equipos: { id: string; codigo: string; descripcion?: string }[];
  /** El formato concluyó «Mantenimiento», no «Rechazado». */
  enMantenimiento: boolean;
  revisados: number;
  fallas: { numero: number; pregunta: string; observacion: string }[];
}

/**
 * Los equipos que el control inteligente dejó inoperativos en los últimos días,
 * para la campana de quien supervisa el área.
 *
 * El área es la de la herramienta en el inventario. La de la inspección no
 * sirve: en varias plantillas sale de la ubicación física escrita a mano, y el
 * aviso no le llegaría a su supervisor.
 */
@Injectable()
export class AvisosEquiposService {
  constructor(
    @InjectModel(InspectionHerraEquipos.name)
    private readonly inspecciones: Model<InspectionHerraEquiposDocument>,
    @InjectModel(Equipo.name)
    private readonly equipos: Model<Equipo>,
  ) {}

  /** `areas` vacío es «todas»; quién puede pedirlo lo decide el controlador. */
  async listar(areas: string[]): Promise<AvisoDeEquipo[]> {
    const desde = new Date(Date.now() - DIAS_DE_AVISO * 86_400_000);
    const docs = await this.inspecciones
      .find({
        'controlInteligente.equipos.resultado': {
          $in: ['inoperativo', 'mantenimiento'],
        },
        'controlInteligente.evaluadoEn': { $gte: desde },
      })
      .select(
        'templateCode templateName area submittedBy inspectorSignature.inspectorName controlInteligente',
      )
      .sort({ 'controlInteligente.evaluadoEn': -1 })
      .lean<
        {
          _id: Types.ObjectId;
          templateCode: string;
          templateName?: string;
          area?: string;
          submittedBy?: string;
          inspectorSignature?: { inspectorName?: string };
          controlInteligente: ControlInteligente;
        }[]
      >()
      .exec();
    const areaDe = await this.areasDelInventario(docs);
    const pedidas = new Set(areas.map(normalizarArea));
    const avisos = docs.map((d) => ({
      inspeccionId: String(d._id),
      fecha: d.controlInteligente.evaluadoEn,
      plantilla: d.templateName ?? d.templateCode,
      templateCode: d.templateCode,
      areas: this.areasDelAviso(d, areaDe),
      inspector:
        d.inspectorSignature?.inspectorName?.trim() || d.submittedBy || '',
      equipos: d.controlInteligente.equipos
        .filter((e) => e.resultado !== 'cumple')
        .map((e) => ({
          id: String(e.equipo_id),
          codigo: e.codigo,
          descripcion: e.descripcion,
        })),
      enMantenimiento: d.controlInteligente.equipos.some(
        (e) => e.resultado === 'mantenimiento',
      ),
      revisados: d.controlInteligente.equipos.length,
      fallas: d.controlInteligente.fallas.map((f) => ({
        numero: f.numero,
        pregunta: f.pregunta,
        observacion: f.observacion,
      })),
    }));
    return avisos
      .filter(
        (a) =>
          pedidas.size === 0 ||
          a.areas.some((area) => pedidas.has(normalizarArea(area))),
      )
      .slice(0, MAXIMO)
      .map(({ areas: suyas, ...aviso }) => ({
        ...aviso,
        area: suyas.join(', '),
      }));
  }

  /** Nombre del área de cada herramienta que quedó inoperativa. */
  private async areasDelInventario(
    docs: { controlInteligente: ControlInteligente }[],
  ): Promise<Map<string, string>> {
    const ids = docs.flatMap((d) =>
      d.controlInteligente.equipos
        .filter((e) => e.resultado !== 'cumple')
        .map((e) => e.equipo_id),
    );
    const equipos = await this.equipos
      .find({ _id: { $in: ids } })
      .select('area_id')
      .populate({ path: 'area_id', select: 'nombre' })
      .lean<{ _id: Types.ObjectId; area_id?: { nombre?: string } | null }[]>()
      .exec();
    return new Map(
      equipos.map((e) => [String(e._id), e.area_id?.nombre?.trim() ?? '']),
    );
  }

  /** Las de sus herramientas; si ninguna tiene, la escrita en la inspección. */
  private areasDelAviso(
    d: { area?: string; controlInteligente: ControlInteligente },
    areaDe: Map<string, string>,
  ): string[] {
    const suyas = d.controlInteligente.equipos
      .filter((e) => e.resultado !== 'cumple')
      .map((e) => areaDe.get(String(e.equipo_id)) ?? '')
      .filter(Boolean);
    return [...new Set(suyas.length > 0 ? suyas : d.area ? [d.area] : [])];
  }
}
