/**
 * Balanceamento de Ativos: metas por ativo e o "Aporte Mágico" da carteira em foco.
 *
 * Mesma linguagem do Dashboard e do Painel de Investimentos: abertura com os números
 * rápidos à direita, seções com filete em vez de cartões, cores pelos tokens
 * semânticos. A tela guia em três passos visíveis — (1) metas definidas, (2) quanto
 * aportar, (3) as ordens resultantes — e mostra as ordens como frases e em tabela.
 * No desktop, as metas ocupam a coluna larga e os passos 2 e 3 ficam ao lado, para
 * que mexer numa meta mostre na hora o efeito nas ordens.
 *
 * As metas por ativo somam 100% *dentro* de uma carteira, por isso o plano é sempre
 * de uma só; no consolidado a tela mostra as metas *entre* carteiras
 * (ver lib/balanceamento.js e docs/carteiras.md).
 */
import { useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, RefreshCw, Save, Sliders } from 'lucide-react';

import api from '../services/api';
import { Button } from '../components/ui/Button';
import { Alert } from '../components/ui/Alert';
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina';
import { FaixaNumeros } from '../components/ui/FaixaNumeros';
import { Secao } from '../components/ui/Secao';
import { useToast } from '../context/ToastContext';
import { useCarteira } from '../context/CarteiraProvider';
import { useMoeda } from '../hooks/useMoeda';
import { resolverCarteiraEmFoco } from '../lib/balanceamento';
import { useSinais } from '../hooks/useSinais';
import SeletorCarteira from '../components/SeletorCarteira';
import { PainelSinais } from '../components/investimentos/PainelSinais';
import { BalanceamentoMetas } from '../components/investimentos/BalanceamentoMetas';
import { BalanceamentoAporte, BalanceamentoFrases, BalanceamentoTabela } from '../components/investimentos/BalanceamentoOrdens';
import { BalanceamentoEntreCarteiras } from '../components/investimentos/BalanceamentoEntreCarteiras';
import { calcularPlanoDeAporte, formatPct, ordensDoPlano } from '../components/investimentos/BalanceamentoPlano';
import { rotuloCarteira } from '../lib/painelInvestimentos';

const LINK = 'font-semibold text-foreground underline underline-offset-4 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded';

/** Estado vazio em texto corrido, no lugar do cartão centralizado. */
function EstadoVazio({ titulo, children }) {
  return (
    <section className="max-w-2xl space-y-2 border-t border-border pt-6">
      <h2 className="font-display text-xl font-semibold tracking-tight">{titulo}</h2>
      <div className="space-y-3 text-muted-foreground">{children}</div>
    </section>
  );
}

export default function AtivosBalanceamento() {
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  const { carteiraId, setCarteiraId, carteirasAtivas, consolidadoExplicito } = useCarteira();
  const { formatarMoeda } = useMoeda();

  // Regra e seus casos de borda em lib/balanceamento.js, com teste tabelado
  const carteiraEmFoco = resolverCarteiraEmFoco({
    carteiraId,
    consolidadoExplicito,
    carteirasAtivas,
  });

  // Metas locais: { [id]: porcentagem }
  const [editingMetas, setEditingMetas] = useState({});
  const [isEditing, setIsEditing] = useState(false);
  const [metaError, setMetaError] = useState('');
  const [aporteValue, setAporteValue] = useState('');
  const [excludedAssetIds, setExcludedAssetIds] = useState(new Set());

  const toggleAssetExcluded = useCallback((id) => {
    setExcludedAssetIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  // Queda relevante suspende o aporte até o usuário marcar o ativo (ver docs/proposta-sinais-realizacao.md)
  const [quedasConfirmadas, setQuedasConfirmadas] = useState(new Set());

  const alternarInclusao = useCallback((at) => {
    if (!at.aporteSuspenso) {
      toggleAssetExcluded(at.id);
      return;
    }
    setQuedasConfirmadas((prev) => new Set(prev).add(at.id));
    setExcludedAssetIds((prev) => {
      const next = new Set(prev);
      next.delete(at.id);
      return next;
    });
  }, [toggleAssetExcluded]);

  /* ── Query ── */
  const {
    data: balanceData,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    // Metas por ativo somam 100% dentro de UMA carteira; por isso o plano é sempre de uma só
    queryKey: ['investimentosBalanceamento', carteiraEmFoco],
    queryFn: async () => {
      const params = carteiraEmFoco ? { carteira: carteiraEmFoco } : {};
      const res = await api.get('/api/investimentos/balanceamento/', { params });
      return res.data;
    },
    placeholderData: keepPreviousData,
  });

  // Sinais de todas as carteiras: o painel do topo aponta também as que não estão em foco
  const { data: sinaisData } = useSinais();

  const handleAtualizar = async () => {
    try {
      await refetch();
      addToast('Dados atualizados.', 'success');
    } catch {
      addToast('Não foi possível atualizar os dados.', 'error');
    }
  };

  /* ── Metas por carteira ── */
  const [editandoCarteiras, setEditandoCarteiras] = useState(false);
  const [metasCarteiras, setMetasCarteiras] = useState({});
  const [erroCarteiras, setErroCarteiras] = useState('');

  const salvarMetasCarteirasMutation = useMutation({
    mutationFn: async (payload) => {
      const res = await api.post('/api/investimentos/balanceamento/', { carteiras: payload });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['investimentosBalanceamento'] });
      queryClient.invalidateQueries({ queryKey: ['carteiras'] });
      queryClient.invalidateQueries({ queryKey: ['investimentosSinais'] });
      setEditandoCarteiras(false);
      setMetasCarteiras({});
      setErroCarteiras('');
      addToast('Metas por carteira salvas.', 'success');
    },
    onError: () => setErroCarteiras('Não foi possível salvar as metas por carteira.'),
  });

  const iniciarEdicaoCarteiras = () => {
    const inicial = {};
    (balanceData?.carteiras ?? []).forEach((c) => {
      inicial[c.id] = Number(c.meta_porcentagem) || 0;
    });
    setMetasCarteiras(inicial);
    setEditandoCarteiras(true);
    setErroCarteiras('');
  };

  const salvarMetasCarteiras = () => {
    const total = Object.values(metasCarteiras).reduce((a, b) => a + b, 0);
    if (total > 0 && Math.abs(total - 100) > 0.01) {
      setErroCarteiras(
        `A soma das metas entre carteiras deve ser 100%. Atual: ${total.toFixed(1).replace('.', ',')}%`
      );
      return;
    }
    salvarMetasCarteirasMutation.mutate(
      Object.entries(metasCarteiras).map(([id, meta]) => ({ id: parseInt(id), meta }))
    );
  };

  /* ── Mutation ── */
  const saveMetasMutation = useMutation({
    mutationFn: async (payload) => {
      const res = await api.post(
        '/api/investimentos/balanceamento/',
        { metas: payload },
        { params: carteiraEmFoco ? { carteira: carteiraEmFoco } : {} }
      );
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['investimentosBalanceamento']);
      queryClient.invalidateQueries({ queryKey: ['investimentosSinais'] });
      setIsEditing(false);
      setEditingMetas({});
      setMetaError('');
    },
    onError: () => setMetaError('Erro ao salvar metas. Tente novamente.'),
  });

  /* ── Handlers ── */
  const handleStartEditing = () => {
    if (!balanceData) return;
    const initial = {};
    balanceData.classes.forEach((cls) => cls.ativos.forEach((at) => { initial[at.id] = at.meta_porcentagem; }));
    setEditingMetas(initial);
    setIsEditing(true);
    setMetaError('');
  };

  const handleMetaChange = useCallback((id, val) => {
    setEditingMetas((prev) => ({ ...prev, [id]: Math.max(0, Math.min(100, val)) }));
  }, []);

  const handleSaveMetas = () => {
    const total = Object.values(editingMetas).reduce((a, b) => a + b, 0);
    if (total > 0 && Math.abs(total - 100) > 0.01) {
      setMetaError(`A soma das metas deve ser 100%. Atual: ${total.toFixed(1).replace('.', ',')}%`);
      return;
    }
    // `ativo` explícito: a meta é gravada na posição daquele ativo na carteira em foco.
    const payload = Object.entries(editingMetas).map(([id, meta]) => ({ ativo: parseInt(id), meta }));
    saveMetasMutation.mutate(payload);
  };

  /* ── "Aporte Mágico" (conta em BalanceamentoPlano.js) ── */
  const aporteNum = parseFloat(aporteValue.replace(',', '.')) || 0;
  const totalPatrimonio = balanceData?.total_patrimonio ?? 0;
  const classes = balanceData?.classes ?? [];
  const allAtivos = classes.flatMap((c) => c.ativos);

  const plano = calcularPlanoDeAporte({
    ativos: allAtivos,
    totalPatrimonio,
    aporte: aporteNum,
    metasEmEdicao: isEditing ? editingMetas : null,
    excluidos: excludedAssetIds,
    quedasConfirmadas,
  });
  const alocacaoPorId = new Map(plano.alocacao.map((at) => [at.id, at]));
  const ordens = ordensDoPlano(plano.alocacao);

  const semMetasDefinidas = (balanceData?.soma_metas ?? 0) < 0.01;
  const somaEditingMetas = Object.values(editingMetas).reduce((a, b) => a + b, 0);
  const pctSumOk = Math.abs(somaEditingMetas - 100) < 0.01;
  const somaMetasOk = Math.abs((balanceData?.soma_metas ?? 0) - 100) < 0.01;

  /* ── Loading / Error states ── */
  if (isLoading) return (
    <div role="status" className="flex min-h-[70vh] flex-col items-center justify-center gap-4">
      <RefreshCw className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
      <p className="text-sm font-semibold text-muted-foreground">Carregando dados de balanceamento...</p>
    </div>
  );

  if (isError) return (
    <div role="alert" className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-4 text-center">
      <AlertCircle className="h-12 w-12 text-negative" aria-hidden="true" />
      <h1 className="text-xl font-bold">Erro ao carregar balanceamento</h1>
      <Button onClick={() => refetch()} className="mt-2">Tentar novamente</Button>
    </div>
  );

  const carteira = balanceData?.carteira;
  const temPlano = Boolean(carteira) && classes.length > 0;

  const acoesEdicao = isEditing ? (
    <>
      <Button
        variant="outline"
        onClick={() => { setIsEditing(false); setMetaError(''); }}
        disabled={saveMetasMutation.isPending}
      >
        Cancelar
      </Button>
      <Button onClick={handleSaveMetas} disabled={saveMetasMutation.isPending} className="gap-2">
        {saveMetasMutation.isPending
          ? <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
          : <Save className="h-4 w-4" aria-hidden="true" />}
        Salvar Metas
      </Button>
    </>
  ) : (
    <Button
      data-tour="balanceamento-ajustar-metas"
      onClick={handleStartEditing}
      disabled={!carteira || classes.length === 0}
      title={!carteira ? 'Selecione uma carteira para definir metas' : undefined}
      className="gap-2"
    >
      <Sliders className="h-4 w-4" aria-hidden="true" />
      Ajustar Metas
    </Button>
  );

  return (
    <div className="mx-auto max-w-[100rem] space-y-8 pb-16 lg:space-y-6">
      <CabecalhoPagina
        chamada={carteira ? rotuloCarteira(carteira.nome) : 'Todas as carteiras'}
        titulo="Balanceamento de ativos"
        descricao={carteira
          ? `Metas da carteira ${carteira.nome} — somam 100% dentro dela. Defina as metas, diga quanto aportar e siga as ordens.`
          : 'Configure metas percentuais e calcule o aporte ideal.'}
        lateral={(
          <>
            <div className="flex flex-wrap items-center gap-2">
              {/* Trocar de carteira no meio da edição descartaria as metas em curso */}
              <div inert={isEditing} className={isEditing ? 'opacity-50' : 'contents'}>
                <SeletorCarteira id="balanceamento-filtro-carteira" className="sm:w-auto sm:flex-1" />
              </div>
              {acoesEdicao}
              <Button
                variant="outline"
                size="icon"
                onClick={handleAtualizar}
                disabled={isFetching}
                aria-label="Atualizar dados de balanceamento"
                title="Atualizar dados de balanceamento"
              >
                <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
              </Button>
            </div>
            {carteira && carteirasAtivas.length > 1 && (
              <Button
                variant="link"
                onClick={() => setCarteiraId(null)}
                disabled={isEditing}
                className="h-auto min-h-6 p-0 text-sm font-semibold underline hover:no-underline"
              >
                Definir metas entre carteiras
              </Button>
            )}
            {temPlano && (
              <FaixaNumeros itens={[
                { rotulo: 'Investido', valor: formatarMoeda(totalPatrimonio) },
                { rotulo: 'Ativos na carteira', valor: allAtivos.length },
                {
                  rotulo: 'Soma das metas',
                  valor: <span className={somaMetasOk ? '' : 'text-warning'}>{formatPct(balanceData?.soma_metas ?? 0)}</span>,
                },
              ]} />
            )}
          </>
        )}
      />

      <PainelSinais
        sinais={sinaisData?.sinais ?? []}
        carteiraEmFoco={carteira?.id ?? null}
        onAbrirCarteira={isEditing ? undefined : setCarteiraId}
      />

      {!carteira ? (
        <>
          {carteirasAtivas.length === 0 ? (
            <EstadoVazio titulo="Cadastre uma carteira para balancear">
              <p>
                As metas de alocação são calculadas por carteira de custódia e somam 100%
                dentro de cada corretora. Ainda não há nenhuma carteira ativa para calibrar.
              </p>
              <p><Link to="/investimentos/carteiras" className={LINK}>Gerenciar carteiras</Link></p>
            </EstadoVazio>
          ) : (
            <EstadoVazio titulo="Selecione uma carteira para balancear">
              <p>
                As metas de alocação de ativos são calculadas por carteira de custódia e somam 100% dentro de cada corretora.
                Use o seletor no topo da página para escolher a carteira que deseja calibrar e calcular o Aporte Mágico.
              </p>
            </EstadoVazio>
          )}

          {balanceData?.carteiras?.length > 0 && (
            <BalanceamentoEntreCarteiras
              carteiras={balanceData.carteiras}
              editando={editandoCarteiras}
              metas={metasCarteiras}
              onMetaChange={(id, meta) => setMetasCarteiras((prev) => ({ ...prev, [id]: meta }))}
              onEditar={iniciarEdicaoCarteiras}
              onCancelar={() => { setEditandoCarteiras(false); setErroCarteiras(''); }}
              onSalvar={salvarMetasCarteiras}
              salvando={salvarMetasCarteirasMutation.isPending}
              erro={erroCarteiras}
              formatarMoeda={formatarMoeda}
            />
          )}
        </>
      ) : classes.length === 0 ? (
        <EstadoVazio titulo={`Nenhum ativo custodiado em «${carteira.nome}»`}>
          <p>
            Esta carteira ainda não possui posições ativas. Lance ordens no Histórico ou cadastre um ativo para começar a balancear.
          </p>
          <p>
            <Link to="/investimentos/historico" className={LINK}>Lançar ordem de compra</Link>
          </p>
        </EstadoVazio>
      ) : (
        <div className="grid gap-8 lg:grid-cols-12 lg:gap-x-12 lg:gap-y-6">
          <Secao
            indice={1}
            titulo="Metas definidas"
            descricao={isEditing
              ? 'Distribua os 100% da carteira e salve no topo da página.'
              : 'A barra é a meta; o traço, o peso a mercado hoje.'}
            data-tour="balanceamento-metas"
            className="lg:col-span-7"
          >
            {metaError && (
              <Alert variant="error" icon={AlertCircle} className="p-3.5 text-xs">
                <span className="font-semibold">{metaError}</span>
              </Alert>
            )}
            {saveMetasMutation.isSuccess && (
              <Alert variant="success" icon={CheckCircle2} className="p-3.5 text-xs">
                <span className="font-semibold">Metas salvas com sucesso!</span>
              </Alert>
            )}
            {isEditing && (
              <Alert variant={pctSumOk ? 'success' : 'warning'} className="p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold opacity-80">Soma das metas configuradas:</span>
                  <span className="text-base font-extrabold">{formatPct(somaEditingMetas)} / 100%</span>
                </div>
              </Alert>
            )}
            <BalanceamentoMetas
              classes={classes}
              isEditing={isEditing}
              editingMetas={editingMetas}
              onMetaChange={handleMetaChange}
              alocacaoPorId={alocacaoPorId}
              formatarMoeda={formatarMoeda}
            />
          </Secao>

          <div className="space-y-8 lg:col-span-5 lg:space-y-6">
            <Secao indice={2} titulo="Quanto aportar" data-tour="balanceamento-aporte">
              <BalanceamentoAporte
                valor={aporteValue}
                onChange={setAporteValue}
                semMetasDefinidas={semMetasDefinidas}
                futuroPatrimonio={aporteNum > 0 || plano.totalVendas > 0 ? plano.futuroPatrimonio : null}
                formatarMoeda={formatarMoeda}
              />
            </Secao>

            <Secao indice={3} titulo="As ordens resultantes">
              <BalanceamentoFrases
                ordens={ordens}
                plano={plano}
                temAporte={aporteNum > 0}
                formatarMoeda={formatarMoeda}
              />
            </Secao>
          </div>

          <Secao
            titulo="Ordens ativo a ativo"
            descricao="De onde vem cada ordem. Desmarque “Aplicar” para tirar um ativo do aporte."
            className="lg:col-span-12"
          >
            <BalanceamentoTabela alocacao={plano.alocacao} onAlternar={alternarInclusao} formatarMoeda={formatarMoeda} />
          </Secao>
        </div>
      )}
    </div>
  );
}
