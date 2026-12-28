import {
  areaJunta,
  areasQueReune,
  nombresGuardados,
  paraElegir,
} from './areas-juntas';

describe('áreas que trabajan juntas', () => {
  it('las dos áreas llevan al mismo nombre, escritas como sea', () => {
    for (const a of ['Lubricacion', 'lubricación', 'Maq Herramientas'])
      expect(areaJunta(a)).toBe('Lubricación y Maq. Herramientas');
    expect(areaJunta('Vias ferreas')).toBe(areaJunta('Recursos Hídricos'));
    expect(areaJunta('Chancado')).toBe('Chancado');
  });

  it('reúne el personal de las dos', () => {
    expect(areasQueReune('Vias ferreas')).toEqual([
      'Recursos Hidricos',
      'Vias ferreas',
    ]);
    expect(areasQueReune('Chancado')).toEqual(['Chancado']);
  });

  it('encuentra lo guardado cuando iban separadas', () => {
    expect(nombresGuardados('Lubricación y Maq. Herramientas')).toEqual([
      'Lubricación y Maq. Herramientas',
      'Lubricacion',
      'Maq Herramientas',
    ]);
  });

  it('para elegir aparecen una sola vez', () => {
    expect(
      paraElegir(['Vias ferreas', 'Chancado', 'Recursos Hidricos']),
    ).toEqual([
      { nombre: 'Chancado', incluye: ['Chancado'] },
      {
        nombre: 'Recursos Hídricos y Vías Férreas',
        incluye: ['Vias ferreas', 'Recursos Hidricos'],
      },
    ]);
  });
});
