import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import App from "@/app/App";
import { CurrentUserProvider } from "@/contexts/CurrentUserContext";
import { ThemeProvider } from '@/contexts/ThemeContext';
import { PageLoadingProvider } from '@/contexts/PageLoadingContext';
import { AcessibilidadeProvider } from '@/contexts/AcessibilidadeContext';
import "@/styles/index.css";

// Alertas de erro (Sentry) só com VITE_SENTRY_DSN no build; o SDK vem num chunk à parte.
const sentryDsn = (import.meta.env.VITE_SENTRY_DSN as string | undefined)?.trim();
if (sentryDsn) {
  void import('@/lib/monitoring').then(({ initMonitoring }) => initMonitoring(sentryDsn)).catch(() => undefined);
}

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Elemento #root nao encontrado no HTML.");

const router = createBrowserRouter([{ path: '*', element: <App /> }]);

createRoot(rootElement).render(
  <CurrentUserProvider>
    <ThemeProvider>
      <AcessibilidadeProvider>
        <PageLoadingProvider>
          <RouterProvider router={router} />
        </PageLoadingProvider>
      </AcessibilidadeProvider>
    </ThemeProvider>
  </CurrentUserProvider>
);
