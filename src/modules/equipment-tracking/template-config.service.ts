// src/equipment-tracking/template-config.service.ts
import { Injectable } from '@nestjs/common';
import { FrequencyConfig } from './types/inspection-frequency.type';

@Injectable()
export class TemplateConfigService {
  private readonly templateConfigs: Record<string, FrequencyConfig> = {
    // Los tecles (pre-uso F24 → frecuente F25) ya no van aquí: su regla es
    // el control de usos de la plantilla, que se configura en el constructor.

    // ========== EQUIPOS PERIÓDICOS ==========
    '1.02.P06.F39': {
      // Amoladora
      type: 'mensual',
      intervalDays: 30,
      equipmentFieldName: 'IDENTIFICACIÓN INTERNA DEL EQUIPO',
    },
    '1.02.P06.F40': {
      // Esmeril
      type: 'mensual',
      intervalDays: 30,
      equipmentFieldName: 'IDENTIFICACIÓN INTERNA DEL EQUIPO',
    },
    '1.02.P06.F37': {
      // Man Lift
      type: 'pre-uso',
      equipmentFieldName: 'PLACA/N° INTERNO',
    },
    '1.02.P06.F33': {
      // Escaleras
      type: 'mensual',
      intervalDays: 30,
      equipmentFieldName: 'CÓDIGO DE LA ESCALERA',
    },

    '1.02.P06.F30': {
      // Andamios
      type: 'pre-uso',
      equipmentFieldName: 'PROYECTO/Nº DE ORDEN DE TRABAJO',
    },
    // ========== PRE-USO SIMPLES ==========
    '3.04.P04.F23': {
      // Puente grua cabina
      type: 'pre-uso',
      equipmentFieldName: 'TAG del Puente Grúa',
    },
    '3.04.P04.F35': {
      // Puente grua control remoto
      type: 'pre-uso',
      equipmentFieldName: 'Tag del puente grúa',
    },

    '3.04.P37.F30': {
      // Puente grua control remoto
      type: 'pre-uso',
      equipmentFieldName: 'PLACA',
    },

    // ========== OTROS ==========
    '1.02.P06.F20': {
      // Cilindros gases
      type: 'mensual',
      intervalDays: 30,
      equipmentFieldName: 'OT N°',
    },

    '1.02.P06.F19': {
      // arnes y conectores
      type: 'mensual',
      intervalDays: 30,
      equipmentFieldName: 'COD. ARNÉS',
    },
    '1.02.P06.F42': {
      // Soldadura
      type: 'mensual',
      intervalDays: 30,
      equipmentFieldName: 'IDENTIFICACIÓN INTERNA DEL EQUIPO',
    },
    '2.03.P10.F05': {
      // Taladro
      type: 'mensual',
      intervalDays: 30,
      equipmentFieldName: 'CÓDIGO TALADRO',
    },

    '3.04.P48.F03': {
      // Vehiculos
      type: 'semanal',
      intervalDays: 7,
      equipmentFieldName: 'PLACA',
    },

    '3.04.P.37.F19': {
      // preuso de elmentos de accesorio de izaje
      type: 'pre-uso',
      equipmentFieldName: 'PLACA',
    },
  };

  getConfig(templateCode: string): FrequencyConfig {
    const config = this.templateConfigs[templateCode];

    if (!config) {
      // Configuración por defecto para templates no mapeados
      return {
        type: 'pre-uso',
        equipmentFieldName: 'TAG',
      };
    }

    return config;
  }

  getAllConfigs(): Record<string, FrequencyConfig> {
    return this.templateConfigs;
  }

  requiresTracking(templateCode: string): boolean {
    const config = this.getConfig(templateCode);
    return config.type !== 'pre-uso'; // Todos excepto pre-uso simple
  }

  getEquipmentFieldName(templateCode: string): string {
    return this.getConfig(templateCode).equipmentFieldName;
  }
}
