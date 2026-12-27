import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { DraggableLogoLab } from './components/DraggableLogoLab';

function isLogoLabActive(): boolean {
  return (
    window.location.hash === '#logo-lab' ||
    new URLSearchParams(window.location.search).get('lab') === 'logo'
  );
}

function Root() {
  const [showLab, setShowLab] = useState(isLogoLabActive);

  useEffect(() => {
    const sync = () => setShowLab(isLogoLabActive());
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);

  if (showLab) {
    return (
      <DraggableLogoLab
        onBackToCar={() => {
          window.history.pushState(null, '', window.location.pathname);
          setShowLab(false);
        }}
      />
    );
  }

  return <App />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>
);
