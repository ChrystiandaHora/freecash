import { beforeEach, describe, expect, it, vi } from 'vitest';

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('./api', () => ({ default: { post } }));

const { informarValorAtualizado } = await import('./investimentos');

beforeEach(() => {
  post.mockReset();
});

describe('informarValorAtualizado', () => {
  it('envia o valor da posição e a data para o ativo', async () => {
    post.mockResolvedValue({ data: { data: '2026-03-10', cotacao: '1.04035667' } });

    const resposta = await informarValorAtualizado({ id: 42, valor: 3121.07, data: '2026-03-10' });

    expect(post).toHaveBeenCalledWith('/api/investimentos/ativos/42/valor-atualizado/', {
      valor: 3121.07,
      data: '2026-03-10',
    });
    expect(resposta).toEqual({ data: '2026-03-10', cotacao: '1.04035667' });
  });
});
