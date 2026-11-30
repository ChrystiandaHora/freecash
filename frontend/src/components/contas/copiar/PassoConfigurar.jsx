/**
 * Passo 1 de "Copiar mês": período, contas da origem e como calcular o valor de cada uma.
 *
 * Na média, o usuário aponta à mão qual lançamento de cada mês anterior entra no
 * cálculo — o sistema não tenta reconhecer "a mesma conta" (ver docs/contas.md).
 */
import { Input } from '../../ui/Input';
import { Select } from '../../ui/Select';
import { formatarData } from '../../../lib/datas';
import {
  MAX_MESES, MODOS_VALOR, calcularValor, ehFonteDeMedia, mesDe, mesesDaMedia, rotuloMes, somarMeses,
} from '../../../lib/copiarContas';


function CampoFontes({ item, conta, contas, onItem, formatarMoeda }) {
  const meses = mesesDaMedia(mesDe(conta.data_vencimento), item.modo_valor);
  return (
    <div className="mt-2 grid gap-2 sm:grid-cols-2">
      {meses.map((mes) => {
        const id = `fonte-${conta.id}-${mes}`;
        const opcoes = contas.filter((c) => mesDe(c.data_vencimento) === mes && ehFonteDeMedia(c));
        return (
          <div key={mes}>
            <label htmlFor={id} className="mb-1 block text-xs text-muted-foreground">{rotuloMes(mes)}</label>
            <Select
              id={id}
              value={item.fontes[mes] ?? ''}
              onChange={(e) => onItem(conta.id, { fontes: { ...item.fontes, [mes]: e.target.value } })}
            >
              <option value="">Não usar este mês</option>
              {opcoes.map((c) => (
                <option key={c.id} value={c.id}>
                  {`${c.descricao} — ${formatarMoeda(c.valor)} — vence ${formatarData(c.data_vencimento)}`}
                </option>
              ))}
            </Select>
          </div>
        );
      })}
    </div>
  );
}

function LinhaConta({ item, conta, contas, contasPorId, onItem, formatarMoeda }) {
  const valor = item.selecionado ? calcularValor(item, conta, contasPorId) : null;
  const idMarcar = `copiar-${conta.id}`;
  return (
    <tr className="align-top">
      <td className="px-4 py-3">
        <input
          id={idMarcar}
          type="checkbox"
          className="h-4 w-4 accent-primary"
          checked={item.selecionado}
          onChange={(e) => onItem(conta.id, { selecionado: e.target.checked })}
        />
      </td>
      <th scope="row" className="px-4 py-3 text-left font-normal">
        <label htmlFor={idMarcar} className="font-medium text-foreground">{conta.descricao}</label>
        <p className="text-xs text-muted-foreground">
          {`vence ${formatarData(conta.data_vencimento)} · ${conta.categoria || 'Sem categoria'}`}
        </p>
      </th>
      <td className="px-4 py-3 text-right tabular-nums">{formatarMoeda(conta.valor)}</td>
      <td className="px-4 py-3">
        <label htmlFor={`modo-${conta.id}`} className="sr-only">{`Valor das cópias de ${conta.descricao}`}</label>
        <Select
          id={`modo-${conta.id}`}
          value={item.modo_valor}
          disabled={!item.selecionado}
          onChange={(e) => onItem(conta.id, { modo_valor: e.target.value })}
        >
          {MODOS_VALOR.map((m) => <option key={m.valor} value={m.valor}>{m.rotulo}</option>)}
        </Select>
        {item.selecionado && item.modo_valor === 'manual' && (
          <div className="mt-2">
            <label htmlFor={`manual-${conta.id}`} className="mb-1 block text-xs text-muted-foreground">Novo valor (R$)</label>
            <Input
              id={`manual-${conta.id}`}
              inputMode="decimal"
              value={item.valor_manual}
              onChange={(e) => onItem(conta.id, { valor_manual: e.target.value })}
            />
          </div>
        )}
        {item.selecionado && item.modo_valor.startsWith('media') && (
          <CampoFontes item={item} conta={conta} contas={contas} onItem={onItem} formatarMoeda={formatarMoeda} />
        )}
      </td>
      <td className="px-4 py-3 text-right font-semibold tabular-nums">
        {valor === null ? '—' : formatarMoeda(valor)}
      </td>
    </tr>
  );
}

/**
 * @param {object} props
 * @param {string} props.origem Mês de origem "AAAA-MM".
 * @param {string} props.mesFinal Último mês de destino.
 * @param {(mes: string) => void} props.onOrigem
 * @param {(mes: string) => void} props.onMesFinal
 * @param {object[]} props.itens Itens da cópia, na ordem de `contasOrigem`.
 * @param {object[]} props.contasOrigem Despesas copiáveis do mês de origem.
 * @param {object[]} props.recorrentes Despesas da origem que já são recorrentes.
 * @param {object[]} props.contas Todas as despesas (para as fontes da média).
 * @param {Map<number, object>} props.contasPorId
 * @param {(contaId: number, patch: object) => void} props.onItem
 * @param {(valor: number|string) => string} props.formatarMoeda
 * @returns {React.JSX.Element}
 */
export function PassoConfigurar({
  origem, mesFinal, onOrigem, onMesFinal, itens, contasOrigem, recorrentes, contas, contasPorId, onItem, formatarMoeda,
}) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:max-w-xl sm:grid-cols-2">
        <div>
          <label htmlFor="copiar-origem" className="mb-1 block text-sm font-medium">Copiar as contas de</label>
          <Input
            id="copiar-origem"
            type="month"
            value={origem}
            required
            onChange={(e) => e.target.value && onOrigem(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="copiar-final" className="mb-1 block text-sm font-medium">Até o mês</label>
          <Input
            id="copiar-final"
            type="month"
            value={mesFinal}
            min={somarMeses(origem, 1)}
            max={somarMeses(origem, MAX_MESES)}
            required
            aria-describedby="copiar-final-ajuda"
            onChange={(e) => e.target.value && onMesFinal(e.target.value)}
          />
          <p id="copiar-final-ajuda" className="mt-1 text-xs text-muted-foreground">
            {`No máximo ${MAX_MESES} meses depois da origem.`}
          </p>
        </div>
      </div>

      {contasOrigem.length === 0 ? (
        <p className="text-sm text-muted-foreground">{`Nenhuma despesa copiável em ${rotuloMes(origem)}.`}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border/60">
          <table className="tabela w-full min-w-[720px] text-sm">
            <caption className="sr-only">{`Despesas de ${rotuloMes(origem)} a copiar`}</caption>
            <thead>
              <tr className="border-b border-border/60 bg-muted/40 text-xs text-muted-foreground">
                <th scope="col" className="w-10 px-4 py-2"><span className="sr-only">Copiar</span></th>
                <th scope="col" className="px-4 py-2 text-left">Conta</th>
                <th scope="col" className="px-4 py-2 text-right">Valor na origem</th>
                <th scope="col" className="px-4 py-2 text-left">Valor das cópias</th>
                <th scope="col" className="px-4 py-2 text-right">Vai entrar com</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {contasOrigem.map((conta, i) => (
                <LinhaConta
                  key={conta.id}
                  item={itens[i]}
                  conta={conta}
                  contas={contas}
                  contasPorId={contasPorId}
                  onItem={onItem}
                  formatarMoeda={formatarMoeda}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {recorrentes.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {'Já recorrentes, não copiadas (a própria regra gera os próximos meses): '}
          {`${recorrentes.map((c) => c.descricao).join(', ')}.`}
        </p>
      )}
    </div>
  );
}
