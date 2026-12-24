import {
  equipoPorCodigo,
  esPorElemento,
  fallasCriticas,
  fallasDelEquipo,
  respuestaQueNoCumple,
  type SeccionDePlantilla,
} from './control-inteligente';

const pregunta = (text: string, type = 'si_no_na', obligatorio = true) => ({
  text,
  obligatorio,
  responseConfig: { type },
});

describe('control inteligente', () => {
  it.each([
    ['no', 'No'],
    [false, 'No'],
    ['Malo', 'Malo'],
    ['mal', 'Mal'],
    ['mantenimiento', 'Mantenimiento'],
    ['si', null],
    [true, null],
    ['na', null],
    ['', null],
    [undefined, null],
  ])('«%s» da %s', (valor, esperado) => {
    expect(respuestaQueNoCumple(valor)).toBe(esperado);
  });

  it('cuenta solo las críticas que no cumplen, con su observación', () => {
    const secciones: SeccionDePlantilla[] = [
      {
        title: 'General',
        questions: [
          pregunta('Guarda firme'),
          pregunta('Pintura', 'si_no_na', false),
          pregunta('Comentario', 'text'),
          pregunta('Cable'),
        ],
      },
    ];
    expect(
      fallasCriticas(secciones, {
        section_0: {
          q0: { value: 'no', observacion: ' suelta ' },
          q1: { value: 'no' },
          q2: { value: 'no' },
          q3: { value: 'si' },
        },
      }),
    ).toEqual([
      {
        seccion: 'General',
        numero: 1,
        pregunta: 'Guarda firme',
        respuesta: 'No',
        observacion: 'suelta',
      },
    ]);
    expect(fallasCriticas(secciones, undefined)).toEqual([]);
  });

  it('en el SPCC una falla solo alcanza a su elemento', () => {
    const secciones: SeccionDePlantilla[] = [
      {
        title: 'ARNÉS DE CUERPO ENTERO (cintas…)',
        subsections: [{ title: 'Cintas', questions: [pregunta('Sin cortes')] }],
      },
      {
        title: 'CONECTORES DE ANCLAJE',
        subsections: [{ title: 'Cable', questions: [pregunta('Sin hilos')] }],
      },
    ];
    const fallas = fallasCriticas(secciones, {
      section_0: { sub0: { q0: { value: 'si' } } },
      section_1: { sub0: { q0: { value: 'no' } } },
    });
    expect(esPorElemento(secciones)).toBe(true);
    expect(fallasDelEquipo(fallas, 'Arnes', true)).toEqual([]);
    expect(fallasDelEquipo(fallas, 'ConectorAN', true)).toHaveLength(1);
    expect(fallasDelEquipo(fallas, 'Amoladora', false)).toHaveLength(1);
  });

  it('un código repetido en el inventario no reconoce a ninguno', () => {
    const inventario = [
      { codigo: 'ZE-AM-TG-0018' },
      { codigo: '505-D-0026' },
      { codigo: '505-D-0026' },
      { codigo: 'X-9', codigoAntiguo: 'V-1' },
    ];
    expect(equipoPorCodigo(inventario, 'zeamtg18')).toBe(inventario[0]);
    expect(equipoPorCodigo(inventario, '505-D-0026')).toBeNull();
    expect(equipoPorCodigo(inventario, 'V1')).toBe(inventario[3]);
    expect(equipoPorCodigo(inventario, '—')).toBeNull();
  });
});
