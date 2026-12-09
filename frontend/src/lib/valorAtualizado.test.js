/**
 * Regras do «Informar valor atualizado» de renda fixa em Meus Ativos.
 *
 * O backend decide quem aceita o valor (`aceita_valor_manual`); aqui ficam o que a
 * tela faz com isso e com a resposta de erro da API.
 */
import { describe, expect, it } from 'vitest';
import {
  dataNoFuturo,
  mensagemDeErroValor,
  podeInformarValor,
  resumoValorAtualizado,
} from './valorAtualizado';

describe('podeInformarValor', () => {
  it('oferece a ação para renda fixa com posição', () => {
    expect(podeInformarValor({ aceita_valor_manual: true, quantidade: '3000.00000000' })).toBe(true);
  });

  it('esconde a ação de quem tem cotação de mercado', () => {
    expect(podeInformarValor({ aceita_valor_manual: false, quantidade: '4' })).toBe(false);
  });

  it('esconde a ação de posição zerada (CDB já resgatado)', () => {
    expect(podeInformarValor({ aceita_valor_manual: true, quantidade: '0E-8' })).toBe(false);
  });
});

describe('resumoValorAtualizado', () => {
  it('traz custo, valor considerado e a data do último valor informado', () => {
    const ativo = {
      valor_total: '3000.0000',
      valor_total_atual: '3121.0700',
      historico_cotacoes: [
        { data: '2026-11-30', valor: 1.03 },
        { data: '2026-03-10', valor: 1.04035667 },
      ],
    };

    expect(resumoValorAtualizado(ativo)).toEqual({
      custo: 3000,
      valorConsiderado: 3121.07,
      ultimaData: '2026-03-10',
    });
  });

  it('sem valor informado ainda, a data fica nula', () => {
    expect(resumoValorAtualizado({ valor_total: '1000', valor_total_atual: '1000' }).ultimaData).toBeNull();
  });
});

describe('dataNoFuturo', () => {
  it('compara com o dia de hoje', () => {
    expect(dataNoFuturo('2026-12-10', '2026-03-11')).toBe(true);
    expect(dataNoFuturo('2026-03-11', '2026-03-11')).toBe(false);
    expect(dataNoFuturo('2026-03-10', '2026-03-11')).toBe(false);
  });
});

describe('mensagemDeErroValor', () => {
  it('usa a regra de negócio devolvida pelo backend', () => {
    const erro = { response: { data: { error: 'Não havia posição de CDB TESTE em 01/01/2026.' } } };
    expect(mensagemDeErroValor(erro)).toBe('Não havia posição de CDB TESTE em 01/01/2026.');
  });

  it('usa o erro de campo quando o formato foi recusado', () => {
    const erro = { response: { data: { valor: ['Certifique-se de que não haja mais de 2 casas decimais.'] } } };
    expect(mensagemDeErroValor(erro)).toBe('Certifique-se de que não haja mais de 2 casas decimais.');
  });

  it('sem resposta do servidor, cai na mensagem genérica', () => {
    expect(mensagemDeErroValor(new Error('Network Error'))).toBe(
      'Não foi possível salvar o valor. Tente novamente.'
    );
  });
});
