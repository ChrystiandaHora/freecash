/**
 * Árvore de classificação dos ativos (classe → categoria → subcategoria).
 *
 * Lista aninhada (`ul`/`li`) em vez de caixas: cada nível desce com indentação e um
 * filete vertical à esquerda. Classes e categorias abrem e fecham pelo padrão de
 * disclosure (botão com `aria-expanded` + `aria-controls`), que o leitor de tela
 * anuncia sem exigir a navegação por setas de um `role="tree"` completo.
 *
 * A árvore não busca nem altera dados: recebe as listas e devolve as intenções
 * (`onAcao({ type, data })`) no mesmo formato que a página já despachava.
 */
import { ChevronRight, Folder, FolderOpen, Pencil, Plus, Tag, Trash2 } from 'lucide-react';

import { Button } from '../ui/Button';

const plural = (n, singular, pluralForma) => `${n} ${n === 1 ? singular : pluralForma}`;

/**
 * Botões de ícone de um nó; o nome do item entra no `aria-label` para distinguir as linhas.
 *
 * @param {object} props
 * @param {{rotulo: string, icone: React.ComponentType, onClick: () => void, perigo?: boolean}[]} props.acoes
 */
function ClassesAcoesNo({ acoes, ...resto }) {
  return (
    <div className="flex shrink-0 items-center" {...resto}>
      {acoes.map(({ rotulo, icone: Icone, onClick, perigo }) => (
        <Button
          key={rotulo}
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClick}
          aria-label={rotulo}
          title={rotulo}
          className={`text-muted-foreground ${perigo ? 'hover:bg-destructive/10 hover:text-destructive' : 'hover:text-foreground'}`}
        >
          <Icone className="h-4 w-4" aria-hidden="true" />
        </Button>
      ))}
    </div>
  );
}

/** Botão que abre/fecha um nó: ícone de pasta, nome, contagem do nível de baixo e chevron. */
function ClassesAlternarNo({ aberto, controla, onClick, nome, detalhe, destaque }) {
  const Pasta = aberto ? FolderOpen : Folder;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={aberto}
      aria-controls={controla}
      className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-md px-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ChevronRight
        className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none ${aberto ? 'rotate-90' : ''}`}
        aria-hidden="true"
      />
      <Pasta className={`h-4 w-4 shrink-0 ${destaque ? 'text-primary' : 'text-muted-foreground'}`} aria-hidden="true" />
      <span className="min-w-0">
        <span className={`block truncate ${destaque ? 'font-display text-base font-semibold' : 'text-sm font-medium'}`}>{nome}</span>
        <span className="block text-xs text-muted-foreground">{detalhe}</span>
      </span>
    </button>
  );
}

/** Linha de nível vazio, alinhada ao texto dos irmãos que estariam ali. */
function ClassesVazio({ children }) {
  return <li className="py-2 pl-2 text-sm text-muted-foreground italic">{children}</li>;
}

/**
 * @param {object} props
 * @param {{id: number, nome: string}[]} props.classes
 * @param {(classeId: number) => {id: number, nome: string}[]} props.categoriasDe
 * @param {(categoriaId: number) => {id: number, nome: string}[]} props.subcategoriasDe
 * @param {Record<number, boolean>} props.classesAbertas
 * @param {Record<number, boolean>} props.categoriasAbertas
 * @param {(id: number) => void} props.onAlternarClasse
 * @param {(id: number) => void} props.onAlternarCategoria
 * @param {(acao: {type: string, data: object}) => void} props.onAcao
 * @returns {React.JSX.Element}
 */
export function ClassesArvore({
  classes,
  categoriasDe,
  subcategoriasDe,
  classesAbertas,
  categoriasAbertas,
  onAlternarClasse,
  onAlternarCategoria,
  onAcao,
}) {
  return (
    <ul className="divide-y divide-border" aria-label="Classes de ativos">
      {classes.map((classe) => {
        const aberta = Boolean(classesAbertas[classe.id]);
        const cats = categoriasDe(classe.id);
        const painel = `classe-panel-${classe.id}`;
        return (
          <li key={classe.id} className="py-2">
            <div className="flex items-center gap-2">
              <ClassesAlternarNo
                aberto={aberta}
                controla={painel}
                onClick={() => onAlternarClasse(classe.id)}
                nome={classe.nome}
                detalhe={plural(cats.length, 'categoria', 'categorias')}
                destaque
              />
              <ClassesAcoesNo
                data-tour="classes-acoes"
                acoes={[
                  { rotulo: `Nova categoria em ${classe.nome}`, icone: Plus, onClick: () => onAcao({ type: 'create-cat', data: { classeId: classe.id, classeNome: classe.nome } }) },
                  { rotulo: `Editar classe ${classe.nome}`, icone: Pencil, onClick: () => onAcao({ type: 'edit-classe', data: { id: classe.id, nome: classe.nome } }) },
                  { rotulo: `Excluir classe ${classe.nome}`, icone: Trash2, perigo: true, onClick: () => onAcao({ type: 'delete-classe', data: { id: classe.id, nome: classe.nome } }) },
                ]}
              />
            </div>

            {aberta && (
              <ul id={painel} className="mt-1 ml-[1.1rem] space-y-1 border-l border-border pl-4">
                {cats.length === 0 ? (
                  <ClassesVazio>Nenhuma categoria. Use + para adicionar.</ClassesVazio>
                ) : cats.map((cat) => {
                  const catAberta = Boolean(categoriasAbertas[cat.id]);
                  const subs = subcategoriasDe(cat.id);
                  const painelCat = `cat-panel-${cat.id}`;
                  return (
                    <li key={cat.id}>
                      <div className="flex items-center gap-2">
                        <ClassesAlternarNo
                          aberto={catAberta}
                          controla={painelCat}
                          onClick={() => onAlternarCategoria(cat.id)}
                          nome={cat.nome}
                          detalhe={plural(subs.length, 'subcategoria', 'subcategorias')}
                        />
                        <ClassesAcoesNo
                          acoes={[
                            { rotulo: `Nova subcategoria em ${cat.nome}`, icone: Plus, onClick: () => onAcao({ type: 'create-sub', data: { catId: cat.id, catNome: cat.nome } }) },
                            { rotulo: `Editar categoria ${cat.nome}`, icone: Pencil, onClick: () => onAcao({ type: 'edit-cat', data: { id: cat.id, nome: cat.nome } }) },
                            { rotulo: `Excluir categoria ${cat.nome}`, icone: Trash2, perigo: true, onClick: () => onAcao({ type: 'delete-cat', data: { id: cat.id, nome: cat.nome } }) },
                          ]}
                        />
                      </div>

                      {catAberta && (
                        <ul id={painelCat} className="mt-1 mb-2 ml-[1.1rem] border-l border-border pl-4">
                          {subs.length === 0 ? (
                            <ClassesVazio>Nenhuma subcategoria. Use + para adicionar.</ClassesVazio>
                          ) : subs.map((sub) => (
                            <li key={sub.id} className="flex items-center gap-3 pl-2">
                              <Tag className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                              <span className="min-w-0 flex-1 truncate text-sm">{sub.nome}</span>
                              <ClassesAcoesNo
                                acoes={[
                                  { rotulo: `Editar subcategoria ${sub.nome}`, icone: Pencil, onClick: () => onAcao({ type: 'edit-sub', data: { id: sub.id, nome: sub.nome } }) },
                                  { rotulo: `Excluir subcategoria ${sub.nome}`, icone: Trash2, perigo: true, onClick: () => onAcao({ type: 'delete-sub', data: { id: sub.id, nome: sub.nome } }) },
                                ]}
                              />
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
