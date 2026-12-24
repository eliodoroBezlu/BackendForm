import {
  claseDeEstado,
  seInspecciona,
  tieneFrecuenciaDefinida,
} from './estado-equipo';

describe('estado del equipo', () => {
  it.each([
    [undefined, 'operativo'],
    ['', 'operativo'],
    [' Operativo ', 'operativo'],
    ['Inoperativo', 'inoperativo'],
    ['Mantenimiento', 'mantenimiento'],
    ['De Baja', 'de-baja'],
    ['dado de baja', 'de-baja'],
    ['Parada de planta', 'parada-de-planta'],
    ['Rarísimo', 'inoperativo'],
  ])('«%s» es %s', (estado, clase) => {
    expect(claseDeEstado(estado)).toBe(clase);
  });

  it('una operativa que se usa solo en paradas se inspecciona en mes de parada', () => {
    expect(seInspecciona('Operativo', false, 'parada-de-planta')).toBe(false);
    expect(seInspecciona('Operativo', true, 'parada-de-planta')).toBe(true);
    expect(seInspecciona('Operativo', false, 'cotidiano')).toBe(true);
    expect(seInspecciona('Inoperativo', true, 'parada-de-planta')).toBe(false);
  });

  it('la frecuencia ya está definida si se respondió o si el estado la dice', () => {
    expect(tieneFrecuenciaDefinida('Operativo', undefined)).toBe(false);
    expect(tieneFrecuenciaDefinida('Operativo', 'cualquiera')).toBe(false);
    expect(tieneFrecuenciaDefinida('Operativo', 'cotidiano')).toBe(true);
    expect(tieneFrecuenciaDefinida('Parada de planta', undefined)).toBe(true);
  });

  it('solo se inspecciona el operativo, y el de parada en un mes de parada', () => {
    expect(seInspecciona('Operativo', false)).toBe(true);
    expect(seInspecciona(undefined, false)).toBe(true);
    for (const estado of ['Inoperativo', 'Mantenimiento', 'De Baja']) {
      expect(seInspecciona(estado, false)).toBe(false);
      expect(seInspecciona(estado, true)).toBe(false);
    }
    expect(seInspecciona('Parada de planta', false)).toBe(false);
    expect(seInspecciona('Parada de planta', true)).toBe(true);
  });
});
