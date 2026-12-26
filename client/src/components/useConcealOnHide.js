import { useEffect } from 'react';
import { flushSync } from 'react-dom';

const concealEvent = 'avalon:conceal-private-content';

export function concealPrivateContent() {
  window.dispatchEvent(new Event(concealEvent));
}

export function useConcealOnHide(conceal) {
  useEffect(() => {
    // Commit before Chrome freezes the document.
    const hide = () => flushSync(conceal);
    const onVisibility = () => {
      if (document.hidden) hide();
    };
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('freeze', hide);
    window.addEventListener('pagehide', hide);
    window.addEventListener(concealEvent, conceal);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('freeze', hide);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener(concealEvent, conceal);
    };
  }, [conceal]);
}
