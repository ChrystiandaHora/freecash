/**
 * Regras da tela "Copiar mês": quais contas entram, valor previsto, opções de
 * substituição, resumo e payload. O backend revalida tudo; aqui o objetivo é a
 * prévia mostrar exatamente o que será gravado.
 */
import { describe, expect, it } from 'vitest';
import {
  calcularValor, ehCopiavel, ehFonteDeMedia, ehSubstituivel, mesDe, mesesDaMedia, mesesDestino,
  montarPayload, normalizarValor, novoItem, opcoesDeSubstituicao, problemasDoPasso1, resumirCopia, rotuloMes, somarMeses,
  excluiveisDoMes, idsAExcluir, recriaNoMes, vencimentoNoMes,
} from './copiarContas';

const conta = (id, data_vencimento, valor, extra = {}) => ({
  id, descricao: `Conta ${id}`, data_vencimento, valor: String(valor), pago: false,
  cartao: null, eh_fatura_cartao: false, evento: null, recorrencia: null, ...extra,
});

describe('meses', () => {
  it('extrai o mês da data', () => {
    expect(mesDe('2026-11-30')).toBe('2026-11');
  });

  it.each([
    ['2026-11', 1, '2026-12'],
    ['2026-11', 2, '2027-01'],
    ['2026-01', -1, '2025-12'],
    ['2026-11', -2, '2026-09'],
  ])('%s + %i = %s', (mes, n, esperado) => {
    expect(somarMeses(mes, n)).toBe(esperado);
  });

  it('lista os meses de destino depois da origem até o final', () => {
    expect(mesesDestino('2026-11', '2027-02')).toEqual(['2026-12', '2027-01', '2027-02']);
  });

  it('não lista nada quando o final não é posterior', () => {
    expect(mesesDestino('2026-11', '2026-11')).toEqual([]);
  });

  it('escreve o mês por extenso', () => {
    expect(rotuloMes('2026-12')).toBe('dezembro de 2026');
  });

  it.each([
    ['2026-11-08', '2026-12', '2026-12-08'],
    ['2026-10-31', '2026-11', '2026-11-30'],
    ['2026-01-31', '2026-02', '2026-02-28'],
    ['2027-12-29', '2028-02', '2028-02-29'],
  ])('vencimento de %s em %s é %s', (origem, mes, esperado) => {
    expect(vencimentoNoMes(origem, mes)).toBe(esperado);
  });

  it('mostra os meses anteriores usados por cada média', () => {
    expect(mesesDaMedia('2026-11', 'media2')).toEqual(['2026-10']);
    expect(mesesDaMedia('2026-11', 'media3')).toEqual(['2026-09', '2026-10']);
    expect(mesesDaMedia('2026-11', 'origem')).toEqual([]);
  });
});

describe('filtros de conta', () => {
  it('copia só despesa avulsa: sem cartão, fatura, evento ou recorrência', () => {
    expect(ehCopiavel(conta(1, '2026-11-10', 10))).toBe(true);
    expect(ehCopiavel(conta(2, '2026-11-10', 10, { cartao: 3, eh_fatura_cartao: true }))).toBe(false);
    expect(ehCopiavel(conta(3, '2026-11-10', 10, { evento: 4 }))).toBe(false);
    expect(ehCopiavel(conta(4, '2026-11-10', 10, { recorrencia: 5 }))).toBe(false);
  });

  it('aceita conta paga como fonte da média, mas não cartão nem evento', () => {
    expect(ehFonteDeMedia(conta(1, '2026-10-10', 10, { pago: true, recorrencia: 5 }))).toBe(true);
    expect(ehFonteDeMedia(conta(2, '2026-10-10', 10, { cartao: 1 }))).toBe(false);
    expect(ehFonteDeMedia(conta(3, '2026-10-10', 10, { evento: 1 }))).toBe(false);
  });

  it('substitui despesa não paga, inclusive de recorrência', () => {
    expect(ehSubstituivel(conta(1, '2026-12-10', 10, { recorrencia: 5 }))).toBe(true);
    expect(ehSubstituivel(conta(2, '2026-12-10', 10, { pago: true }))).toBe(false);
    expect(ehSubstituivel(conta(3, '2026-12-10', 10, { eh_fatura_cartao: true, cartao: 1 }))).toBe(false);
    expect(ehSubstituivel(conta(4, '2026-12-10', 10, { evento: 2 }))).toBe(false);
  });
});

describe('calcularValor', () => {
  const origem = conta(1, '2026-11-30', 100);
  const setembro = conta(2, '2026-09-28', 80);
  const outubro = conta(3, '2026-10-29', 91);
  const porId = new Map([origem, setembro, outubro].map((c) => [c.id, c]));

  it('usa o valor da origem por padrão', () => {
    expect(calcularValor(novoItem(origem), origem, porId)).toBe(100);
  });

  it('usa o valor digitado no modo manual, aceitando vírgula', () => {
    expect(calcularValor({ ...novoItem(origem), modo_valor: 'manual', valor_manual: '135,90' }, origem, porId)).toBe(135.9);
  });

  it('arredonda a terceira casa como o backend (meio centavo para cima)', () => {
    expect(calcularValor({ ...novoItem(origem), modo_valor: 'manual', valor_manual: '1,005' }, origem, porId)).toBe(1.01);
  });

  it.each([
    ['1.500', '1500'],
    ['1.234.567', '1234567'],
    ['1.234,56', '1234.56'],
    ['1.5', '1.5'],
    ['12.50', '12.50'],
  ])('lê %s como %s', (texto, esperado) => {
    expect(normalizarValor(texto)).toBe(esperado);
  });

  it('devolve null para valor manual inválido', () => {
    for (const valor of ['', '0', '-3', 'abc', '1e30', '10000000000']) {
      expect(calcularValor({ ...novoItem(origem), modo_valor: 'manual', valor_manual: valor }, origem, porId)).toBeNull();
    }
  });

  it('faz a média com os meses escolhidos', () => {
    const item = { ...novoItem(origem), modo_valor: 'media3', fontes: { '2026-09': 2, '2026-10': 3 } };
    expect(calcularValor(item, origem, porId)).toBe(90.33);
  });

  it('ignora mês sem escolha e arredonda meio centavo para cima', () => {
    const outubroQuebrado = conta(4, '2026-10-29', '100.01');
    const mapa = new Map([...porId, [4, outubroQuebrado]]);
    const item = { ...novoItem(origem), modo_valor: 'media3', fontes: { '2026-09': '', '2026-10': 4 } };
    expect(calcularValor(item, origem, mapa)).toBe(100.01);
  });

  it('na média 2 ignora fonte escolhida antes de trocar de média 3', () => {
    const item = { ...novoItem(origem), modo_valor: 'media2', fontes: { '2026-09': 2, '2026-10': 3 } };
    expect(calcularValor(item, origem, porId)).toBe(95.5);
  });
});

describe('opcoesDeSubstituicao', () => {
  const dezembro = [
    conta(10, '2026-12-05', 70),
    conta(11, '2026-12-08', 50),
    conta(12, '2026-12-09', 40, { pago: true }),
    conta(13, '2027-01-05', 70),
  ];

  it('lista as substituíveis do mês, sem as já escolhidas por outro item', () => {
    const itens = [
      { conta_id: 1, selecionado: true, substituicoes: { '2026-12': 10 } },
      { conta_id: 2, selecionado: true, substituicoes: {} },
    ];
    expect(opcoesDeSubstituicao('2026-12', 2, itens, dezembro).map((c) => c.id)).toEqual([11]);
    expect(opcoesDeSubstituicao('2026-12', 1, itens, dezembro).map((c) => c.id)).toEqual([10, 11]);
  });

  it('ignora a escolha de item desmarcado', () => {
    const itens = [
      { conta_id: 1, selecionado: false, substituicoes: { '2026-12': 10 } },
      { conta_id: 2, selecionado: true, substituicoes: {} },
    ];
    expect(opcoesDeSubstituicao('2026-12', 2, itens, dezembro).map((c) => c.id)).toEqual([10, 11]);
  });
});

describe('excluir contas já lançadas', () => {
  const dezembro = [
    conta(13, '2026-12-20', 20),
    conta(10, '2026-12-05', 70),
    conta(11, '2026-12-08', 50),
    conta(12, '2026-12-09', 40, { pago: true }),
    conta(14, '2026-12-10', 99, { recorrencia: 5 }),
    conta(15, '2027-01-05', 70),
  ];
  const itens = [
    { conta_id: 1, selecionado: true, substituicoes: { '2026-12': 11 } },
    { conta_id: 2, selecionado: false, substituicoes: { '2026-12': 13 } },
  ];

  it('lista as excluíveis do mês por vencimento, sem pagas, recorrentes ou já escolhidas', () => {
    expect(excluiveisDoMes('2026-12', itens, dezembro).map((c) => c.id)).toEqual([10, 13]);
  });

  it('tira das opções de "Substitui" as marcadas para excluir', () => {
    const semSubstituicao = [{ conta_id: 1, selecionado: true, substituicoes: {} }];
    expect(opcoesDeSubstituicao('2026-12', 1, semSubstituicao, dezembro, { 10: true }).map((c) => c.id))
      .toEqual([13, 11, 14]);
  });

  it('só envia ids marcados que ainda podem ser excluídos', () => {
    const marcados = { 10: true, 11: true, 12: true, 13: false, 15: true };
    expect(idsAExcluir(marcados, ['2026-12'], itens, dezembro)).toEqual([10]);
  });

  it('soma as exclusões no resumo e manda a lista no payload', () => {
    const item = novoItem(conta(1, '2026-11-30', 100));
    expect(resumirCopia([item], ['2026-12'], new Map(), [10, 13])).toEqual({ criadas: 1, substituidas: 0, excluidas: 2 });
    const payload = montarPayload({
      origem: '2026-11', mesFinal: '2026-12', meses: ['2026-12'], itens: [item], contasPorId: new Map(), excluir: [10],
    });
    expect(payload.excluir).toEqual([10]);
  });
});

describe('problemasDoPasso1', () => {
  const origem = conta(1, '2026-11-30', 100);
  const porId = new Map([[1, origem]]);

  it('exige ao menos uma conta marcada', () => {
    expect(problemasDoPasso1([{ ...novoItem(origem), selecionado: false }], porId)).toEqual([
      'Marque ao menos uma conta para copiar.',
    ]);
  });

  it('aponta valor manual inválido pela descrição', () => {
    const item = { ...novoItem(origem), modo_valor: 'manual', valor_manual: '' };
    expect(problemasDoPasso1([item], porId)).toEqual(['Conta 1: informe um valor maior que zero.']);
  });

  it('não reclama de item válido', () => {
    expect(problemasDoPasso1([novoItem(origem)], porId)).toEqual([]);
  });
});

describe('resumirCopia e montarPayload', () => {
  const meses = ['2026-12', '2027-01'];
  const itens = [
    { ...novoItem(conta(1, '2026-11-30', 100)), substituicoes: { '2026-12': 10, '2027-01': '' } },
    { ...novoItem(conta(2, '2026-11-10', 50)), selecionado: false },
    { ...novoItem(conta(3, '2026-11-15', 30)), modo_valor: 'media2', fontes: { '2026-10': 7, '2026-09': 6 } },
    { ...novoItem(conta(4, '2026-11-20', 20)), modo_valor: 'manual', valor_manual: '25,50' },
  ];

  const contasPorId = new Map([
    [10, conta(10, '2026-12-05', 70)],
    [11, conta(11, '2027-01-05', 70)],
    [12, conta(12, '2027-01-08', 99, { recorrencia: 5 })],
  ]);

  it('conta criações e substituições só dos itens marcados', () => {
    expect(resumirCopia(itens, meses, contasPorId)).toEqual({ criadas: 5, substituidas: 1, excluidas: 0 });
  });

  it('monta o corpo da API só com o necessário', () => {
    expect(montarPayload({ origem: '2026-11', mesFinal: '2027-01', meses, itens, contasPorId })).toEqual({
      origem: '2026-11',
      mes_final: '2027-01',
      excluir: [],
      itens: [
        {
          conta_id: 1, modo_valor: 'origem', valor_manual: null, fontes_media: [],
          substituicoes: { '2026-12': 10 }, recriar: [],
        },
        { conta_id: 3, modo_valor: 'media2', valor_manual: null, fontes_media: [7], substituicoes: {}, recriar: [] },
        { conta_id: 4, modo_valor: 'manual', valor_manual: '25.50', fontes_media: [], substituicoes: {}, recriar: [] },
      ],
    });
  });

  it('descarta substituição de mês que saiu do período', () => {
    const item = { ...novoItem(conta(1, '2026-11-30', 100)), substituicoes: { '2027-03': 10 } };
    const payload = montarPayload({ origem: '2026-11', mesFinal: '2027-01', meses, itens: [item], contasPorId });
    expect(payload.itens[0].substituicoes).toEqual({});
  });

  describe('excluir e recriar', () => {
    const item = {
      ...novoItem(conta(1, '2026-11-30', 100)),
      substituicoes: { '2026-12': 10, '2027-01': 11 },
      recriar: { '2026-12': true, '2027-01': false },
    };

    it('só vale com conta escolhida e não recorrente', () => {
      expect(recriaNoMes(item, '2026-12', contasPorId)).toBe(true);
      expect(recriaNoMes(item, '2027-01', contasPorId)).toBe(false);
      expect(recriaNoMes({ ...item, substituicoes: {} }, '2026-12', contasPorId)).toBe(false);
      const recorrente = { ...item, substituicoes: { '2027-01': 12 }, recriar: { '2027-01': true } };
      expect(recriaNoMes(recorrente, '2027-01', contasPorId)).toBe(false);
    });

    it('conta exclusão como criação nova, não como substituição', () => {
      expect(resumirCopia([item], meses, contasPorId)).toEqual({ criadas: 1, substituidas: 1, excluidas: 1 });
    });

    it('envia os meses a recriar', () => {
      const payload = montarPayload({ origem: '2026-11', mesFinal: '2027-01', meses, itens: [item], contasPorId });
      expect(payload.itens[0].recriar).toEqual(['2026-12']);
    });
  });
});
