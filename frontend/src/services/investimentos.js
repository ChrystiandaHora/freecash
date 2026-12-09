/**
 * investimentos.js – Funções de acesso à API para o Módulo de Investimentos.
 * Todas as funções utilizam a instância `api` com interceptors JWT já configurados.
 */
import api from './api';

/**
 * Monta os query params do filtro de carteira. Ausente significa consolidado, por isso
 * o valor vazio é omitido em vez de virar string vazia.
 *
 * @param {number|string|null} carteiraId
 * @returns {{params?: {carteira: number|string}}}
 */
const escopoDaCarteira = (carteiraId) =>
  carteiraId ? { params: { carteira: carteiraId } } : {};

// ─── Carteiras ───────────────────────────────────────────────────────────────

export const fetchCarteiras = async () => {
  const { data } = await api.get('/api/investimentos/carteiras/');
  return data;
};

export const createCarteira = async (payload) => {
  const { data } = await api.post('/api/investimentos/carteiras/', payload);
  return data;
};

export const updateCarteira = async ({ id, ...payload }) => {
  const { data } = await api.patch(`/api/investimentos/carteiras/${id}/`, payload);
  return data;
};

export const deleteCarteira = async (id) => {
  const { data } = await api.delete(`/api/investimentos/carteiras/${id}/`);
  return data;
};

export const transferirEntreCarteiras = async (payload) => {
  const { data } = await api.post('/api/investimentos/transacoes/transferir/', payload);
  return data;
};

// ─── Posições por carteira ───────────────────────────────────────────────────

export const fetchPosicoes = async (carteiraId = null, ativoId = null) => {
  const params = {
    ...(carteiraId ? { carteira: carteiraId } : {}),
    ...(ativoId ? { ativo: ativoId } : {}),
  };
  const { data } = await api.get('/api/investimentos/posicoes/', { params });
  return data;
};

export const updateMetaPosicao = async ({ id, meta_porcentagem }) => {
  const { data } = await api.patch(`/api/investimentos/posicoes/${id}/`, { meta_porcentagem });
  return data;
};

// ─── Sinais de rebalanceamento ───────────────────────────────────────────────

/**
 * Posições com sinal de venda para rebalancear ou de queda relevante.
 *
 * @param {number|string|null} carteiraId - Sem carteira, avalia todas.
 * @returns {Promise<{total: number, vendas_acoes_no_mes: number, sinais: Array<Object>}>}
 */
export const fetchSinais = async (carteiraId = null) => {
  const { data } = await api.get('/api/investimentos/sinais/', escopoDaCarteira(carteiraId));
  return data;
};

// ─── Dashboard e telão ───────────────────────────────────────────────────────

export const fetchDashboardInvestimentos = async (carteiraId = null) => {
  const { data } = await api.get('/api/investimentos/dashboard/', escopoDaCarteira(carteiraId));
  return data;
};

export const fetchTelao = async (carteiraId = null) => {
  const { data } = await api.get('/api/investimentos/telao/', escopoDaCarteira(carteiraId));
  return data;
};

/** O servidor decide se consulta a fonte; o corpo diz o que houve e quando pedir de novo. */
export const sincronizarTelao = async () => {
  const { data } = await api.post('/api/investimentos/telao/sincronizar/');
  return data;
};

// ─── Ativos ──────────────────────────────────────────────────────────────────

export const fetchAtivos = async (carteiraId = null) => {
  const { data } = await api.get('/api/investimentos/ativos/', escopoDaCarteira(carteiraId));
  return data;
};

export const fetchAtivo = async (id) => {
  const { data } = await api.get(`/api/investimentos/ativos/${id}/`);
  return data;
};

/**
 * Série de fechamento de todos os ativos do usuário, para o gráfico comparativo.
 *
 * Endpoint separado da listagem de propósito: a tabela de Meus Ativos renderiza a cada
 * digitação no filtro, e carregar ~40 pregões por ativo junto dela pesaria em toda
 * renderização (ver `historico_cotacoes` no AtivoViewSet).
 *
 * @param {{carteiraId?: number|string|null, dias?: number}} [opcoes]
 * @returns {Promise<{dias: number, series: Array<{id: number, ticker: string, nome: string, pontos: Array<{data: string, valor: number}>}>}>}
 */
export const fetchHistoricoCotacoes = async ({ carteiraId = null, dias = 60 } = {}) => {
  const { data } = await api.get('/api/investimentos/ativos/historico-cotacoes/', {
    params: { dias, ...(carteiraId ? { carteira: carteiraId } : {}) },
  });
  return data;
};

export const createAtivo = async (payload) => {
  const { data } = await api.post('/api/investimentos/ativos/', payload);
  return data;
};

export const updateAtivo = async ({ id, ...payload }) => {
  const { data } = await api.patch(`/api/investimentos/ativos/${id}/`, payload);
  return data;
};

export const deleteAtivo = async (id) => {
  const { data } = await api.delete(`/api/investimentos/ativos/${id}/`);
  return data;
};

// ─── Subcategorias de Investimento ───────────────────────────────────────────

export const fetchSubcategoriasAtivos = async () => {
  const { data } = await api.get('/api/investimentos/subcategorias/');
  return data;
};

export const atualizarCotacoes = async () => {
  const { data } = await api.post('/api/investimentos/ativos/atualizar-cotacoes/');
  return data;
};

export const atualizarAtivo = async (id) => {
  const { data } = await api.post(`/api/investimentos/ativos/${id}/atualizar/`);
  return data;
};

/**
 * Informa o valor atualizado de uma posição de renda fixa, que vira a cotação do dia.
 *
 * @param {{id: number, valor: number, data: string}} payload - Valor da posição inteira e data AAAA-MM-DD.
 * @returns {Promise<{data: string, cotacao: string}>}
 */
export const informarValorAtualizado = async ({ id, valor, data }) => {
  const { data: resposta } = await api.post(`/api/investimentos/ativos/${id}/valor-atualizado/`, { valor, data });
  return resposta;
};

