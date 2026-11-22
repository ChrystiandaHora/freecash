/**
 * Faixa de números rápidos entre filetes — substitui a grade de cartões de KPI.
 *
 * Cada item é rótulo + valor; `tom` pinta o valor com os tokens semânticos.
 *
 * @param {object} props
 * @param {{rotulo: string, valor: React.ReactNode, tom?: 'positivo'|'negativo'}[]} props.itens
 * @param {string} [props.className]
 * @returns {React.JSX.Element}
 */
export function FaixaNumeros({ itens, className = '', ...resto }) {
  const cor = { positivo: 'text-positive', negativo: 'text-negative' };
  return (
    <dl className={`grid gap-4 border-y border-border py-4 ${itens.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'} ${className}`} {...resto}>
      {itens.map(({ rotulo, valor, tom }) => (
        <div key={rotulo} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{rotulo}</dt>
          <dd className={`font-display mt-1 truncate text-base font-semibold tabular-nums ${cor[tom] ?? ''}`}>{valor}</dd>
        </div>
      ))}
    </dl>
  );
}
