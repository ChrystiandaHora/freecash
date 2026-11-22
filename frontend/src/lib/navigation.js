/**
 * Matchers puros de navegação (sem dependências de DOM ou React).
 * Regra: prefixo mais longo vence, respeitando fronteiras de segmento.
 */

/**
 * Achata grupos e rotas avulsas num índice ordenado por especificidade.
 * @param {Array<{id: string, label: string, items: Array<Object>}>} groups
 * @param {Array<Object>} [avulsas=[]] - Rotas fora de qualquer menu; vencem o empate de caminho.
 * @returns {Array<Object>} Índice ordenado para busca rápida.
 */
export function buildNavIndex(groups, avulsas = []) {
  const directFlat = avulsas.map((item) => ({
    groupId: item.groupId ?? 'dashboard',
    groupLabel: item.groupLabel ?? item.name,
    item,
    paths: [item.path, ...(item.aliases ?? [])],
  }));

  const groupsFlat = groups.flatMap((group) =>
    group.items.map((item) => ({
      groupId: group.id,
      groupLabel: group.label,
      item,
      paths: [item.path, ...(item.aliases ?? [])],
    }))
  );

  const seenPaths = new Set();
  const flat = [];
  for (const entry of [...directFlat, ...groupsFlat]) {
    if (!seenPaths.has(entry.item.path)) {
      seenPaths.add(entry.item.path);
      flat.push(entry);
    }
  }

  const allPaths = flat.flatMap((entry) => entry.paths);

  return flat
    .map((entry) => ({
      ...entry,
      // Se houver sub-rotas filhas, casa exato por padrão para não sobrepor telas
      exact:
        entry.item.exact ??
        allPaths.some((p) => p !== entry.item.path && p.startsWith(entry.item.path + '/')),
    }))
    .sort((a, b) => b.item.path.length - a.item.path.length);
}

/**
 * Resolve o pathname para a entrada de navegação correspondente.
 * @param {string} pathname
 * @param {Array<Object>} index
 * @returns {Object | null}
 */
export function findActiveNav(pathname, index) {
  return (
    index.find((entry) =>
      entry.paths.some((p) =>
        entry.exact ? pathname === p : pathname === p || pathname.startsWith(p + '/')
      )
    ) ?? null
  );
}

/**
 * Retorna o título legível da rota para o cabeçalho/document.title.
 * @param {string} pathname
 * @param {Array<Object>} index
 * @returns {string}
 */
export function getRouteTitle(pathname, index) {
  const hit = findActiveNav(pathname, index);
  return hit ? (hit.item.docTitle ?? hit.item.name) : 'FreeCash';
}


const semAcento = (texto) => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/**
 * Filtra itens de navegação por nome, descrição ou grupo, sem acento e sem caixa.
 * Usado pela busca rápida (⌘K) da barra.
 *
 * @param {string} termo
 * @param {Array<{name: string, descricao?: string, grupo?: string}>} itens
 * @returns {Array} Os itens que contêm o termo; todos, se o termo for vazio.
 */
export function buscarItens(termo, itens) {
  const t = semAcento(termo.trim());
  if (!t) return itens;
  return itens.filter((i) => semAcento(`${i.name} ${i.descricao ?? ''} ${i.grupo ?? ''}`).includes(t));
}
