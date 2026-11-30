/**
 * Passo 2 de "Copiar mês": em cada mês de destino, o usuário liga cada cópia a uma
 * conta já existente ou deixa criar uma nova. Com a conta escolhida, ele decide entre
 * só atualizar o valor dela ou excluí-la e criar a cópia no lugar.
 *
 * As opções vêm de `opcoesDeSubstituicao`: despesas não pagas, sem cartão e sem
 * evento, sem repetir no mesmo mês uma conta já escolhida por outro item. Ocorrência
 * de recorrência só pode ter o valor atualizado (ver docs/contas.md, "Copiar mês").
 */
import { Select } from '../../ui/Select';
import { formatarData } from '../../../lib/datas';
import {
  excluiveisDoMes, opcoesDeSubstituicao, podeRecriar, recriaNoMes, rotuloMes, vencimentoNoMes,
} from '../../../lib/copiarContas';

const porVencimento = (a, b) => a.data_vencimento.localeCompare(b.data_vencimento) || a.id - b.id;

function ControleRecriar({ id, mes, item, escolhida, contaId, onItem }) {
  if (!podeRecriar(escolhida)) {
    return (
      <p id={`${id}-aviso`} className="mt-2 text-xs text-warning">
        Recorrente: só é possível atualizar o valor. Se você editar a regra depois, este valor pode ser sobrescrito.
      </p>
    );
  }
  const marcado = Boolean(item.recriar?.[mes]);
  return (
    <div className="mt-2 space-y-1">
      <label htmlFor={`${id}-recriar`} className="flex items-center gap-2 text-sm">
        <input
          id={`${id}-recriar`}
          type="checkbox"
          className="h-4 w-4 accent-primary"
          checked={marcado}
          onChange={(e) => onItem(contaId, { recriar: { ...item.recriar, [mes]: e.target.checked } })}
        />
        Excluir a existente e criar nova
      </label>
      <p className={`text-xs ${marcado ? 'text-negative' : 'text-muted-foreground'}`}>
        {marcado
          ? `“${escolhida.descricao}” de ${formatarData(escolhida.data_vencimento)} será excluída.`
          : 'Desmarcado: a escolhida mantém data e descrição, e só o valor muda.'}
      </p>
    </div>
  );
}

function LinhaSubstituicao({ mes, item, conta, valor, itens, contas, contasPorId, excluir, onItem, formatarMoeda }) {
  const id = `substitui-${conta.id}-${mes}`;
  const escolhida = contasPorId.get(Number(item.substituicoes[mes]));
  const opcoes = opcoesDeSubstituicao(mes, conta.id, itens, contas, excluir).sort(porVencimento);
  const vencimento = formatarData(vencimentoNoMes(conta.data_vencimento, mes));
  return (
    <tr className="align-top">
      <th scope="row" className="px-4 py-3 text-left font-normal">
        <span className="font-medium text-foreground">{conta.descricao}</span>
        <p className="text-xs text-muted-foreground">
          {`vence ${vencimento} · ${conta.categoria || 'Sem categoria'}`}
        </p>
      </th>
      <td className="px-4 py-3 text-right tabular-nums">{formatarMoeda(valor)}</td>
      <td className="px-4 py-3">
        <label htmlFor={id} className="sr-only">
          {`${conta.descricao}, vencimento ${vencimento}, substitui`}
        </label>
        <Select
          id={id}
          value={item.substituicoes[mes] ?? ''}
          aria-describedby={escolhida?.recorrencia ? `${id}-aviso` : undefined}
          onChange={(e) => onItem(conta.id, { substituicoes: { ...item.substituicoes, [mes]: e.target.value } })}
        >
          <option value="">Nenhuma — criar nova</option>
          {opcoes.map((c) => (
            <option key={c.id} value={c.id}>
              {`${c.descricao} — ${formatarMoeda(c.valor)} — vence ${formatarData(c.data_vencimento)}${c.recorrencia ? ' (recorrente)' : ''}`}
            </option>
          ))}
        </Select>
        {escolhida && (
          <ControleRecriar id={id} mes={mes} item={item} escolhida={escolhida} contaId={conta.id} onItem={onItem} />
        )}
      </td>
    </tr>
  );
}

function ListaExcluir({ mes, excluiveis, excluir, onExcluir, formatarMoeda }) {
  if (excluiveis.length === 0) {
    return <p className="text-sm text-muted-foreground">Nenhuma conta pendente lançada neste mês para excluir.</p>;
  }
  const marcadas = excluiveis.filter((c) => excluir[c.id]).length;
  const idTodas = `excluir-todas-${mes}`;
  return (
    <fieldset className="rounded-lg border border-border/60 p-4">
      <legend className="px-1 text-sm font-semibold">{`Contas já lançadas (${excluiveis.length})`}</legend>
      <label htmlFor={idTodas} className="mb-3 flex items-center gap-2 text-sm font-medium">
        <input
          id={idTodas}
          type="checkbox"
          className="h-4 w-4 accent-primary"
          checked={marcadas === excluiveis.length}
          onChange={(e) => onExcluir(excluiveis.map((c) => c.id), e.target.checked)}
        />
        {`Excluir todas deste mês${marcadas ? ` (${marcadas} marcadas)` : ''}`}
      </label>
      <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {excluiveis.map((c) => {
          const id = `excluir-${c.id}`;
          const marcada = Boolean(excluir[c.id]);
          return (
            <li key={c.id}>
              <label htmlFor={id} className={`flex items-start gap-2 text-sm ${marcada ? 'text-negative line-through' : ''}`}>
                <input
                  id={id}
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-primary"
                  checked={marcada}
                  onChange={(e) => onExcluir([c.id], e.target.checked)}
                />
                <span>
                  {`${c.descricao} — ${formatarMoeda(c.valor)}`}
                  <span className="block text-xs text-muted-foreground no-underline">
                    {`vence ${formatarData(c.data_vencimento)} · ${c.categoria || 'Sem categoria'}`}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

function ExcluirTodas({ meses, itens, contas, excluir, onExcluir }) {
  const ids = meses.flatMap((mes) => excluiveisDoMes(mes, itens, contas).map((c) => c.id));
  if (ids.length === 0) return null;
  return (
    <label htmlFor="excluir-todas" className="flex items-center gap-2 text-sm font-medium">
      <input
        id="excluir-todas"
        type="checkbox"
        className="h-4 w-4 accent-primary"
        checked={ids.every((id) => excluir[id])}
        onChange={(e) => onExcluir(ids, e.target.checked)}
      />
      {`Excluir todas as contas já lançadas (${ids.length})`}
    </label>
  );
}

function MarcarTodas({ meses, itens, contasPorId, onMarcarTodas }) {
  const elegiveis = itens.flatMap((item) => meses
    .filter((mes) => podeRecriar(contasPorId.get(Number(item.substituicoes[mes]))))
    .map((mes) => ({ item, mes })));
  if (elegiveis.length === 0) return null;
  const todas = elegiveis.every(({ item, mes }) => recriaNoMes(item, mes, contasPorId));
  return (
    <label htmlFor="recriar-todas" className="flex items-center gap-2 text-sm font-medium">
      <input
        id="recriar-todas"
        type="checkbox"
        className="h-4 w-4 accent-primary"
        checked={todas}
        onChange={(e) => onMarcarTodas(e.target.checked)}
      />
      Marcar todas para excluir e recriar
    </label>
  );
}

/**
 * @param {object} props
 * @param {string[]} props.meses Meses de destino "AAAA-MM".
 * @param {object[]} props.itens Itens marcados no passo 1.
 * @param {Map<number, number>} props.valores conta_id → valor das cópias.
 * @param {object[]} props.contas Todas as despesas.
 * @param {Map<number, object>} props.contasPorId
 * @param {(contaId: number, patch: object) => void} props.onItem
 * @param {() => void} props.onLimpar Desfaz todas as escolhas (tudo vira conta nova).
 * @param {(marcar: boolean) => void} props.onMarcarTodas Marca ou desmarca "excluir e recriar" onde for possível.
 * @param {Record<number, boolean>} props.excluir Contas já lançadas marcadas para excluir.
 * @param {(ids: number[], marcar: boolean) => void} props.onExcluir
 * @param {(valor: number|string) => string} props.formatarMoeda
 * @returns {React.JSX.Element}
 */
export function PassoSubstituir({
  meses, itens, valores, contas, contasPorId, onItem, onLimpar, onMarcarTodas, excluir, onExcluir, formatarMoeda,
}) {
  const temEscolha = itens.some((i) => meses.some((mes) => i.substituicoes[mes]));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Para trocar tudo de uma vez, marque em “Contas já lançadas” as que devem ser excluídas: as cópias entram
          como novas. Para manter uma conta e só mudar o valor, escolha-a em “Substitui”. Contas pagas e recorrentes
          não podem ser excluídas.
        </p>
        <div className="flex flex-col items-end gap-2">
          <ExcluirTodas meses={meses} itens={itens} contas={contas} excluir={excluir} onExcluir={onExcluir} />
          {temEscolha && (
            <>
              <MarcarTodas meses={meses} itens={itens} contasPorId={contasPorId} onMarcarTodas={onMarcarTodas} />
              <button type="button" onClick={onLimpar} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
                Criar todas como novas
              </button>
            </>
          )}
        </div>
      </div>

      {meses.map((mes) => (
        <section key={mes} aria-labelledby={`mes-${mes}`} className="space-y-3">
          <h3 id={`mes-${mes}`} className="text-base font-semibold first-letter:uppercase">{rotuloMes(mes)}</h3>
          <ListaExcluir
            mes={mes}
            excluiveis={excluiveisDoMes(mes, itens, contas)}
            excluir={excluir}
            onExcluir={onExcluir}
            formatarMoeda={formatarMoeda}
          />
          <div className="overflow-x-auto rounded-lg border border-border/60">
            <table className="tabela w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-border/60 bg-muted/40 text-xs text-muted-foreground">
                  <th scope="col" className="px-4 py-2 text-left">Conta copiada</th>
                  <th scope="col" className="px-4 py-2 text-right">Valor</th>
                  <th scope="col" className="w-1/2 px-4 py-2 text-left">Substitui</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {itens.map((item) => (
                  <LinhaSubstituicao
                    key={item.conta_id}
                    mes={mes}
                    item={item}
                    conta={contasPorId.get(item.conta_id)}
                    valor={valores.get(item.conta_id)}
                    itens={itens}
                    contas={contas}
                    contasPorId={contasPorId}
                    excluir={excluir}
                    onItem={onItem}
                    formatarMoeda={formatarMoeda}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
