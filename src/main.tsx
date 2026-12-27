import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { DraggableLogoLab } from './components/DraggableLogoLab';
import { LineIllustrationStudio } from './components/LineIllustrationStudio';

type ActiveRoute = 'car' | 'logo-lab' | 'line-studio';

function getActiveRoute(): ActiveRoute {
  const hash = window.location.hash;
  const labParam = new URLSearchParams(window.location.search).get('lab');
  if (hash === '#logo-lab' || labParam === 'logo') return 'logo-lab';
  if (hash === '#line-studio' || labParam === 'lines') return 'line-studio';
  return 'car';
}

function Root() {
  const [route, setRoute] = useState<ActiveRoute>(getActiveRoute);

  useEffect(() => {
    const sync = () => setRoute(getActiveRoute());
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);

  const goTo = (next: ActiveRoute) => {
    if (next === 'car') {
      window.history.pushState(null, '', window.location.pathname);
    } else if (next === 'logo-lab') {
      window.history.pushState(null, '', `${window.location.pathname}#logo-lab`);
    } else {
      window.history.pushState(null, '', `${window.location.pathname}#line-studio`);
    }
    setRoute(next);
  };

  if (route === 'logo-lab') {
    return <DraggableLogoLab onBackToCar={() => goTo('car')} />;
  }

  if (route === 'line-studio') {
    return (
      <LineIllustrationStudio
        onBackToCar={() => goTo('car')}
        onOpenLogoLab={() => goTo('logo-lab')}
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
