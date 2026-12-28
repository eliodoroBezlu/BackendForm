import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  TIPOS_CHARLA,
  TIPOS_CON_CATALOGO,
  TIPOS_REUNION,
  type TipoCharla,
  type TipoConCatalogo,
  type TipoReunion,
} from '../domain/tipos';

export class MaterialDto {
  @IsIn(['archivo', 'enlace'])
  modo: 'archivo' | 'enlace';

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  url: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  nombre?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  peso?: number;
}

export class CrearCharlaDto {
  @IsIn(TIPOS_CON_CATALOGO)
  tipo: TipoConCatalogo;

  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  titulo: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  detalle?: string;

  @IsOptional()
  @IsMongoId()
  pgrId?: string;

  @IsOptional()
  @IsMongoId()
  actividadId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => MaterialDto)
  material?: MaterialDto;
}

export class ActualizarCharlaDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  titulo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  detalle?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => MaterialDto)
  material?: MaterialDto;
}

export class CharlaElegidaDto {
  @IsMongoId()
  charlaId: string;

  @IsOptional()
  @IsMongoId()
  grupoId?: string;
}

export class AreaYMesDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  area: string;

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
}

export class AreaYAnioDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  area: string;

  @Type(() => Number)
  @IsInt()
  @Min(2020)
  @Max(2100)
  anio: number;
}

export class GuardarMetaDto extends AreaYMesDto {
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => CharlaElegidaDto)
  pgr: CharlaElegidaDto[];

  @IsInt()
  @Min(0)
  @Max(31)
  hsdms: number;

  @IsInt()
  @Min(0)
  @Max(31)
  ambiente: number;

  /** Hojas fijadas para el mes. Sin el dato, no cambian. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(31)
  @ArrayUnique({ message: 'Hay una hoja repetida.' })
  @IsMongoId({ each: true })
  hsdmsProgramadas?: string[];

  /** Temas ambientales fijados para el mes. Sin el dato, no cambian. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(31)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(300, { each: true })
  ambienteProgramadas?: string[];

  /** Repite la meta en los meses que quedan del año, desde este. */
  @IsOptional()
  @IsBoolean()
  restoDelAnio?: boolean;
}

/** `t:<id>` del padrón o `c:<id>` de contratistas. */
const PERSONA = /^[tc]:[a-f0-9]{24}$/;

export class EmpezarDifusionDto extends AreaYMesDto {
  @IsIn(TIPOS_CHARLA)
  tipo: TipoCharla;

  @IsOptional()
  @IsMongoId()
  charlaId?: string;

  /** Obligatorio en medio ambiente y libre. */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  tema?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notas?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  lugar: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  organizador: string;

  /** El organizador, si se lo eligió del padrón. */
  @IsOptional()
  @Matches(PERSONA)
  organizadorPersona?: string;
}

const IMAGEN_FIRMA = /^data:image\/(png|jpe?g);base64,[A-Za-z0-9+/=]+$/;

export class DatosContratistaDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  ci: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  nombre: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  empresa: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  gerencia?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  cargo: string;
}

export class FirmarDto {
  /** Alguien que ya está registrado: `t:<id>` o `c:<id>`. */
  @IsOptional()
  @Matches(PERSONA)
  persona?: string;

  /** Contratista nuevo, o los datos corregidos de uno que ya estaba. */
  @IsOptional()
  @ValidateNested()
  @Type(() => DatosContratistaDto)
  contratista?: DatosContratistaDto;

  @IsString()
  @Matches(IMAGEN_FIRMA, { message: 'Falta la firma.' })
  @MaxLength(1_500_000)
  firma: string;
}

export class MotivoDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  motivo: string;
}

export class CerrarDifusionDto {
  @IsIn(TIPOS_REUNION)
  tipoReunion: TipoReunion;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observaciones?: string;

  /** No hace falta si el organizador ya firmó en la lista. */
  @IsOptional()
  @IsString()
  @Matches(IMAGEN_FIRMA, { message: 'Falta la firma del organizador.' })
  @MaxLength(1_500_000)
  firma?: string;
}
