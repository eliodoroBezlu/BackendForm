import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ESTADOS_ELEGIBLES, MOTIVOS_DE_CAMBIO } from '../domain/cambio-estado';

export class CambiarEstadoDto {
  @IsIn(ESTADOS_ELEGIBLES)
  estado: (typeof ESTADOS_ELEGIBLES)[number];

  @IsIn(MOTIVOS_DE_CAMBIO)
  motivo: (typeof MOTIVOS_DE_CAMBIO)[number];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  detalle?: string;
}
