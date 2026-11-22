/**
 * Barra empilhada de 100% com a participação de cada parte, e a legenda com valores.
 *
 * Usada para "para onde foi o dinheiro" (categorias de despesa) e para a alocação do
 * patrimônio. As cores vêm da paleta categórica de `chartTheme`, na ordem dos itens.
 */
import { paletaGrafico } from '../../lib/chartTheme';
import { numero } from '../../lib/dashboard';

/**
 * @param {object} props
 * @param {{nome: string, valor: number|string, pct: number|string}[]} props.itens Já ordenados.
 * @param {'light'|'dark'} props.tema
 * @param {(v: number|string) => string} props.formatarMoeda
 * @param {string} [props.rotulo] Nome acessível da barra.
 * @param {string} [props.textoVazio]
 * @returns {React.JSX.Element}
 */
export function BarraParticipacao({ itens, tema, formatarMoeda, rotulo = 'Participação de cada parte no total', textoVazio = 'Nada para mostrar no período.' }) {
  const cores = paletaGrafico(tema).categorias;
  if (!itens.length) {
    return <p className="text-muted-foreground">{textoVazio}</p>;
  }
  return (
    <>
      <div className="flex h-4 overflow-hidden rounded-full" role="img" aria-label={rotulo}>
        {itens.map((item, i) => (
          <div key={item.nome} style={{ width: `${numero(item.pct)}%`, background: cores[i % cores.length] }} />
        ))}
      </div>
      <ul className="grid gap-x-8 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
        {itens.map((item, i) => (
          <li key={item.nome} className="flex items-baseline gap-3 text-sm">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: cores[i % cores.length] }} aria-hidden="true" />
            <span className="flex-1 truncate">{item.nome}</span>
            <span className="font-semibold tabular-nums">{formatarMoeda(item.valor)}</span>
            <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{numero(item.pct).toFixed(0)}%</span>
          </li>
        ))}
      </ul>
    </>
  );
}
