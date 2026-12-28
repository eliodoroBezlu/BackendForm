import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import type { ColumnaDeMatriz, FilaGuardada } from '../domain/matriz';

@Schema({ _id: false })
class Columna implements ColumnaDeMatriz {
  @Prop({ required: true })
  clave: string;

  @Prop({ required: true, trim: true })
  nombre: string;

  @Prop({ type: [String], default: [] })
  formatos: string[];

  @Prop({ required: true, default: false })
  oculta: boolean;
}
const ColumnaSchema = SchemaFactory.createForClass(Columna);

@Schema({ _id: false })
class Fila implements FilaGuardada {
  @Prop({ type: [String], required: true })
  areas: string[];

  @Prop({ type: [String], default: [] })
  columnas: string[];
}
const FilaSchema = SchemaFactory.createForClass(Fila);

/** Qué inspecciona cada área. Hay un solo documento. Ver `domain/matriz.ts`. */
@Schema({ collection: 'matriz_inspecciones', timestamps: true })
export class MatrizInspecciones extends Document {
  @Prop({ required: true, unique: true, default: 'matriz' })
  clave: string;

  /** Sube con cada guardado: así dos personas a la vez no se pisan. */
  @Prop({ required: true, default: 1 })
  version: number;

  @Prop({ type: [ColumnaSchema], default: [] })
  columnas: Columna[];

  @Prop({ type: [FilaSchema], default: [] })
  filas: Fila[];

  /** Diferencias con el inventario que alguien revisó y dio por buenas. */
  @Prop({ type: [String], default: [] })
  confirmadas: string[];

  @Prop()
  actualizadoPor?: string;

  updatedAt?: Date;
}

export const MatrizInspeccionesSchema =
  SchemaFactory.createForClass(MatrizInspecciones);
