/**
 * Seção de conteúdo no padrão do painel: cartão com título e, opcionalmente, o
 * índice "01", "02"… na mesma linha. O fundo de card destaca o conteúdo do cinza da
 * página; cartões aninhados (tabelas, itens) perdem a própria sombra (ver index.css).
 */
import { cn } from '../../lib/utils';

/**
 * @param {object} props
 * @param {string} props.titulo
 * @param {number} [props.indice] Número da seção; sem ele, só o título.
 * @param {React.ReactNode} [props.descricao] Linha de apoio abaixo do título.
 * @param {React.ReactNode} [props.acoes] Controles à direita do título (ex.: `SegmentedControl`).
 * @param {string} [props.className]
 * @param {React.ReactNode} props.children
 *   Demais atributos (ex.: `data-tour`) vão para a `<section>`.
 */
export function Secao({ titulo, indice, descricao, acoes, className, children, ...resto }) {
  const id = `secao-${String(titulo).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <section {...resto} aria-labelledby={id} className={cn('secao-cartao min-w-0 space-y-4 rounded-2xl border border-border bg-card p-5 shadow-card', className)}>
      {/* Linha de altura fixa: seções lado a lado alinham o título com ou sem controles */}
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id={id} className="font-display flex items-baseline gap-3 text-xl font-semibold tracking-tight">
            {indice !== undefined && (
              <span className="text-sm font-semibold text-muted-foreground tabular-nums" aria-hidden="true">
                {String(indice).padStart(2, '0')}
              </span>
            )}
            {titulo}
          </h2>
          {descricao && <p className="mt-1 text-sm text-muted-foreground">{descricao}</p>}
        </div>
        {acoes}
      </div>
      {children}
    </section>
  );
}
