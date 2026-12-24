import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

/**
 * Un mes con parada de planta. Ver `domain/mes-de-parada.ts`.
 *
 * Es de toda la planta: en ese mes se inspeccionan, sin excepción, los equipos
 * en estado «Parada de planta».
 */
@Schema({ collection: 'paradas_planta', timestamps: true })
export class ParadaPlanta extends Document {
  @Prop({ required: true })
  anio: number;

  /** 1–12 */
  @Prop({ required: true, min: 1, max: 12 })
  mes: number;

  /** Para qué es la parada («Parada general de molienda»…). */
  @Prop()
  nota?: string;

  @Prop()
  creadoPor?: string;
}

export const ParadaPlantaSchema = SchemaFactory.createForClass(ParadaPlanta);
ParadaPlantaSchema.index({ anio: 1, mes: 1 }, { unique: true });
