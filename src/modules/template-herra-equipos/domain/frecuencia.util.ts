import { FrecuenciaInspeccion } from '../schemas/template-herra-equipo.schema';
import { mesEnBolivia } from '../../paradas-planta/domain/mes-de-parada';

/**
 * Las frecuencias de calendario van por periodo, no por días corridos: una
 * amoladora inspeccionada el 28 de noviembre ya debe poder inspeccionarse el 1
 * de diciembre, porque diciembre es otro mes y la cobertura la espera.
 */
const MESES_POR_PERIODO: Record<string, number> = {
  mensual: 1,
  trimestral: 3,
  semestral: 6,
  anual: 12,
};

const DIAS_POR_UNIDAD: Record<string, number> = {
  diaria: 1,
  semanal: 7,
};

/** Bolivia es UTC−4 todo el año. */
const HORAS_BOLIVIA = 4;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

/**
 * Desde cuándo se puede volver a inspeccionar el equipo, inspeccionado en
 * `desde`. Con una frecuencia de calendario, el inicio del periodo siguiente
 * (en hora de Bolivia); con días, `desde` más esos días. `null` si la
 * frecuencia no dice nada.
 *
 * Único lugar donde vive este cálculo.
 */
export function proximaInspeccion(
  frecuencia: FrecuenciaInspeccion,
  desde: Date = new Date(),
): Date | null {
  const meses = MESES_POR_PERIODO[frecuencia.unidad];
  if (meses) {
    const { anio, mes } = mesEnBolivia(desde);
    const inicioDelPeriodo = Math.floor((mes - 1) / meses) * meses + 1;
    return new Date(
      Date.UTC(anio, inicioDelPeriodo - 1 + meses, 1, HORAS_BOLIVIA),
    );
  }
  const dias =
    frecuencia.unidad === 'personalizada'
      ? (frecuencia.valorPersonalizado ?? 0)
      : (DIAS_POR_UNIDAD[frecuencia.unidad] ?? 0);
  return dias > 0 ? new Date(desde.getTime() + dias * MS_POR_DIA) : null;
}
