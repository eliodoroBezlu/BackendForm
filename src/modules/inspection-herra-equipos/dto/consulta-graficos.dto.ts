import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class ConsultaGraficosDto {
  @Type(() => Number)
  @IsInt()
  @Min(2020)
  @Max(2100)
  anio: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  mes: number;

  @IsString()
  @MaxLength(120)
  @IsOptional()
  superintendencia?: string;

  @IsString()
  @MaxLength(120)
  @IsOptional()
  area?: string;

  @IsString()
  @MaxLength(60)
  @IsOptional()
  tipo?: string;

  @IsString()
  @MaxLength(60)
  @IsOptional()
  codigo?: string;
}

export class ConsultaDetalleDto extends ConsultaGraficosDto {
  /** El área del bloque 9, aparte del filtro. */
  @IsString()
  @MaxLength(120)
  areaDetalle: string;
}
