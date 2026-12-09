import { describe, expect, it } from 'vitest'
import { sameRows } from './sameRows'

describe('sameRows', () => {
  it('considera iguais as listas com as mesmas referências', () => {
    const a = { id: 1, valor: 10 }
    const b = { id: 2, valor: 20 }

    expect(sameRows([a, b], [a, b])).toBe(true)
  })

  it('considera iguais linhas reconstruídas com os mesmos campos e valores', () => {
    const categoria = { id: 7, nome: 'Salário' }
    const antes = [{ id: 1, valor: 10, categoria }]
    const depois = [{ id: 1, valor: 10, categoria }]

    expect(sameRows(antes, depois)).toBe(true)
  })

  it('acusa diferença quando a recarga traz outro valor com o mesmo id', () => {
    const antes = [{ id: 1, valor_total_atual: '1200.00' }]
    const depois = [{ id: 1, valor_total_atual: '1212.34' }]

    expect(sameRows(antes, depois)).toBe(false)
  })

  it('acusa diferença quando um campo aninhado chega como outro objeto', () => {
    const antes = [{ id: 1, historico: [{ data: '2026-12-08', valor: 1 }] }]
    const depois = [{ id: 1, historico: [{ data: '2026-12-08', valor: 1 }] }]

    expect(sameRows(antes, depois)).toBe(false)
  })

  it('acusa diferença quando a linha ganha ou perde um campo', () => {
    expect(sameRows([{ id: 1 }], [{ id: 1, extra: undefined }])).toBe(false)
    expect(sameRows([{ id: 1, extra: 1 }], [{ id: 1 }])).toBe(false)
  })

  it('acusa diferença de tamanho e de ordem', () => {
    const a = { id: 1 }
    const b = { id: 2 }

    expect(sameRows([a], [a, b])).toBe(false)
    expect(sameRows([a, b], [b, a])).toBe(false)
  })

  it('trata a primeira emissão, sem lista anterior, como diferente', () => {
    expect(sameRows(null, [])).toBe(false)
  })

  it('considera iguais duas listas vazias distintas', () => {
    expect(sameRows([], [])).toBe(true)
  })
})
