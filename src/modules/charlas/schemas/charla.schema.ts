import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import { bajaLogica } from '../../../common/baja-logica/baja-logica.plugin';
import { TIPOS_CON_CATALOGO, type TipoConCatalogo } from '../domain/tipos';

/** De dónde se abre la charla: un PDF subido o un enlace a donde ya está. */
@Schema({ _id: false })
export class MaterialCharla {
  @Prop({ required: true, type: String, enum: ['archivo', 'enlace'] })
  modo: 'archivo' | 'enlace';

  @Prop({ required: true })
  url: string;

  /** Nombre original del archivo, para mostrarlo. */
  @Prop()
  nombre?: string;

  /** En bytes. */
  @Prop()
  peso?: number;

  @Prop()
  actualizadoEn?: Date;
}

export const MaterialCharlaSchema =
  SchemaFactory.createForClass(MaterialCharla);

/** Una charla del PGR o una hoja de seguridad (HSDMS) que se puede dar. */
@Schema({ collection: 'charlas_catalogo', timestamps: true })
export class Charla extends Document {
  @Prop({ required: true, type: String, enum: TIPOS_CON_CATALOGO })
  tipo: TipoConCatalogo;

  @Prop({ required: true, trim: true })
  titulo: string;

  /** En las HSDMS, dónde se usa la sustancia. */
  @Prop({ trim: true })
  detalle?: string;

  /** Actividad del PGR de la que sale, si se trajo de ahí. */
  @Prop()
  pgrId?: string;

  @Prop()
  actividadId?: string;

  @Prop({ type: MaterialCharlaSchema })
  material?: MaterialCharla;

  /**
   * Identifica la charla en el QR. No cambia aunque cambie el material: por eso
   * no hace falta volver a imprimirlo.
   */
  @Prop({ required: true, unique: true })
  codigo: string;

  @Prop({ default: true })
  activo: boolean;

  @Prop()
  creadoPor?: string;
}

export const CharlaSchema = SchemaFactory.createForClass(Charla);
CharlaSchema.index({ tipo: 1, titulo: 1 });
CharlaSchema.plugin(bajaLogica);
