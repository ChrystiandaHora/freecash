/**
 * Resumo, frase de abertura e recolhimento de colunas da tela de Contas a Pagar.
 *
 * `hoje` é fixo para as bordas de data não dependerem do dia em que o teste roda.
 */
import { describe, expect, it } from 'vitest';
import {
  colunasVisiveis, diasAteVencimento, fraseAbertura, fraseColunasVazias, resumirContas,
} from './contasPagar';
import { agruparPorColuna } from './contasKanban';

const HOJE = new Date(2026, 10, 22, 15, 30); // 22/11/2026, à tarde
const moeda = (v) => `R$ ${v.toFixed(2)}`;
const conta = (data_vencimento, valor = 10, pago = false) => ({ data_vencimento, valor, pago });

describe('diasAteVencimento', () => {
  it.each([
    ['2026-11-22', 0],
    ['2026-11-21', -1],
    ['2026-11-28', 6],
    ['2026-12-01', 9],
  ])('%s fica a %i dias', (data, dias) => {
    expect(diasAteVencimento({ data_vencimento: data }, HOJE)).toBe(dias);
  });

  it.each([[null], [undefined], ['2026-11'], [20261122]])('devolve null para %s', (data) => {
    expect(diasAteVencimento({ data_vencimento: data }, HOJE)).toBeNull();
  });
});

describe('resumirContas', () => {
  it('separa pendentes, atrasadas, a janela de 7 dias e pagas', () => {
    const r = resumirContas([
      conta('2026-11-20', 100),
      conta('2026-11-22', 50),
      conta('2026-11-28', 25),
      conta('2026-11-29', 5),
      conta('2026-11-01', 30, true),
      conta(null, 1),
      null,
    ], HOJE);

    expect(r.total).toBe(6);
    expect(r.pendentes).toEqual({ quantidade: 5, total: 181 });
    expect(r.atrasadas).toEqual({ quantidade: 1, total: 100 });
    expect(r.semana).toEqual({ quantidade: 2, total: 75 });
    expect(r.pagas).toEqual({ quantidade: 1, total: 30 });
  });

  it('conta paga vencida não é atrasada', () => {
    expect(resumirContas([conta('2026-10-01', 10, true)], HOJE).atrasadas.quantidade).toBe(0);
  });
});

describe('fraseAbertura', () => {
  const frase = (lista) => fraseAbertura(resumirContas(lista, HOJE), moeda);

  it('prioriza as atrasadas, no plural e com o pago como complemento', () => {
    expect(frase([conta('2026-11-01', 10), conta('2026-11-10', 5), conta('2026-11-02', 7, true)])).toEqual({
      destaque: '2 contas atrasadas somam R$ 15.00.',
      complemento: 'Você já pagou R$ 7.00 em 1 conta.',
      tom: 'negativo',
    });
  });

  it('usa o singular com uma atrasada', () => {
    expect(frase([conta('2026-11-01', 10)]).destaque).toBe('1 conta atrasada soma R$ 10.00.');
  });

  it('sem atrasadas, fala do que vence nos próximos 7 dias', () => {
    expect(frase([conta('2026-11-23', 12)])).toMatchObject({
      destaque: '1 conta vence nos próximos 7 dias: R$ 12.00.',
      tom: 'aviso',
    });
  });

  it('sem nada perto, diz que nada vence e mostra o pago', () => {
    expect(frase([conta('2026-12-20', 12), conta('2026-11-02', 3, true), conta('2026-11-03', 4, true)])).toEqual({
      destaque: 'Nada vence nos próximos 7 dias.',
      complemento: 'Você já pagou R$ 7.00 em 2 contas.',
      tom: 'neutro',
    });
  });

  it('tudo pago e filtro vazio', () => {
    expect(frase([conta('2026-11-02', 3, true)]).destaque).toBe('Tudo pago: R$ 3.00 em 1 conta.');
    expect(frase([]).destaque).toBe('Nenhuma conta neste filtro.');
  });
});

describe('colunas do quadro', () => {
  it('mostra só as colunas com contas, mais Pagas como alvo de soltar', () => {
    const porColuna = agruparPorColuna([{ pago: false, data_vencimento: '2999-01-01' }]);
    expect(colunasVisiveis(porColuna).map((c) => c.id)).toEqual(['pendentes', 'pagas']);
  });

  it('resume as colunas de prazo curto vazias numa linha', () => {
    expect(fraseColunasVazias(agruparPorColuna([]))).toBe('Nada atrasado nem vencendo nos próximos 3 dias.');
  });

  it('lista só as vazias quando alguma de prazo curto tem conta', () => {
    const ontem = new Date();
    ontem.setDate(ontem.getDate() - 1);
    const data = `${ontem.getFullYear()}-${String(ontem.getMonth() + 1).padStart(2, '0')}-${String(ontem.getDate()).padStart(2, '0')}`;
    const porColuna = agruparPorColuna([{ pago: false, data_vencimento: data }]);
    expect(fraseColunasVazias(porColuna)).toBe('Sem contas em: Vence Hoje, Vence amanhã, Vence 2 dias, Vence 3 dias.');
  });

  it('não gera linha quando nenhuma de prazo curto está vazia', () => {
    const cheia = { atrasadas: [1], hoje: [1], amanha: [1], vence_2_dias: [1], vence_3_dias: [1] };
    expect(fraseColunasVazias(cheia)).toBeNull();
  });
});
