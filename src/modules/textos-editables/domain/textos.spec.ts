import { largoMaximo, limpiarTexto, problemaDelTexto } from './textos';

const DETALLE = 'inicio.charlas.detalle';

describe('textos editables', () => {
  it('solo se cambian los de los lugares habilitados', () => {
    expect(largoMaximo(DETALLE)).toBe(45);
    expect(largoMaximo('menu.form-herra-equipos.titulo')).toBe(60);
    expect(largoMaximo('pagina.areas.detalle')).toBe(220);
    for (const ajena of [
      'boton.guardar.titulo',
      'menu.charlas.detalle',
      'constructor.x.titulo',
      '__proto__',
      'inicio.charlas.titulo.$set',
      'inicio..titulo',
    ])
      expect(problemaDelTexto(ajena, 'Hola')).toContain('no se puede');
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
