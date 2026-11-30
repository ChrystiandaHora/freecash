/**
 * Copiar mês: repete as despesas avulsas de um mês nos meses seguintes, em três passos.
 *
 * 1. Configurar — período, contas a copiar e valor de cada uma (origem, média ou manual).
 * 2. Substituir — em cada mês de destino, ligar a cópia a uma conta já lançada ou criar nova.
 * 3. Confirmar — resumo; a gravação é tudo ou nada no backend.
 *
 * Reaproveita o cache `['contasPagar']` da tela de Contas a Pagar (histórico completo).
 * Regras em `lib/copiarContas.js`; contrato em docs/contas.md, "Copiar mês".
 */
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Loader2 } from 'lucide-react';

import { copiarContasPagar, fetchContasPagar } from '../services/financeiro';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina';
import { PassoConfigurar } from '../components/contas/copiar/PassoConfigurar';
import { PassoSubstituir } from '../components/contas/copiar/PassoSubstituir';
import { useToast } from '../context/ToastContext';
import { useMoeda } from '../hooks/useMoeda';
import { formatarData, paraISO } from '../lib/datas';
import {
  MAX_MESES, calcularValor, ehCopiavel, idsAExcluir, mesDe, mesesDestino, montarPayload, novoItem, podeRecriar,
  problemasDoPasso1, recriaNoMes, resumirCopia, rotuloMes, somarMeses,
} from '../lib/copiarContas';

const PASSOS = ['Configurar', 'Substituir', 'Confirmar'];

const porVencimento = (a, b) => a.data_vencimento.localeCompare(b.data_vencimento) || a.id - b.id;

function IndicadorPassos({ passo }) {
  return (
    <ol className="flex flex-wrap gap-2 text-sm" aria-label="Etapas da cópia">
      {PASSOS.map((nome, i) => {
        const atual = i + 1 === passo;
        const estilo = atual ? 'bg-primary font-semibold text-primary-foreground' : 'bg-muted text-muted-foreground';
        return (
          <li key={nome} aria-current={atual ? 'step' : undefined} className={`rounded-full px-3 py-1 ${estilo}`}>
            {`${i + 1}. ${nome}`}
          </li>
        );
      })}
    </ol>
  );
}

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function PassoConfirmar({ meses, itens, valores, contasPorId, excluir, formatarMoeda }) {
  const { criadas, substituidas, excluidas } = resumirCopia(itens, meses, contasPorId, excluir);
  const escolhas = meses.flatMap((mes) => itens
    .filter((i) => i.substituicoes[mes])
    .map((i) => ({
      mes, item: i, alvo: contasPorId.get(Number(i.substituicoes[mes])), recria: recriaNoMes(i, mes, contasPorId),
    })));
  const exclusoes = [
    ...excluir.map((id) => ({ chave: `x-${id}`, alvo: contasPorId.get(id) })),
    ...escolhas.filter((e) => e.recria).map((e) => ({ chave: `${e.mes}-${e.item.conta_id}`, alvo: e.alvo })),
  ].sort((a, b) => a.alvo.data_vencimento.localeCompare(b.alvo.data_vencimento));
  const atualizacoes = escolhas.filter((e) => !e.recria);
  return (
    <div className="space-y-5">
      <p className="text-lg">
        {`De ${rotuloMes(meses[0])} a ${rotuloMes(meses[meses.length - 1])}: `}
        <strong>{plural(criadas, 'conta nova', 'contas novas')}</strong>
        {', '}
        <strong>{plural(substituidas, 'atualizada', 'atualizadas')}</strong>
        {' e '}
        <strong>{plural(excluidas, 'excluída', 'excluídas')}</strong>
        {'. As novas entram como pendentes.'}
      </p>
      {exclusoes.length > 0 && (
        <section aria-labelledby="titulo-exclusoes" className="rounded-lg border border-negative/30 bg-negative/5 p-4">
          <h3 id="titulo-exclusoes" className="text-sm font-semibold text-negative">
            Serão excluídas (não dá para desfazer):
          </h3>
          <ul className="mt-2 space-y-1 text-sm text-negative">
            {exclusoes.map(({ chave, alvo }) => (
              <li key={chave}>
                {`${alvo.descricao} — ${formatarMoeda(alvo.valor)} — vence ${formatarData(alvo.data_vencimento)}`}
              </li>
            ))}
          </ul>
        </section>
      )}
      {atualizacoes.length > 0 && (
        <section aria-labelledby="titulo-atualizacoes">
          <h3 id="titulo-atualizacoes" className="text-sm font-semibold">Terão o valor atualizado:</h3>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            {atualizacoes.map(({ mes, item, alvo }) => (
              <li key={`${mes}-${item.conta_id}`}>
                {`${formatarData(alvo.data_vencimento)}: “${alvo.descricao}” passa de ${formatarMoeda(alvo.valor)} para ${formatarMoeda(valores.get(item.conta_id))}`}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Estado derivado da cópia a partir das contas e das escolhas do usuário. */
function derivarCopia(contas, origem, mesFinal, ajustes, excluir) {
  const contasPorId = new Map(contas.map((c) => [c.id, c]));
  const daOrigem = contas
    .filter((c) => mesDe(c.data_vencimento) === origem && !c.cartao && !c.eh_fatura_cartao && !c.evento)
    .sort(porVencimento);
  const contasOrigem = daOrigem.filter(ehCopiavel);
  const itens = contasOrigem.map((c) => ({ ...novoItem(c), ...ajustes[c.id] }));
  const marcados = itens.filter((i) => i.selecionado);
  const valores = new Map(
    marcados.map((i) => [i.conta_id, calcularValor(i, contasPorId.get(i.conta_id), contasPorId)]),
  );
  const meses = mesesDestino(origem, mesFinal);
  return {
    contasPorId,
    contasOrigem,
    recorrentes: daOrigem.filter((c) => c.recorrencia),
    itens,
    marcados,
    valores,
    meses,
    idsExcluir: idsAExcluir(excluir, meses, itens, contas),
  };
}

export default function ContasPagarCopiar() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  const { formatarMoeda } = useMoeda();
  const mesAtual = mesDe(paraISO(new Date()));
  const [origem, setOrigem] = useState(mesAtual);
  const [mesFinal, setMesFinal] = useState(() => somarMeses(mesAtual, 1));
  const [ajustes, setAjustes] = useState({});
  const [excluir, setExcluir] = useState({});
  const [passo, setPasso] = useState(1);
  const [erros, setErros] = useState([]);
  const tituloPassoRef = useRef(null);
  const errosRef = useRef(null);
  const primeiraRenderizacao = useRef(true);

  const { data: contas = [], isLoading, isError } = useQuery({
    queryKey: ['contasPagar'],
    queryFn: () => fetchContasPagar(),
  });
  const copia = derivarCopia(contas, origem, mesFinal, ajustes, excluir);

  // Leva o foco ao título do passo novo, para o leitor de tela anunciar a troca
  useEffect(() => {
    if (primeiraRenderizacao.current) {
      primeiraRenderizacao.current = false;
      return;
    }
    tituloPassoRef.current?.focus();
  }, [passo]);

  // Erros aparecem no topo; o foco vai até eles para não ficarem fora da vista
  useEffect(() => {
    if (erros.length) errosRef.current?.focus();
  }, [erros]);

  const mutation = useMutation({
    mutationFn: copiarContasPagar,
    onSuccess: (resultado) => {
      queryClient.invalidateQueries({ queryKey: ['contasPagar'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      addToast(
        `${resultado.criadas} criadas, ${resultado.substituidas} atualizadas e ${resultado.excluidas} excluídas.`,
        'success',
      );
      navigate('/contas-pagar', { state: { mes: copia.meses[0] } });
    },
    onError: (err) => {
      const lista = err?.response?.data?.erros;
      setErros(Array.isArray(lista) && lista.length ? lista : ['Não foi possível copiar as contas. Tente novamente.']);
    },
  });

  const handleItem = (contaId, patch) => {
    setAjustes((anterior) => ({ ...anterior, [contaId]: { ...anterior[contaId], ...patch } }));
  };

  const handleOrigem = (mes) => {
    setOrigem(mes);
    setAjustes({});
    setExcluir({});
    if (mesFinal <= mes || mesFinal > somarMeses(mes, MAX_MESES)) setMesFinal(somarMeses(mes, 1));
  };

  const handleExcluir = (ids, marcar) => {
    setExcluir((anterior) => ({ ...anterior, ...Object.fromEntries(ids.map((id) => [id, marcar])) }));
  };

  const handleLimpar = () => {
    setAjustes((anterior) => Object.fromEntries(
      Object.entries(anterior).map(([id, ajuste]) => [id, { ...ajuste, substituicoes: {}, recriar: {} }]),
    ));
  };

  // Marca/desmarca "excluir e recriar" em todo mês com conta escolhida que não seja recorrente
  const handleMarcarTodas = (marcar) => {
    const recriarDe = (ajuste) => Object.fromEntries(copia.meses
      .filter((mes) => podeRecriar(copia.contasPorId.get(Number(ajuste.substituicoes?.[mes]))))
      .map((mes) => [mes, marcar]));
    setAjustes((anterior) => Object.fromEntries(
      Object.entries(anterior).map(([id, ajuste]) => [id, { ...ajuste, recriar: recriarDe(ajuste) }]),
    ));
  };

  const irPara = (proximo) => {
    setErros([]);
    setPasso(proximo);
  };

  const handleAvancar = () => {
    const periodoInvalido = copia.meses.length === 0 || copia.meses.length > MAX_MESES;
    const problemas = [
      ...problemasDoPasso1(copia.itens, copia.contasPorId),
      ...(periodoInvalido ? [`Escolha um mês final entre 1 e ${MAX_MESES} meses depois da origem.`] : []),
    ];
    if (problemas.length) {
      setErros(problemas);
      return;
    }
    irPara(2);
  };

  const handleConfirmar = () => {
    setErros([]);
    mutation.mutate(montarPayload({
      origem, mesFinal, meses: copia.meses, itens: copia.itens, contasPorId: copia.contasPorId, excluir: copia.idsExcluir,
    }));
  };

  if (isLoading) {
    return (
      <p className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Carregando contas…
      </p>
    );
  }
  if (isError) {
    return <Alert variant="error" icon={AlertCircle}>Não foi possível carregar as contas. Recarregue a página.</Alert>;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8 pb-16">
      <CabecalhoPagina
        chamada="Contas a pagar"
        titulo="Copiar mês"
        descricao="Repita as despesas de um mês nos meses seguintes. Cartão de crédito, eventos e contas recorrentes ficam de fora."
        lateral={(
          <Button variant="outline" onClick={() => navigate('/contas-pagar')} className="gap-2">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Voltar para Contas a pagar
          </Button>
        )}
      />

      <IndicadorPassos passo={passo} />

      <h2 ref={tituloPassoRef} tabIndex={-1} className="text-xl font-semibold focus:outline-none">
        {`Passo ${passo} de ${PASSOS.length}: ${PASSOS[passo - 1]}`}
      </h2>

      {erros.length > 0 && (
        <div ref={errosRef} tabIndex={-1} className="focus:outline-none">
          <Alert variant="error" icon={AlertCircle} title="Revise antes de continuar">
            {/* Chave por posição: duas mensagens podem ter o mesmo texto */}
            <ul className="list-disc space-y-1 pl-5 text-sm">{erros.map((e, i) => <li key={i}>{e}</li>)}</ul>
          </Alert>
        </div>
      )}

      {passo === 1 && (
        <PassoConfigurar
          origem={origem}
          mesFinal={mesFinal}
          onOrigem={handleOrigem}
          onMesFinal={setMesFinal}
          itens={copia.itens}
          contasOrigem={copia.contasOrigem}
          recorrentes={copia.recorrentes}
          contas={contas}
          contasPorId={copia.contasPorId}
          onItem={handleItem}
          formatarMoeda={formatarMoeda}
        />
      )}
      {passo === 2 && (
        <PassoSubstituir
          meses={copia.meses}
          itens={copia.marcados}
          valores={copia.valores}
          contas={contas}
          contasPorId={copia.contasPorId}
          onItem={handleItem}
          onLimpar={handleLimpar}
          onMarcarTodas={handleMarcarTodas}
          excluir={excluir}
          onExcluir={handleExcluir}
          formatarMoeda={formatarMoeda}
        />
      )}
      {passo === 3 && (
        <PassoConfirmar
          meses={copia.meses}
          itens={copia.marcados}
          valores={copia.valores}
          contasPorId={copia.contasPorId}
          excluir={copia.idsExcluir}
          formatarMoeda={formatarMoeda}
        />
      )}

      <div className="flex flex-wrap justify-between gap-3 border-t border-border/60 pt-6">
        {passo > 1 ? (
          <Button variant="outline" onClick={() => irPara(passo - 1)} disabled={mutation.isPending}>Voltar</Button>
        ) : <span />}
        {passo === 1 && <Button onClick={handleAvancar} disabled={copia.contasOrigem.length === 0}>Continuar</Button>}
        {passo === 2 && <Button onClick={() => irPara(3)}>Revisar</Button>}
        {passo === 3 && (
          <Button onClick={handleConfirmar} disabled={mutation.isPending} className="gap-2">
            {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Confirmar cópia
          </Button>
        )}
      </div>
    </div>
  );
}
