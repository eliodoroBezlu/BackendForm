export type InspectionFrequencyType =
  | 'pre-uso' // Pre-uso simple (sin contador)
  | 'diaria'
  | 'semanal'
  | 'quincenal'
  | 'mensual'
  | 'anual'
  | 'periodica'; // Periódica genérica

export interface FrequencyConfig {
  type: InspectionFrequencyType;
  intervalDays?: number; // Para periódicos (ej: 30, 7, 365)
  equipmentFieldName: string; // Campo del TAG en el form (ej: "TAG", "PLACA")
}

export interface RegisterInspectionParams {
  inspectionId: string;
  templateCode: string;
  verificationData: Record<string, any>;
  inspectorName?: string;
  /**
   * La próxima fecha según la frecuencia de la plantilla. Si viene, manda
   * sobre los días fijos de `TemplateConfigService`.
   */
  proximaInspeccion?: Date | null;
}

export interface RegisterInspectionResult {
  success: boolean;
  tracking: any;
  isNewEquipment: boolean;
  needsFrecuenteInspection: boolean;
  message: string;
}
