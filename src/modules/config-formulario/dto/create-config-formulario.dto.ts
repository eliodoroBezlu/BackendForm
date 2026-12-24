import {
  IsString,
  IsNotEmpty,
  IsArray,
  ValidateNested,
  IsBoolean,
  IsOptional,
  IsIn,
  IsNumber,
  MaxLength,
  ArrayMaxSize,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TIPOS_CARACTERISTICA } from '../domain/caracteristicas';

export class CampoFormularioDto {
  /** Clave fija. Vacía en una característica nueva: sale de la etiqueta. */
  @IsString()
  @IsOptional()
  @MaxLength(60)
  name?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  label: string;

  @IsIn(TIPOS_CARACTERISTICA)
  type: string;

  @IsBoolean()
  @IsOptional()
  required?: boolean;

  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  @IsOptional()
  options?: string[];

  @IsBoolean()
  @IsOptional()
  obsoleto?: boolean;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  ayuda?: string;

  @IsString()
  @IsOptional()
  @MaxLength(20)
  unidad?: string;

  @IsNumber()
  @IsOptional()
  min?: number;

  @IsNumber()
  @IsOptional()
  max?: number;
}

export class CreateConfigFormularioDto {
  /** Clave del tipo. Se fija al crearlo; en una edición se ignora. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  tipo_equipo: string;

  @IsString()
  @IsOptional()
  @MaxLength(80)
  nombre?: string;

  @IsString()
  @IsOptional()
  @MaxLength(300)
  descripcion?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @ArrayMaxSize(80)
  @Type(() => CampoFormularioDto)
  campos: CampoFormularioDto[];
}
