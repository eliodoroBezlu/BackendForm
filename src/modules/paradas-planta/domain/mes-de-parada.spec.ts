import { esMesDeParada, mesEnBolivia } from './mes-de-parada';

describe('mes de parada de planta', () => {
  it('toma el mes en hora de Bolivia, no en UTC', () => {
    // 1 de abril 02:00 UTC = 31 de marzo 22:00 en La Paz.
    expect(mesEnBolivia(new Date('2027-04-01T02:00:00Z'))).toEqual({
      anio: 2027,
      mes: 3,
    });
  });

  it('reconoce un mes anotado como parada', () => {
    const paradas = [
      { anio: 2027, mes: 3 },
      { anio: 2027, mes: 9 },
    ];
    expect(esMesDeParada(paradas, { anio: 2027, mes: 3 })).toBe(true);
    expect(esMesDeParada(paradas, { anio: 2026, mes: 3 })).toBe(false);
    expect(esMesDeParada(paradas, { anio: 2027, mes: 4 })).toBe(false);
  });
});
