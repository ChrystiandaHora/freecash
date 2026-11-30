/**
 * financeiro.js – Funções de acesso à API para o Bloco A Financeiro.
 * Todas as funções utilizam a instância `api` com interceptors JWT já configurados.
 */
import api from './api'

// ─── Categorias ──────────────────────────────────────────────────────────────

export const fetchCategorias = async () => {
  const { data } = await api.get('/api/categorias/')
  return data
}

// ─── Contas a Pagar ──────────────────────────────────────────────────────────

export const fetchContasPagar = async (params = {}) => {
  const { data } = await api.get('/api/financeiro/contas-pagar/', { params })
  return data
}

export const createContaPagar = async (payload) => {
  const { data } = await api.post('/api/financeiro/contas-pagar/', payload)
  return data
}

export const updateContaPagar = async ({ id, ...payload }) => {
  const { data } = await api.put(`/api/financeiro/contas-pagar/${id}/`, payload)
  return data
}

export const pagarConta = async (id) => {
  const { data } = await api.put(`/api/financeiro/contas-pagar/${id}/pagar/`)
  return data
}

export const desfazerPagamentoConta = async (id) => {
  const { data } = await api.put(`/api/financeiro/contas-pagar/${id}/desfazer-pagamento/`)
  return data
}

export const createContasPagarLote = async (payload) => {
  const { data } = await api.post('/api/financeiro/contas-pagar/lote/', payload)
  return data
}

export const copiarContasPagar = async (payload) => {
  const { data } = await api.post('/api/financeiro/contas-pagar/copiar/', payload)
  return data
}

// ─── Cartões ─────────────────────────────────────────────────────────────────

export const fetchCartoes = async () => {
  const { data } = await api.get('/api/financeiro/cartoes/')
  return data
}

// ─── Eventos ─────────────────────────────────────────────────────────────────

export const fetchEventos = async (params = {}) => {
  const { data } = await api.get('/api/financeiro/eventos/', { params })
  return data
}

export const fetchEvento = async (id) => {
  const { data } = await api.get(`/api/financeiro/eventos/${id}/`)
  return data
}

export const fetchEventoResumo = async (id) => {
  const { data } = await api.get(`/api/financeiro/eventos/${id}/resumo/`)
  return data
}

export const createEvento = async (payload) => {
  const { data } = await api.post('/api/financeiro/eventos/', payload)
  return data
}

export const updateEvento = async (arg1, arg2) => {
  const id = typeof arg1 === 'object' ? arg1.id : arg1
  const payload = typeof arg1 === 'object' ? { ...arg1 } : { ...arg2 }
  if (typeof arg1 === 'object') delete payload.id
  const { data } = await api.put(`/api/financeiro/eventos/${id}/`, payload)
  return data
}

export const deleteEvento = async (id) => {
  const { data } = await api.delete(`/api/financeiro/eventos/${id}/`)
  return data
}

// ─── Receitas ─────────────────────────────────────────────────────────────────

export const fetchReceitas = async (params = {}) => {
  const { data } = await api.get('/api/financeiro/receitas/', { params })
  return data
}

export const createReceita = async (payload) => {
  const { data } = await api.post('/api/financeiro/receitas/', payload)
  return data
}

export const updateReceita = async ({ id, ...payload }) => {
  const { data } = await api.put(`/api/financeiro/receitas/${id}/`, payload)
  return data
}

// ─── Transações ───────────────────────────────────────────────────────────────

export const fetchTransacoes = async (params = {}) => {
  const { data } = await api.get('/api/financeiro/transacoes/', { params })
  return data
}

export const deleteContaPagar = async (id) => {
  const { data } = await api.delete(`/api/financeiro/contas-pagar/${id}/`)
  return data
}

export const deleteReceita = async (id) => {
  const { data } = await api.delete(`/api/financeiro/receitas/${id}/`)
  return data
}

export const fetchReceita = async (id) => {
  const { data } = await api.get(`/api/financeiro/receitas/${id}/`)
  return data
}

export const fetchContaPagar = async (id) => {
  const { data } = await api.get(`/api/financeiro/contas-pagar/${id}/`)
  return data
}

export const fetchCompraCartao = async (id) => {
  const { data } = await api.get(`/api/financeiro/compras-cartao/${id}/`)
  return data
}

export const fetchContaBancaria = async (id) => {
  const { data } = await api.get(`/api/configuracoes/contas-bancarias/${id}/`)
  return data
}

export const fetchContas = async (params = {}) => {
  const { data } = await api.get('/api/contas/', { params })
  return data
}

// Liquidez realizada — âncora da projeção diária do simulador. Aceita `ate` para
// ancorar na véspera da janela projetada, e não em hoje.
export const fetchSaldoAtual = async (params = {}) => {
  const { data } = await api.get('/api/saldo-atual/', { params })
  return data
}
