import { proximaInspeccion } from './frecuencia.util';
import type { FrecuenciaInspeccion } from '../schemas/template-herra-equipo.schema';

const f = (
  unidad: FrecuenciaInspeccion['unidad'],
  valorPersonalizado?: number,
): FrecuenciaInspeccion => ({ unidad, valorPersonalizado, activa: true });

describe('próxima inspección por frecuencia', () => {
  it('mensual: desde el 1 del mes siguiente en hora de Bolivia', () => {
    expect(
      proximaInspeccion(f('mensual'), new Date('2026-11-28T15:00:00Z')),
    ).toEqual(new Date('2026-12-01T04:00:00Z'));
    // 1 de diciembre 02:00 UTC todavía es 30 de noviembre en La Paz.
    expect(
      proximaInspeccion(f('mensual'), new Date('2026-12-01T02:00:00Z')),
    ).toEqual(new Date('2026-12-01T04:00:00Z'));
    expect(
      proximaInspeccion(f('mensual'), new Date('2026-12-15T15:00:00Z')),
    ).toEqual(new Date('2027-01-01T04:00:00Z'));
  });

  it('trimestral, semestral y anual: desde el inicio del periodo siguiente', () => {
    const desde = new Date('2026-08-10T15:00:00Z');
    expect(proximaInspeccion(f('trimestral'), desde)).toEqual(
      new Date('2026-10-01T04:00:00Z'),
    );
    expect(proximaInspeccion(f('semestral'), desde)).toEqual(
      new Date('2027-01-01T04:00:00Z'),
    );
    expect(proximaInspeccion(f('anual'), desde)).toEqual(
      new Date('2027-01-01T04:00:00Z'),
    );
  });

  it('por días: diaria, semanal y personalizada', () => {
    const desde = new Date('2026-08-10T15:00:00Z');
    expect(proximaInspeccion(f('semanal'), desde)).toEqual(
      new Date('2026-08-17T15:00:00Z'),
    );
    expect(proximaInspeccion(f('personalizada', 10), desde)).toEqual(
      new Date('2026-08-20T15:00:00Z'),
    );
    expect(proximaInspeccion(f('personalizada'), desde)).toBeNull();
  });
});
