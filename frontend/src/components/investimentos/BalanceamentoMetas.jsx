/**
 * Passo 1 do Balanceamento: a meta de cada ativo ao lado do peso que ele tem hoje.
 *
 * Os controles só ficam ativos durante a edição ("Ajustar Metas" no cabeçalho). Na
 * trilha, a barra é a meta e o traço vertical é o peso a mercado na carteira, para que a
 * distância até a meta se leia sem conta; o texto ao lado repete os dois números.
 */
import { Minus, Plus } from 'lucide-react';

import { SinalBadge } from './SinalBadge';
import { formatPct } from './BalanceamentoPlano';

const PASSO_META = 0.5;
const CENTAVO = 0.01;

const BOTAO_PASSO =
  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';

/**
 * Controle deslizante da meta, com botões de passo para quem não arrasta.
 *
 * @param {object} props
 * @param {number} props.id
 * @param {string} props.label Ticker, para nomear os controles a leitores de tela.
 * @param {number} props.value Meta em %.
 * @param {number} [props.atual] Peso a mercado em %, desenhado como marca na trilha.
 * @param {(v: number) => void} props.onChange
 * @param {boolean} props.disabled
 */
function MetaSlider({ id, label, value, atual, onChange, disabled }) {
  return (
    <div className="flex w-full items-center gap-3">
      <button
        type="button"
        disabled={disabled || value <= 0}
        onClick={() => onChange(Math.max(0, value - PASSO_META))}
        className={BOTAO_PASSO}
        aria-label={`Diminuir meta de ${label}`}
      >
        <Minus className="h-3 w-3" aria-hidden="true" />
      </button>

      {/* O range é transparente por cima da trilha: o anel de foco fica no contêiner */}
      <div className="relative flex-1 rounded-full py-2 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background">
        <div className="relative h-2 rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-150"
            style={{ width: `${Math.min(100, value)}%` }}
          />
          {atual !== undefined && (
            <span
              className="absolute -top-1 h-4 w-0.5 rounded-full bg-foreground"
              style={{ left: `${Math.min(100, Math.max(0, atual))}%` }}
              aria-hidden="true"
            />
          )}
        </div>
        <input
          id={`slider-${id}`}
          type="range"
          min={0}
          max={100}
          step={PASSO_META}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          aria-label={`Meta de alocação para ${label}`}
          aria-valuetext={formatPct(value)}
        />
      </div>

      <button
        type="button"
        disabled={disabled || value >= 100}
        onClick={() => onChange(Math.min(100, value + PASSO_META))}
        className={BOTAO_PASSO}
        aria-label={`Aumentar meta de ${label}`}
      >
        <Plus className="h-3 w-3" aria-hidden="true" />
      </button>

      <span className="font-display w-16 shrink-0 text-right text-base font-semibold tabular-nums">
        {formatPct(value)}
      </span>
    </div>
  );
}

const plural = (n, palavra) => `${n} ${palavra}${n !== 1 ? 's' : ''}`;

/** Linha abaixo do controle: o aporte ou o excesso que leva o ativo à meta. */
function SituacaoDoAtivo({ item, formatarMoeda }) {
  if (!item) return null;
  if (item.isExcluded) {
    return (
      <p className="text-sm text-muted-foreground">
        {item.aporteSuspenso
          ? 'Aporte suspenso pela queda relevante — marque o ativo em “Aplicar” para incluí-lo mesmo assim.'
          : 'Excluído do Aporte Mágico.'}
      </p>
    );
  }
  const saldoIdeal = <span className="text-muted-foreground"> → saldo ideal {formatarMoeda(item.valorIdeal)}</span>;
  if (item.diferencaIdeal > CENTAVO) {
    const sugerido = item.aporte > CENTAVO;
    const valor = sugerido ? item.aporte : item.diferencaIdeal;
    const cotas = sugerido ? item.qtdComprar : item.qtdIdealComprar;
    return (
      <p className="w-fit rounded-md bg-positive/12 px-2.5 py-1 text-sm">
        <span className="font-semibold text-positive">
          {sugerido ? 'Aporte sugerido' : 'Aporte ideal'}: {formatarMoeda(valor)}
        </span>{' '}
        ({plural(cotas, 'cota')} a {formatarMoeda(item.cotacao)}){saldoIdeal}
      </p>
    );
  }
  if (item.diferencaIdeal < -CENTAVO) {
    return (
      <p className="w-fit rounded-md bg-negative/10 px-2.5 py-1 text-sm">
        <span className="font-semibold text-negative">Excesso (venda ideal): {formatarMoeda(item.excesso)}</span>{' '}
        ({plural(item.qtdIdealVender, 'cota')} a {formatarMoeda(item.cotacao)}){saldoIdeal}
      </p>
    );
  }
  return null;
}

/**
 * @param {object} props
 * @param {Array<{nome: string, ativos: Array<object>}>} props.classes
 * @param {boolean} props.isEditing
 * @param {Record<number, number>} props.editingMetas
 * @param {(id: number, valor: number) => void} props.onMetaChange
 * @param {Map<number, object>} props.alocacaoPorId Item do plano de cada ativo.
 * @param {(v: number) => string} props.formatarMoeda
 */
export function BalanceamentoMetas({ classes, isEditing, editingMetas, onMetaChange, alocacaoPorId, formatarMoeda }) {
  return (
    <div className="space-y-8">
      {classes.map((classe, i) => (
        <div key={`${classe.nome}-${i}`} className="space-y-1">
          <h3 className="flex items-baseline justify-between gap-3 text-sm font-semibold">
            {classe.nome}
            <span className="text-xs font-normal text-muted-foreground">{plural(classe.ativos.length, 'ativo')}</span>
          </h3>
          <ul className="divide-y divide-border">
            {classe.ativos.map((at) => {
              const meta = isEditing ? (editingMetas[at.id] ?? at.meta_porcentagem) : at.meta_porcentagem;
              return (
                <li key={at.id} className="space-y-2 py-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold">{at.ticker}</p>
                        <SinalBadge sinal={at.sinal} />
                      </div>
                      <p className="max-w-[16rem] truncate text-xs text-muted-foreground">{at.nome}</p>
                    </div>
                    <div className="shrink-0 text-right text-xs text-muted-foreground">
                      <p className="text-sm font-semibold text-foreground tabular-nums">{formatarMoeda(at.valor_atual)}</p>
                      <p className="tabular-nums">investido • {formatPct(at.perc_atual)} da carteira</p>
                      {/* O sinal usa o peso a mercado: é a valorização que tira o ativo da meta */}
                      <p className="tabular-nums">a mercado • {formatPct(at.perc_mercado)} da carteira</p>
                    </div>
                  </div>
                  <MetaSlider
                    id={at.id}
                    label={at.ticker}
                    value={meta}
                    atual={Number(at.perc_mercado ?? at.perc_atual) || 0}
                    onChange={(v) => onMetaChange(at.id, v)}
                    disabled={!isEditing}
                  />
                  <SituacaoDoAtivo item={alocacaoPorId.get(at.id)} formatarMoeda={formatarMoeda} />
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
