import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import { bajaLogica } from '../../../common/baja-logica/baja-logica.plugin';
import { TIPOS_CARACTERISTICA } from '../domain/caracteristicas';

/**
 * Una característica del tipo de equipo. Ver `domain/caracteristicas.ts`:
 * `name` es la clave fija con la que se guarda el valor; `label` se corrige
 * sin tocar datos.
 */
@Schema({ _id: false })
export class CampoFormulario {
  /** Clave fija (p. ej. `voltaje`). No cambia después de crearla. */
  @Prop({ required: true })
  name: string;

  /** Lo que se ve (p. ej. «Voltaje»). Se puede corregir. */
  @Prop({ required: true })
  label: string;

  @Prop({ required: true, enum: TIPOS_CARACTERISTICA, default: 'text' })
  type: string;

  @Prop({ default: false })
  required: boolean;

  /** Para `select`. */
  @Prop({ type: [String], default: undefined })
  options?: string[];

  /**
   * Ya no se pide. Los valores cargados se conservan y se siguen viendo en
   * los datos técnicos del equipo; se puede volver a activar.
   */
  @Prop({ default: false })
  obsoleto: boolean;

  @Prop({ default: 0 })
  orden: number;

  @Prop()
  ayuda?: string;

  /** «V», «A», «pulg»… Se muestra junto al valor. */
  @Prop()
  unidad?: string;

  /** Para `number`. */
  @Prop()
  min?: number;

  @Prop()
  max?: number;
}

/**
 * Un **tipo de equipo** del catálogo y las características que pide.
 *
 * La colección conserva su nombre histórico (`config_formularios`) para no
 * mover datos; en pantalla es «Tipos de equipo».
 */
@Schema({ timestamps: true, collection: 'config_formularios' })
export class ConfigFormulario extends Document {
  /**
   * Clave del tipo: la que guardan los equipos (`equipo.tipo_equipo`) y usan
   * monitoreo (`Bomba`), préstamos SPCC y las plantillas. No se edita desde
   * la pantalla; corregirla es una migración (`scripts/renombrar-tipo-equipo.cjs`).
   */
  @Prop({
    type: String,
    required: true,
    unique: true,
    index: true,
  })
  tipo_equipo: string;

  /** Nombre visible («Equipos de soldar»). Sin nombre se muestra la clave. */
  @Prop()
  nombre?: string;

  @Prop()
  descripcion?: string;

  /**
   * Nombres anteriores del tipo. El importador los reconoce, así un Excel
   * viejo no vuelve a crear un tipo que ya se corrigió.
   */
  @Prop({ type: [String], default: [] })
  alias: string[];

  /** Sube con cada cambio de características. */
  @Prop({ default: 1 })
  version: number;

  @Prop({ type: [CampoFormulario], required: true })
  campos: CampoFormulario[];
}

export type ConfigFormularioDocument = ConfigFormulario & Document;
export const ConfigFormularioSchema =
  SchemaFactory.createForClass(ConfigFormulario);

/**
 * No se borra: pasa a inactivo y deja de aparecer en las consultas.
 *
 * La configuracion explica como se lleno un formulario: quitarla impide
 * entender los que ya se llenaron con ella.
 */
ConfigFormularioSchema.plugin(bajaLogica);
