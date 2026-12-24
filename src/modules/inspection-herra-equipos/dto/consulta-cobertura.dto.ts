import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsString, Max, Min } from 'class-validator';

export class ConsultaCoberturaDto {
  @ApiProperty({ example: '1.02.P06.F39' })
  @IsString()
  @IsNotEmpty()
  templateCode: string;

  @ApiProperty({ example: 'Taller Soldadura' })
  @IsString()
  @IsNotEmpty()
  area: string;

  @ApiProperty({ example: 2026 })
  @Type(() => Number)
  @IsInt()
  @Min(2020)
  @Max(2100)
  anio: number;

  @ApiProperty({ example: 11, description: '1–12' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  mes: number;
}
