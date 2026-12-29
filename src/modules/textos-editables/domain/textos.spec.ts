import { limpiarTexto, problemaDelTexto, TEXTOS_EDITABLES } from './textos';

const DETALLE = 'inicio.charlas.detalle';

describe('textos editables', () => {
  it('solo se cambian los de la lista', () => {
    expect(TEXTOS_EDITABLES.size).toBe(36);
    expect(problemaDelTexto(DETALLE, 'Difusiones')).toBeNull();
    expect(problemaDelTexto('boton.guardar', 'Hola')).toContain('no se puede');
    expect(problemaDelTexto('__proto__', 'Hola')).toContain('no se puede');
  });

  it('no deja pasar uno que se saldría de su sitio', () => {
    expect(problemaDelTexto(DETALLE, 'a'.repeat(45))).toBeNull();
    expect(problemaDelTexto(DETALLE, 'a'.repeat(46))).toContain('45');
  });

  it('es solo texto', () => {
    for (const malo of [
      '<b>Hola</b>',
      'Entre a https://x.com',
      'www.x.com',
      'Hola\u202Eadios',
      'Hola\u200B',
    ])
      expect(problemaDelTexto(DETALLE, malo)).not.toBeNull();
    expect(problemaDelTexto(DETALLE, '¿Qué toca? 1ª y 2ª · 80 %')).toBeNull();
  });

  it('queda en un renglón', () => {
    expect(limpiarTexto('  Por  área \n y mes ')).toBe('Por área y mes');
  });
});
