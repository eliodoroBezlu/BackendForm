import {
  limpiarResponsables,
  separarResponsables,
  unirResponsables,
} from './responsables';

describe('Responsables de un equipo', () => {
  it('la celda del Excel se separa por «/», con o sin espacios', () => {
    expect(
      separarResponsables('Gomez Velasco Limbert/ Viñola Vargas Jose Luis'),
    ).toEqual(['Gomez Velasco Limbert', 'Viñola Vargas Jose Luis']);
    expect(separarResponsables('  OSWALDO   DIAZ ')).toEqual(['OSWALDO DIAZ']);
  });

  it('una celda vacía es una lista vacía', () => {
    expect(separarResponsables(undefined)).toEqual([]);
    expect(separarResponsables('  ')).toEqual([]);
    expect(separarResponsables(' / ')).toEqual([]);
  });

  it('sin repetidos aunque cambien mayúsculas o tildes; se conserva el orden', () => {
    expect(
      limpiarResponsables([
        'Raúl Carrasco',
        'Turno nocturno',
        'RAUL CARRASCO',
        '',
      ]),
    ).toEqual([{ nombre: 'Raúl Carrasco' }, { nombre: 'Turno nocturno' }]);
  });

  it('la misma persona del padrón no se repite aunque se escriba distinto', () => {
    expect(
      limpiarResponsables([
        { trabajador_id: 'a1', nombre: 'Gomez Velasco Limbert' },
        { trabajador_id: 'a1', nombre: 'GOMEZ V. LIMBERT' },
        { nombre: 'gomez velasco limbert' },
        { trabajador_id: 'b2', nombre: '  Viñola   Vargas Jose Luis ' },
      ]),
    ).toEqual([
      { trabajador_id: 'a1', nombre: 'Gomez Velasco Limbert' },
      { trabajador_id: 'b2', nombre: 'Viñola Vargas Jose Luis' },
    ]);
  });

  it('la lista vuelve a la celda con « / »', () => {
    expect(
      unirResponsables([
        { trabajador_id: 'a1', nombre: 'Cayo Bartolome Edwin Vidal' },
        'Paco Ramos Erick Miroslav',
      ]),
    ).toBe('Cayo Bartolome Edwin Vidal / Paco Ramos Erick Miroslav');
    expect(unirResponsables(undefined)).toBe('');
  });

  it('ida y vuelta por el Excel no cambia los nombres', () => {
    const lista = ['Carrasco Flores Raul Pedro', 'TURNO NOCTURNO'];
    expect(separarResponsables(unirResponsables(lista))).toEqual(lista);
  });
});
