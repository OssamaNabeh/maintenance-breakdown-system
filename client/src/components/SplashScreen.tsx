import React, { useEffect, useState } from 'react';
import { Layers } from 'lucide-react';
import { useApp } from '../app/AppContext';

export function SplashScreen() {
  const { tr } = useApp();
  const [visible, setVisible] = useState<boolean>(() => !sessionStorage.getItem('maint_intro_shown'));
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const t1 = setTimeout(() => setFading(true), 1400);
    const t2 = setTimeout(() => {
      sessionStorage.setItem('maint_intro_shown', '1');
      setVisible(false);
    }, 1850);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div className={`splash-screen ${fading ? 'fading' : ''}`} role="status" aria-label="Loading">
      <div className="splash-card">
        <div className="splash-mark">
          <Layers size={26} strokeWidth={2} />
        </div>
        <div className="splash-title">{tr('appName')}</div>
        <div className="splash-divider" />
        <div className="splash-credit">
          <span>Developed by</span>
          <strong>Eng.Osama Nabih</strong>
        </div>
      </div>
    </div>
  );
}
