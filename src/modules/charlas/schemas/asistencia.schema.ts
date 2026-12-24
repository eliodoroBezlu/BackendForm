import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { Firma, FirmaSchema } from '../../../common/firma/firma.schema';

/**
 * Una firma en una lista de asistencia, con los datos de la persona tal como
 * estaban ese día.
 */
@Schema({ collection: 'charlas_asistencias', timestamps: true })
export class Asistencia extends Document {
  @Prop({ required: true, type: Types.ObjectId })
  difusionId: Types.ObjectId;

  /** `t:<id del trabajador>` o `c:<id del contratista>`. */
  @Prop({ required: true, index: true })
  persona: string;

  @Prop({ required: true })
  nombre: string;

  @Prop({ default: '' })
  ci: string;

  @Prop({ default: '' })
  empresa: string;

  @Prop({ default: '' })
  gerencia: string;

  @Prop({ default: '' })
  cargo: string;

  /** Si suma al alcance: personal de la minera del grupo de la charla. */
  @Prop({ required: true, default: false })
  cuenta: boolean;

  @Prop({ required: true, type: FirmaSchema })
  firma: Firma;

  /** `false` cuando el facilitador la quitó: no se borra, queda con su motivo. */
  @Prop({ required: true, default: true })
  vigente: boolean;

  @Prop()
  motivoQuitada?: string;

  @Prop()
  quitadaPor?: string;

  @Prop()
  quitadaEn?: Date;
}

export const AsistenciaSchema = SchemaFactory.createForClass(Asistencia);
/** Nadie firma dos veces la misma lista, ni con dos tablets a la vez. */
AsistenciaSchema.index(
  { difusionId: 1, persona: 1 },
  { unique: true, partialFilterExpression: { vigente: true } },
);
