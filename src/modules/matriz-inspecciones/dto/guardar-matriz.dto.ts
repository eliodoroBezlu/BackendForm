import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const CLAVE = /^[a-z0-9-]{1,60}$/;

export class ColumnaDto {
  @Matches(CLAVE)
  clave: string;

  @IsString()
  @IsNotEmpty({ message: 'Una columna no tiene nombre.' })
  @MaxLength(60)
  nombre: string;

  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  formatos: string[];

  @IsBoolean()
  oculta: boolean;
}

export class FilaDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsMongoId({ each: true })
  areas: string[];

  @IsArray()
  @ArrayMaxSize(100)
  @Matches(CLAVE, { each: true })
  columnas: string[];
}

export class GuardarMatrizDto {
  /** La que se leyó; 0 si todavía no se había guardado nunca. */
  @IsInt()
  @Min(0)
  version: number;

  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ColumnaDto)
  columnas: ColumnaDto[];

  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => FilaDto)
  filas: FilaDto[];

  @IsArray()
  @ArrayMaxSize(2000)
  @IsString({ each: true })
  @MaxLength(140, { each: true })
  confirmadas: string[];
}
