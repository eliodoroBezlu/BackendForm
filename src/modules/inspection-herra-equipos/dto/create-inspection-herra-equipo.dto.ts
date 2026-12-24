// dto/create-inspection-herra-equipo.dto.ts
import {
  IsString,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsEnum,
  IsDateString,
  IsArray,
  IsBoolean,
  IsMongoId,
} from 'class-validator';
import { InspectionStatus } from '../types/IProps';

// ✅ NUEVO: DTO para datos de aprobación
export class ApprovalDataDto {
  @IsEnum(['pending', 'approved', 'rejected'])
  @IsNotEmpty()
  status: 'pending' | 'approved' | 'rejected';

  @IsString()
  @IsOptional()
  approvedBy?: string;

  @IsDateString()
  @IsOptional()
  approvedAt?: string;

  @IsString()
  @IsOptional()
  rejectionReason?: string;

  @IsString()
  @IsOptional()
  supervisorComments?: string;
}

export class CreateInspectionHerraEquipoDto {
  @IsString()
  @IsNotEmpty()
  templateId: string;

  @IsString()
  @IsNotEmpty()
  templateCode: string;

  @IsString()
  @IsOptional()
  templateName?: string;

  @IsObject()
  @IsNotEmpty()
  verification: Record<string, string | number>;

  /**
   * RFID del equipo inspeccionado, cuando lo tiene.
   *
   * Lo manda el frontend porque **no se puede deducir**: no viaja en
   * `verification` y buscar el equipo por su código sería ambiguo justamente
   * en el caso que este campo viene a resolver — hay SPCC distintos con el
   * mismo ID interno. El selector sabe cuál se eligió; el servidor no.
   */
  @IsString()
  @IsOptional()
  rfidEquipo?: string;

  /** El equipo del inventario elegido en la cabecera. */
  @IsMongoId()
  @IsOptional()
  equipo_id?: string;

  /** SPCC: los equipos elegidos en cada sección. */
  @IsArray()
  @IsMongoId({ each: true })
  @IsOptional()
  equipos_ids?: string[];

  @IsObject()
  @IsNotEmpty()
  responses: Record<string, Record<string, any>>;

  @IsString()
  @IsOptional()
  generalObservations?: string;

  @IsObject()
  @IsOptional()
  inspectorSignature?: Record<string, string | number>;

  @IsObject()
  @IsOptional()
  supervisorSignature?: Record<string, string | number>;

  @IsObject()
  @IsOptional()
  outOfService?: any;

  @IsObject()
  @IsOptional()
  accesoriosConfig?: Record<string, any>;

  @IsObject()
  @IsOptional()
  vehicle?: any;

  @IsObject()
  @IsOptional()
  scaffold?: any;

  @IsArray()
  @IsOptional()
  selectedSubsections?: string[];

  @IsObject()
  @IsOptional()
  selectedItems?: Record<string, string[]>;

  @IsEnum(InspectionStatus)
  @IsNotEmpty()
  status: InspectionStatus;

  @IsDateString()
  @IsNotEmpty()
  submittedAt: string;

  @IsString()
  @IsOptional()
  submittedBy?: string;

  @IsString()
  @IsOptional()
  location?: string;

  @IsString()
  @IsOptional()
  project?: string;

  // ✅ NUEVOS CAMPOS
  @IsBoolean()
  @IsOptional()
  requiresApproval?: boolean;

  @IsObject()
  @IsOptional()
  approval?: ApprovalDataDto;
}
