import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class CambioDeTextoDto {
  @IsString()
  @MaxLength(80)
  clave: string;

  /** Vacío: vuelve al original. El largo de cada uno lo revisa el dominio. */
  @IsString()
  @MaxLength(300)
  texto: string;
}

export class GuardarTextosDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ArrayUnique((c: CambioDeTextoDto) => c.clave)
  @ValidateNested({ each: true })
  @Type(() => CambioDeTextoDto)
  cambios: CambioDeTextoDto[];
}
