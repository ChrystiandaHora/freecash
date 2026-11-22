/**
 * Distribuição do valor investido entre as carteiras: barra empilhada de 100% e
 * legenda com valor e participação.
 *
 * Mesma forma da `BarraParticipacao` do painel, mas cada fatia usa a cor da própria
 * carteira — a mesma que acentua o cartão logo abaixo —, para a leitura casar entre
 * barra e cartões. Carteira sem cor cai na paleta categórica de `chartTheme`.
 *
 * @param {object} props
 * @param {{nome: string, valor: number, pct: number, cor?: string}[]} props.itens Já ordenados.
 * @param {'light'|'dark'} props.tema
 * @param {(v: number|string) => string} props.formatarMoeda
 * @returns {React.JSX.Element}
 */
import { paletaGrafico } from '../../lib/chartTheme';

export function CarteirasDistribuicao({ itens, tema, formatarMoeda }) {
  const categorias = paletaGrafico(tema).categorias;
  const corDe = (item, i) => item.cor || categorias[i % categorias.length];

  if (!itens.length) {
    return <p className="text-sm text-muted-foreground">Nenhuma carteira tem valor investido ainda.</p>;
  }
  return (
    <>
      <div
        className="flex h-4 gap-0.5 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label="Participação de cada carteira no valor investido"
      >
        {itens.map((item, i) => (
          <div key={item.nome} style={{ width: `${item.pct}%`, background: corDe(item, i) }} />
        ))}
      </div>
      <ul className="grid gap-x-10 gap-y-2.5 sm:grid-cols-2 xl:grid-cols-3">
        {itens.map((item, i) => (
          <li key={item.nome} className="flex items-baseline gap-3 text-sm">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm ring-1 ring-border" style={{ background: corDe(item, i) }} aria-hidden="true" />
            <span className="flex-1 truncate">{item.nome}</span>
            <span className="font-semibold tabular-nums">{formatarMoeda(item.valor)}</span>
            <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{item.pct.toFixed(0)}%</span>
          </li>
        ))}
      </ul>
    </>
  );
}
