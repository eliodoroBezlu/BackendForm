import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsMongoId,
  ValidateNested,
} from 'class-validator';
import {
  FRECUENCIAS_DE_INSPECCION,
  type FrecuenciaDeEquipo,
} from '../../equipos/domain/estado-equipo';

export class CambiarAjusteFrecuenciaDto {
  @IsBoolean()
  preguntarFrecuencia: boolean;
}

export class RespuestaFrecuenciaDto {
  @IsMongoId()
  equipoId: string;

  @IsIn(FRECUENCIAS_DE_INSPECCION)
  frecuencia: FrecuenciaDeEquipo;
}

export class DefinirFrecuenciaDto {
  /** Uno por equipo; el SPCC revisa hasta cuatro a la vez. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => RespuestaFrecuenciaDto)
  respuestas: RespuestaFrecuenciaDto[];
}
