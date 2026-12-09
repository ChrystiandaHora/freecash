const sameRow = (a, b) => {
  if (Object.is(a, b)) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false

  const keysA = Object.keys(a)
  if (keysA.length !== Object.keys(b).length) return false
  return keysA.every((key) => Object.hasOwn(b, key) && Object.is(a[key], b[key]))
}

/**
 * Diz se duas listas de linhas têm o mesmo conteúdo, linha a linha e na mesma ordem.
 *
 * Usada pela DataTable para decidir se avisa o pai (`onFilteredDataChange`). Antes a
 * comparação aceitava linhas com o mesmo `id` como iguais, e uma recarga que trazia
 * outro valor para o mesmo registro nunca chegava ao pai: os KPIs de Meus Ativos
 * ficavam com o total antigo depois de salvar o valor atualizado de um título.
 *
 * A igualdade é rasa: mesma referência, ou mesmas chaves com valores `Object.is`.
 * Uma linha reconstruída a cada render com os mesmos campos (ex.: `{ ...r, _fading }`)
 * continua igual, e o aviso não entra em laço com o `setState` do pai. Um campo
 * aninhado que chega como outro objeto conta como diferença; isso acontece numa
 * recarga, que é justamente quando o pai precisa saber.
 *
 * @param {Array<object> | null | undefined} prev lista avisada da última vez
 * @param {Array<object>} curr lista atual
 * @returns {boolean}
 */
export const sameRows = (prev, curr) => {
  if (!prev || prev.length !== curr.length) return false
  return curr.every((row, i) => sameRow(prev[i], row))
}
