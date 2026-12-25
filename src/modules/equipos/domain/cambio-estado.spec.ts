import { problemaDelCambio, type PedidoDeCambio } from './cambio-estado';

const pedido = (p: Partial<PedidoDeCambio>) =>
  problemaDelCambio({
    estadoActual: 'Inoperativo',
    estadoNuevo: 'Operativo',
    motivo: 'Reparado',
    llevaCertificado: false,
    hoy: '2026-12-25',
    ...p,
  });

describe('problemaDelCambio', () => {
  it('un equipo reparado vuelve a Operativo', () => {
    expect(pedido({})).toBeNull();
  });

  it('sin estado cuenta como Operativo: no hay nada que cambiar', () => {
    expect(pedido({ estadoActual: undefined })).toContain('ya está');
  });

  it('«Otro» obliga a explicar', () => {
    expect(pedido({ motivo: 'Otro', detalle: ' ' })).toContain('motivo');
    expect(
      pedido({ motivo: 'Otro', detalle: 'Se halló en bodega' }),
    ).toBeNull();
  });

  it('con el certificado vencido, o sin fecha, no vuelve a Operativo', () => {
    const tecle = { llevaCertificado: true };
    expect(pedido({ ...tecle, vencimiento: '2026-12-24' })).toContain(
      '24/12/2026',
    );
    expect(pedido({ ...tecle })).toContain('vencimiento');
    expect(pedido({ ...tecle, vencimiento: '2026-12-25' })).toBeNull();
  });

  it('el certificado no traba sacarlo de uso', () => {
    expect(
      pedido({
        estadoActual: 'Operativo',
        estadoNuevo: 'Mantenimiento',
        llevaCertificado: true,
      }),
    ).toBeNull();
  });
});
