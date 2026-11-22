/**
 * Cabeçalho de página no padrão editorial do painel: chamada, título (que pode ser
 * uma frase com números) e descrição à esquerda; ações e números rápidos à direita.
 *
 * A partir de `lg` divide a largura 7/5 (8/4 em `xl`), o mesmo ritmo do Dashboard.
 * Abaixo disso empilha, com a lateral depois do texto.
 *
 * @param {object} props
 * @param {React.ReactNode} [props.chamada] Linha curta em caixa alta acima do título (período, carteira).
 * @param {React.ReactNode} props.titulo Conteúdo do `<h1>`.
 * @param {React.ReactNode} [props.descricao] Parágrafo abaixo do título.
 * @param {React.ReactNode} [props.lateral] Coluna da direita: ações, seletores, `FaixaNumeros`.
 * @param {boolean} [props.tituloGrande] Título-frase (tamanho do Dashboard) em vez de título curto.
 * @returns {React.JSX.Element}
 */
export function CabecalhoPagina({ chamada, titulo, descricao, lateral, tituloGrande = false, ...resto }) {
  const tamanho = tituloGrande
    ? 'text-3xl sm:text-4xl xl:text-[2.6rem]'
    : 'text-3xl sm:text-[2.1rem]';
  return (
    <header className="grid gap-6 lg:grid-cols-12 lg:items-start lg:gap-x-12">
      <div className="space-y-3 lg:col-span-7 xl:col-span-8" {...resto}>
        {chamada && (
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground" aria-live="polite">{chamada}</p>
        )}
        <h1 className={`font-display max-w-4xl leading-tight font-semibold tracking-tight text-balance ${tamanho}`}>{titulo}</h1>
        {descricao && <p className="max-w-2xl text-base text-muted-foreground">{descricao}</p>}
      </div>
      {lateral && <div className="space-y-5 lg:col-span-5 xl:col-span-4">{lateral}</div>}
    </header>
  );
}
