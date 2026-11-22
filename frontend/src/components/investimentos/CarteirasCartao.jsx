/**
 * Cartão de uma carteira: nome, instituição, valor investido e as ações (editar,
 * arquivar/reativar, excluir).
 *
 * A carteira continua sendo um cartão — é um objeto real, com ações — no padrão
 * `rounded-2xl border bg-card`, com a cor da carteira como filete à esquerda. A cor
 * acompanha o nome e nunca é a única portadora de significado. Os `data-tour` ficam
 * literais aqui porque o teste dos tours procura `data-tour="nome"` nos fontes.
 *
 * @param {object} props
 * @param {object} props.carteira Carteira vinda de `fetchCarteiras`.
 * @param {number|null} props.participacao Fatia (%) do valor investido total; null esconde.
 * @param {(v: number|string) => string} props.formatarMoeda
 * @param {() => void} props.onEditar
 * @param {() => void} props.onAlternarArquivo
 * @param {boolean} props.alternandoArquivo Mutação de arquivar em andamento nesta carteira.
 * @param {() => void} props.onExcluir
 * @returns {React.JSX.Element}
 */
import { Archive, ArchiveRestore, Landmark, Pencil, Trash2 } from 'lucide-react';

import { Button } from '../ui/Button';

const BOTAO_ACAO = 'h-9 gap-1.5 rounded-xl text-xs';

export function CarteirasCartao({
  carteira,
  participacao,
  formatarMoeda,
  onEditar,
  onAlternarArquivo,
  alternandoArquivo,
  onExcluir,
}) {
  const tituloId = `carteira-${carteira.id}-nome`;
  return (
    <article
      data-tour="carteiras-cartao"
      aria-labelledby={tituloId}
      className={`relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card ${carteira.ativa ? '' : 'opacity-75'}`}
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-1.5 bg-muted"
        style={carteira.cor ? { backgroundColor: carteira.cor } : undefined}
      />

      <div className="flex flex-1 flex-col gap-5 py-5 pr-5 pl-7">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id={tituloId} className="font-display truncate text-lg font-semibold tracking-tight">
              {carteira.nome}
            </h3>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              {carteira.instituicao ? (
                <>
                  <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
                  {carteira.instituicao}
                </>
              ) : (
                'Sem instituição informada'
              )}
            </p>
          </div>
          {!carteira.ativa && (
            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              Arquivada
            </span>
          )}
        </div>

        {/* O valor é a pergunta principal da tela; a contagem sozinha não respondia */}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <div className="col-span-2">
            <dt className="text-xs text-muted-foreground">Valor investido</dt>
            <dd className="font-display mt-0.5 flex items-baseline gap-2 text-2xl font-semibold tabular-nums">
              {formatarMoeda(carteira.valor_investido)}
              {participacao !== null && (
                <span className="text-xs font-medium text-muted-foreground">{participacao.toFixed(0)}% do total</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Ativos com posição</dt>
            <dd className="mt-0.5 text-sm font-semibold tabular-nums">{carteira.total_ativos}</dd>
          </div>
          <div data-tour="carteiras-horizonte">
            <dt className="text-xs text-muted-foreground">No saldo do Horizonte</dt>
            <dd className="mt-0.5">
              <span
                className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                  carteira.considerar_no_saldo ? 'bg-positive/12 text-positive' : 'bg-muted text-muted-foreground'
                }`}
              >
                {carteira.considerar_no_saldo ? 'Sim' : 'Não'}
              </span>
            </dd>
          </div>
        </dl>

        <div className="mt-auto flex flex-wrap gap-2 border-t border-border pt-4">
          <Button variant="outline" onClick={onEditar} className={BOTAO_ACAO}>
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            Editar
          </Button>

          <Button
            data-tour="carteiras-arquivar"
            variant="outline"
            onClick={onAlternarArquivo}
            disabled={alternandoArquivo}
            className={BOTAO_ACAO}
          >
            {carteira.ativa ? (
              <>
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                Arquivar
              </>
            ) : (
              <>
                <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                Reativar
              </>
            )}
          </Button>

          {/* `pode_excluir` usa o mesmo predicado do `destroy`; `total_ativos` divergia e dava 409 */}
          {carteira.pode_excluir && (
            <Button
              variant="outline"
              onClick={onExcluir}
              className={`${BOTAO_ACAO} text-negative hover:text-negative`}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Excluir
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
