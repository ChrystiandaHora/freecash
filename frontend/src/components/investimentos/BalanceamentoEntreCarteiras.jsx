/**
 * Metas de distribuição do patrimônio entre carteiras (visão consolidada).
 *
 * Estas metas somam 100% *entre* as carteiras; as metas por ativo somam 100% *dentro*
 * de cada uma. `diferenca` e `valor_ideal` vêm do backend: recalcular aqui criaria uma
 * segunda fonte para o mesmo número (ver docs/carteiras.md).
 */
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Secao } from '../ui/Secao';
import { formatPct } from './BalanceamentoPlano';

const CENTAVO = 0.01;

/**
 * @param {object} props
 * @param {Array<object>} props.carteiras `balanceData.carteiras`.
 * @param {boolean} props.editando
 * @param {Record<number, number>} props.metas Metas em edição por id de carteira.
 * @param {(id: number, meta: number) => void} props.onMetaChange
 * @param {() => void} props.onEditar
 * @param {() => void} props.onCancelar
 * @param {() => void} props.onSalvar
 * @param {boolean} props.salvando
 * @param {string} props.erro
 * @param {(v: number) => string} props.formatarMoeda
 */
export function BalanceamentoEntreCarteiras({
  carteiras, editando, metas, onMetaChange, onEditar, onCancelar, onSalvar, salvando, erro, formatarMoeda,
}) {
  const th = 'py-3 px-4 font-medium text-right';
  const acoes = editando ? (
    <div className="flex gap-2">
      <Button variant="outline" onClick={onCancelar} disabled={salvando}>Cancelar</Button>
      <Button onClick={onSalvar} disabled={salvando}>Salvar metas</Button>
    </div>
  ) : (
    <Button variant="outline" onClick={onEditar}>Editar metas</Button>
  );

  return (
    <Secao
      data-tour="balanceamento-entre-carteiras"
      titulo="Metas entre carteiras"
      descricao={<>Quanto do patrimônio deve ficar em cada instituição. Somam 100% <strong>entre</strong> as carteiras; as metas por ativo somam 100% <strong>dentro</strong> de cada uma.</>}
      acoes={acoes}
    >
      {erro && <p role="alert" className="text-sm font-semibold text-negative">{erro}</p>}
      <div
        className="tabela-moldura focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        role="region"
        aria-label="Metas entre carteiras"
        // Rolagem própria precisa de foco para rolar pelo teclado (SC 2.1.1)
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
      >
        <table className="tabela text-left">
          <thead>
            <tr className="border-b border-border text-xs text-muted-foreground">
              <th scope="col" className="px-4 py-3 font-medium">Carteira</th>
              <th scope="col" className={th}>Patrimônio atual</th>
              <th scope="col" className={th}>Participação</th>
              <th scope="col" className={th}>Meta</th>
              <th scope="col" className={th}>Valor ideal</th>
              <th scope="col" className={th}>Falta aportar</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {carteiras.map((c) => {
              const falta = Number(c.diferenca) || 0;
              return (
                <tr key={c.id} className="hover:bg-muted/50">
                  <td className="px-4 py-3 font-semibold">
                    {c.nome} {c.instituicao && <span className="font-normal text-muted-foreground">({c.instituicao})</span>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatarMoeda(c.valor_atual)}</td>
                  <td className="px-4 py-3 text-right text-muted-foreground tabular-nums">{formatPct(c.perc_atual)}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    {editando ? (
                      <>
                        <label htmlFor={`meta-carteira-${c.id}`} className="sr-only">
                          Meta da carteira {c.nome}, em porcentagem
                        </label>
                        <Input
                          id={`meta-carteira-${c.id}`}
                          type="number"
                          step="0.1"
                          min="0"
                          max="100"
                          value={metas[c.id] ?? 0}
                          onChange={(e) => onMetaChange(c.id, Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                          className="ml-auto h-9 w-24 text-right"
                        />
                      </>
                    ) : (
                      formatPct(c.meta_porcentagem)
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-muted-foreground tabular-nums">{formatarMoeda(c.valor_ideal)}</td>
                  {/* O sinal não depende só da cor: o texto traz o verbo */}
                  <td className={`px-4 py-3 text-right font-semibold tabular-nums ${falta > 0 ? 'text-positive' : 'text-muted-foreground'}`}>
                    {Math.abs(falta) < CENTAVO
                      ? '—'
                      : falta > 0
                        ? `aportar ${formatarMoeda(falta)}`
                        : `acima em ${formatarMoeda(-falta)}`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Secao>
  );
}
