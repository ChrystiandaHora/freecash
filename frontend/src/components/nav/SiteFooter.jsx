/**
 * Rodapé da aplicação autenticada: uma linha com o copyright.
 *
 * Já exibiu o mapa do site com todas as telas, repetindo o que a barra mostra. Com a
 * barra atual — links diretos, painel "Mais" agrupado por tarefa e busca rápida
 * (⌘K) — o mapa virou redundância que empurrava o conteúdo útil para cima; todas as
 * telas continuam alcançáveis pela barra.
 *
 * Fica só nas telas autenticadas: o Login não tem rodapé.
 *
 * @returns {React.JSX.Element} O rodapé com o aviso de copyright.
 */
export default function SiteFooter() {
  return (
    // Único `contentinfo` da página, então não leva `aria-label`
    <footer className="mt-8 border-t border-border/60 px-4 py-5 text-center text-xs text-muted-foreground sm:px-6 xl:px-8">
      © {new Date().getFullYear()} FreeCash. Todos os direitos reservados.
    </footer>
  );
}
