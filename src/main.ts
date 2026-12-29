import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

// Tras un nuevo despliegue, una pestaña/PWA con index antiguo puede pedir chunks que ya no existen
// (Cloudflare devuelve index.html en su lugar) y la pantalla queda en blanco: recargamos una sola vez.
const RELOAD_FLAG = 'sf_chunk_reload_at';

function isChunkLoadFailure(message: string): boolean {
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unexpected token '<'|ChunkLoadError/i.test(
    message
  );
}

function reloadOnceForFreshBundle(): void {
  const last = Number(sessionStorage.getItem(RELOAD_FLAG) || '0');
  if (Date.now() - last < 30_000) {
    return;
  }
  sessionStorage.setItem(RELOAD_FLAG, String(Date.now()));
  window.location.reload();
}

window.addEventListener('error', (ev) => {
  if (isChunkLoadFailure(ev.message || '')) {
    reloadOnceForFreshBundle();
  }
});
window.addEventListener('unhandledrejection', (ev) => {
  const reason = ev.reason as { message?: string } | string | undefined;
  const msg = typeof reason === 'string' ? reason : reason?.message || '';
  if (isChunkLoadFailure(msg)) {
    reloadOnceForFreshBundle();
  }
});

bootstrapApplication(App, appConfig).catch((err) => {
  console.error(err);
  if (isChunkLoadFailure(String(err?.message || err))) {
    reloadOnceForFreshBundle();
  }
});
