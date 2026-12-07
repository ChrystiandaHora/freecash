/**
 * Regras do lançamento de receita já recebida: quando a opção aparece, a trava de
 * data futura e o payload enviado. O backend revalida as mesmas regras.
 */
import { describe, expect, it } from 'vitest';
import { erroDeRecebimento, montarPayloadReceita, podeLancarComoRecebida } from './receitas';

const HOJE = '2026-12-07';

describe('podeLancarComoRecebida', () => {
  it('permite na criação de receita única', () => {
    expect(podeLancarComoRecebida({ isEdit: false, tipo: 'unica' })).toBe(true);
  });

  it('não permite em receita recorrente', () => {
    expect(podeLancarComoRecebida({ isEdit: false, tipo: 'recorrente' })).toBe(false);
  });

  it('não permite na edição, onde o recebimento é pelo botão da lista', () => {
    expect(podeLancarComoRecebida({ isEdit: true, tipo: 'unica' })).toBe(false);
  });
});

describe('erroDeRecebimento', () => {
  it('não acusa erro quando a receita não foi marcada como recebida', () => {
    expect(erroDeRecebimento({ realizada: false, data_recebimento: '2027-01-10' }, HOJE)).toBeNull();
  });

  it('aceita recebimento hoje', () => {
    expect(erroDeRecebimento({ realizada: true, data_recebimento: HOJE }, HOJE)).toBeNull();
  });

  it('aceita recebimento no passado', () => {
    expect(erroDeRecebimento({ realizada: true, data_recebimento: '2026-11-30' }, HOJE)).toBeNull();
  });

  it('recusa recebimento em data futura', () => {
    expect(erroDeRecebimento({ realizada: true, data_recebimento: '2026-12-08' }, HOJE)).toMatch(/futura/);
  });
});

describe('montarPayloadReceita', () => {
  const valores = { descricao: 'Freela', tipo: 'unica', data_recebimento: HOJE, realizada: true };

  it('envia realizada quando a opção se aplica', () => {
    expect(montarPayloadReceita(valores, { isEdit: false })).toEqual(valores);
  });

  it('descarta realizada em receita recorrente', () => {
    const payload = montarPayloadReceita({ ...valores, tipo: 'recorrente' }, { isEdit: false });
    expect(payload).not.toHaveProperty('realizada');
  });

  it('descarta realizada na edição', () => {
    expect(montarPayloadReceita(valores, { isEdit: true })).not.toHaveProperty('realizada');
  });

  it('não altera o objeto recebido', () => {
    const original = { ...valores, tipo: 'recorrente' };
    montarPayloadReceita(original, { isEdit: false });
    expect(original).toHaveProperty('realizada', true);
  });
});
