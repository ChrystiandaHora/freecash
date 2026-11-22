/**
 * Classes de ativos: a hierarquia ANBIMA (classe → categoria → subcategoria).
 *
 * Mesma linguagem do painel de investimentos: cabeçalho com as ações e a contagem de
 * cada nível à direita, árvore em seção com filete (sem cartão) e, no desktop, a
 * explicação dos níveis numa coluna ao lado. Criar e editar navegam para o formulário
 * (`/investimentos/classes/formulario`); só a exclusão acontece aqui, com confirmação.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Folder, Layers, Plus, RefreshCw, Tag, Trash2 } from 'lucide-react';

import api from '../services/api';
import { Button } from '../components/ui/Button';
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina';
import { FaixaNumeros } from '../components/ui/FaixaNumeros';
import { Modal } from '../components/ui/Modal';
import { Secao } from '../components/ui/Secao';
import { ClassesArvore } from '../components/investimentos/ClassesArvore';
import { useToast } from '../context/ToastContext';

const NIVEIS = [
  { icone: Layers, nome: 'Classe', texto: 'O tipo de investimento, como Renda Fixa ou Renda Variável.', destaque: true },
  { icone: Folder, nome: 'Categoria', texto: 'Um recorte dentro da classe, como Ações ou Fundos Imobiliários.' },
  { icone: Tag, nome: 'Subcategoria', texto: 'O nível que você escolhe ao cadastrar um ativo.' },
];

function DeleteConfirmModal({ label, erro, onConfirm, onClose, isPending }) {
  return (
    <Modal isOpen title="Confirmar exclusão" onClose={onClose} size="sm">
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10">
          <Trash2 className="h-6 w-6 text-destructive" aria-hidden="true" />
        </div>
        <p className="text-sm text-muted-foreground">
          Tem certeza que deseja excluir <span className="font-semibold text-foreground">"{label}"</span>? Esta ação não pode ser desfeita.
        </p>
        {erro && <p role="alert" className="text-sm font-medium text-negative">{erro}</p>}
        <div className="flex w-full gap-3">
          <Button variant="outline" onClick={onClose} className="flex-1">Cancelar</Button>
          <Button variant="destructive" onClick={onConfirm} disabled={isPending} className="flex-1">
            {isPending ? <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Excluir'}
            {isPending && <span className="sr-only">Excluindo…</span>}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function ComoLer() {
  return (
    <ul className="space-y-4">
      {NIVEIS.map(({ icone: Icone, nome, texto, destaque }, i) => (
        <li key={nome} className="flex gap-3">
          <Icone className={`mt-0.5 h-4 w-4 shrink-0 ${destaque ? 'text-primary' : 'text-muted-foreground'}`} aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold">{nome} <span className="font-normal text-muted-foreground">· nível {i + 1}</span></p>
            <p className="text-sm text-muted-foreground">{texto}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function AtivosClasses() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { addToast } = useToast();

  // Só a exclusão abre modal: { type: 'delete-classe'|'delete-cat'|'delete-sub', data }
  const [modal, setModal] = useState(null);
  const [expandedClasses, setExpandedClasses] = useState({});
  const [expandedCats, setExpandedCats] = useState({});
  const [mutError, setMutError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const { data: classes, isLoading: loadC, isFetching: fetchC, isError: errC, refetch: refetchC } = useQuery({
    queryKey: ['classesAtivos'],
    queryFn: async () => { const r = await api.get('/api/investimentos/classes/'); return r.data; },
  });

  const { data: categorias, isLoading: loadCat, isFetching: fetchCat, refetch: refetchCat } = useQuery({
    queryKey: ['categoriasAtivos'],
    queryFn: async () => { const r = await api.get('/api/investimentos/categorias/'); return r.data; },
  });

  const { data: subcategorias, isLoading: loadSub, isFetching: fetchSub, refetch: refetchSub } = useQuery({
    queryKey: ['subcategoriasAtivos'],
    queryFn: async () => { const r = await api.get('/api/investimentos/subcategorias/'); return r.data; },
  });

  const isFetchingAny = fetchC || fetchCat || fetchSub;

  const handleAtualizarEstrutura = async () => {
    try {
      await Promise.all([refetchC(), refetchCat(), refetchSub()]);
      addToast('Dados atualizados.', 'success');
    } catch {
      addToast('Não foi possível atualizar os dados.', 'error');
    }
  };

  const invalidateAll = () => {
    queryClient.invalidateQueries(['classesAtivos']);
    queryClient.invalidateQueries(['categoriasAtivos']);
    queryClient.invalidateQueries(['subcategoriasAtivos']);
  };

  const showSuccess = (msg) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(''), 3000);
  };

  const useBuildMutation = (fn, mensagem) => useMutation({
    mutationFn: fn,
    onSuccess: () => { invalidateAll(); setModal(null); setMutError(''); showSuccess(mensagem); },
    onError: (e) => setMutError(e?.response?.data?.detail || e?.response?.data?.nome?.[0] || 'Erro ao salvar.'),
  });

  const deleteClasseMut = useBuildMutation((id) => api.delete(`/api/investimentos/classes/${id}/`), 'Classe excluída!');
  const deleteCatMut = useBuildMutation((id) => api.delete(`/api/investimentos/categorias/${id}/`), 'Categoria excluída!');
  const deleteSubMut = useBuildMutation((id) => api.delete(`/api/investimentos/subcategorias/${id}/`), 'Subcategoria excluída!');

  const isLoading = loadC || loadCat || loadSub;

  const toggleClass = (id) => setExpandedClasses((p) => ({ ...p, [id]: !p[id] }));
  const toggleCat = (id) => setExpandedCats((p) => ({ ...p, [id]: !p[id] }));

  const getCategorias = (classeId) => (categorias ?? []).filter((c) => c.classe === classeId);
  const getSubcategorias = (catId) => (subcategorias ?? []).filter((s) => s.categoria === catId);

  // Criar/editar vão para o formulário; o resto (exclusão) abre o modal de confirmação
  const openModal = (config) => {
    setMutError('');
    if (config.type === 'create-classe') {
      navigate('/investimentos/classes/formulario?type=classe');
    } else if (config.type === 'edit-classe') {
      navigate(`/investimentos/classes/formulario?type=classe&id=${config.data.id}&initialValue=${encodeURIComponent(config.data.nome)}`);
    } else if (config.type === 'create-cat') {
      navigate(`/investimentos/classes/formulario?type=categoria&parentId=${config.data.classeId}&parentName=${encodeURIComponent(config.data.classeNome)}`);
    } else if (config.type === 'edit-cat') {
      navigate(`/investimentos/classes/formulario?type=categoria&id=${config.data.id}&initialValue=${encodeURIComponent(config.data.nome)}`);
    } else if (config.type === 'create-sub') {
      navigate(`/investimentos/classes/formulario?type=subcategoria&parentId=${config.data.catId}&parentName=${encodeURIComponent(config.data.catNome)}`);
    } else if (config.type === 'edit-sub') {
      navigate(`/investimentos/classes/formulario?type=subcategoria&id=${config.data.id}&initialValue=${encodeURIComponent(config.data.nome)}`);
    } else {
      setModal(config);
    }
  };

  if (isLoading) return (
    <div role="status" className="flex min-h-[70vh] flex-col items-center justify-center gap-4">
      <RefreshCw className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
      <p className="text-sm font-semibold text-muted-foreground">Carregando estrutura ANBIMA...</p>
    </div>
  );

  if (errC) return (
    <div role="alert" className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-4 text-center">
      <AlertCircle className="h-12 w-12 text-negative" aria-hidden="true" />
      <h1 className="text-xl font-bold">Erro ao carregar classes</h1>
      <Button onClick={() => refetchC()}>Tentar novamente</Button>
    </div>
  );

  const listaClasses = classes ?? [];
  const modalExclusao = {
    'delete-classe': deleteClasseMut,
    'delete-cat': deleteCatMut,
    'delete-sub': deleteSubMut,
  }[modal?.type];

  return (
    <div className="mx-auto max-w-[100rem] space-y-8 pb-16 lg:space-y-6">
      <CabecalhoPagina
        chamada="Investimentos"
        titulo="Classes de ativos"
        descricao="Como seus ativos se organizam: classe, categoria e subcategoria, no padrão ANBIMA."
        lateral={(
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button data-tour="classes-nova" onClick={() => openModal({ type: 'create-classe' })} className="gap-2">
                <Plus className="h-4 w-4" aria-hidden="true" /> Nova classe
              </Button>
              <Button
                variant="outline"
                size="icon"
                onClick={handleAtualizarEstrutura}
                disabled={isFetchingAny}
                aria-label="Atualizar estrutura ANBIMA"
                title="Atualizar estrutura ANBIMA"
              >
                <RefreshCw className={`h-4 w-4 ${isFetchingAny ? 'animate-spin' : ''}`} aria-hidden="true" />
              </Button>
            </div>
            <FaixaNumeros itens={[
              { rotulo: 'Classes', valor: listaClasses.length },
              { rotulo: 'Categorias', valor: (categorias ?? []).length },
              { rotulo: 'Subcategorias', valor: (subcategorias ?? []).length },
            ]} />
          </>
        )}
      />

      {/* Região viva sempre montada, para o leitor de tela anunciar a mensagem quando ela surge */}
      <div role="status" className={successMsg ? 'flex items-center gap-2 text-sm font-semibold text-positive' : 'sr-only'}>
        {successMsg && <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
        {successMsg}
      </div>

      <div className="grid gap-8 lg:grid-cols-12 lg:gap-x-12 lg:gap-y-6">
        <Secao
          indice={1}
          titulo="Árvore de classificação"
          descricao="Abra uma classe ou categoria para ver e gerenciar os níveis de baixo."
          data-tour="classes-arvore"
          className="lg:col-span-8"
        >
          {listaClasses.length === 0 ? (
            <div className="py-12 text-center">
              <Layers className="mx-auto mb-3 h-10 w-10 text-muted-foreground" aria-hidden="true" />
              <p className="font-semibold">Nenhuma classe cadastrada</p>
              <p className="mt-1 text-sm text-muted-foreground">Comece criando uma classe como "Renda Fixa" ou "Renda Variável".</p>
              <Button className="mt-4 gap-2" onClick={() => openModal({ type: 'create-classe' })}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Criar primeira classe
              </Button>
            </div>
          ) : (
            <ClassesArvore
              classes={listaClasses}
              categoriasDe={getCategorias}
              subcategoriasDe={getSubcategorias}
              classesAbertas={expandedClasses}
              categoriasAbertas={expandedCats}
              onAlternarClasse={toggleClass}
              onAlternarCategoria={toggleCat}
              onAcao={openModal}
            />
          )}
        </Secao>

        <Secao indice={2} titulo="Como ler" data-tour="classes-legenda" className="lg:col-span-4">
          <ComoLer />
          <p className="text-sm text-muted-foreground">
            O <span className="font-semibold text-foreground">+</span> cria o nível de baixo de cada linha, o lápis renomeia e a lixeira exclui.
          </p>
        </Secao>
      </div>

      {modalExclusao && (
        <DeleteConfirmModal
          label={modal.data.nome}
          erro={mutError}
          onConfirm={() => modalExclusao.mutate(modal.data.id)}
          onClose={() => setModal(null)}
          isPending={modalExclusao.isPending}
        />
      )}
    </div>
  );
}
