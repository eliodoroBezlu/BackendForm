import { agruparAreas, matrizInicial, problemaDeLaMatriz } from './matriz';

const MAESTRO = [
  { id: '1', nombre: 'Vias ferreas' },
  { id: '2', nombre: 'Recursos Hidricos' },
  { id: '3', nombre: 'Generacion' },
  { id: '4', nombre: 'Generación' },
  { id: '5', nombre: 'Mina' },
  { id: '6', nombre: 'Electrico' },
];

describe('matriz de inspecciones', () => {
  it('las áreas que van juntas, o repetidas en el maestro, son una fila', () => {
    expect(agruparAreas(MAESTRO)).toEqual([
      { nombre: 'Electrico', areas: ['6'] },
      { nombre: 'Generacion', areas: ['3', '4'] },
      { nombre: 'Mina', areas: ['5'] },
      { nombre: 'Recursos Hídricos y Vías Férreas', areas: ['1', '2'] },
    ]);
  });

  it('la primera vez propone lo del Excel, solo con áreas que existen', () => {
    const { columnas, filas } = matrizInicial(agruparAreas(MAESTRO));
    expect(columnas).toHaveLength(12);
    expect(filas.map((f) => f.areas)).toEqual([['6'], ['3', '4'], ['1', '2']]);
    expect(filas[0].columnas).toEqual([
      'herramientas',
      'amoladora',
      'arnes',
      'escaleras',
      'emergencia',
      'manlift',
      'puente-grua',
    ]);
    expect(problemaDeLaMatriz(columnas, filas)).toBeNull();
  });

  it('no deja guardar algo que después no se entienda', () => {
    const col = (clave: string, nombre: string, oculta = false) => ({
      clave,
      nombre,
      formatos: [],
      oculta,
    });
    expect(
      problemaDeLaMatriz([col('a', 'Tecles'), col('b', 'tecles ')], []),
    ).toContain('mismo nombre');
    // Una quitada no choca con la que la reemplazó.
    expect(
      problemaDeLaMatriz([col('a', 'Tecles', true), col('b', 'Tecles')], []),
    ).toBeNull();
    expect(
      problemaDeLaMatriz(
        [col('a', 'Tecles')],
        [
          { areas: ['1'], columnas: [] },
          { areas: ['1'], columnas: [] },
        ],
      ),
    ).toContain('dos filas');
    expect(
      problemaDeLaMatriz([], [{ areas: ['1'], columnas: ['x'] }]),
    ).toContain('no existe');
  });
});
