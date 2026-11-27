import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { ToastProvider, useRoute, Header, StateScreen, useDocTitle } from './ui';
import { Booth } from './booth/Booth';
import { Reviews } from './reviews/Reviews';
import { MOCK } from './api';

function NotFound() {
  useDocTitle('Not found · ChainCut');
  return (
    <div className="app">
      <Header right={<span className="tag">ChainCut</span>} />
      <StateScreen kind="notfound" title="Page not" em="found" text="This link does not lead anywhere. Check it with whoever sent it to you." />
    </div>
  );
}

function Router() {
  const path = useRoute();
  const b = /^\/b\/([^/]+)\/?$/.exec(path);
  if (b) return <Booth key={b[1]} slug={decodeURIComponent(b[1])} />;
  const r = /^\/r\/([^/]+)\/?$/.exec(path);
  if (r) return <Reviews key={r[1]} handle={decodeURIComponent(r[1])} />;
  return <NotFound />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      {MOCK && <div style={{ position: 'fixed', top: 0, right: 0, zIndex: 100, font: '600 10px/1 Inter,sans-serif', background: '#0b0b0b', color: '#fff', padding: '4px 8px', borderRadius: '0 0 0 8px', opacity: 0.7, pointerEvents: 'none' }}>MOCK</div>}
      <Router />
    </ToastProvider>
  </StrictMode>,
);
