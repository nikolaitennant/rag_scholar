import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';

const phoneLayout = '(max-width: 767px), (pointer: coarse) and (orientation: landscape) and (max-height: 500px) and (max-width: 1000px)';

export function usePhoneLayout() {
  const [isPhone, setIsPhone] = useState(() => window.matchMedia(phoneLayout).matches);

  useEffect(() => {
    const media = window.matchMedia(phoneLayout);
    const update = () => setIsPhone(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!isPhone || !viewport || Capacitor.isNativePlatform()) return;
    const root = document.documentElement;
    const update = () => {
      // A pinch should magnify the page, without changing the layout beneath it.
      if (Math.abs(viewport.scale - 1) > 0.05) return;
      root.style.setProperty('--study-viewport-height', viewport.height + 'px');
      root.style.setProperty('--study-viewport-top', viewport.offsetTop + 'px');
      root.toggleAttribute('data-study-keyboard', window.innerHeight - viewport.height > 100);
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      root.style.removeProperty('--study-viewport-height');
      root.style.removeProperty('--study-viewport-top');
      root.removeAttribute('data-study-keyboard');
    };
  }, [isPhone]);

  return isPhone;
}

