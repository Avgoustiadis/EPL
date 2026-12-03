import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { init } from './engine/store';
import { startSync } from './engine/sync';
import './index.css';

registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

void init().then(startSync);

// follow the system theme live when set to "system"
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  try {
    if ((localStorage.getItem('qat_theme') ?? 'system') === 'system')
      document.documentElement.classList.toggle('dark', matchMedia('(prefers-color-scheme: dark)').matches);
  } catch {
    /* ignore */
  }
});
