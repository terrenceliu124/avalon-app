import { useEffect } from 'react';
import { flushSync } from 'react-dom';

// Commit before Chrome freezes the document. Do not hide on a mere loss of focus.
export function useConcealOnHide(conceal) {
  useEffect(() => {
    const hide = () => flushSync(conceal);
    const onVisibility = () => {
      if (document.hidden) hide();
    };
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('freeze', hide);
    window.addEventListener('pagehide', hide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('freeze', hide);
      window.removeEventListener('pagehide', hide);
    };
  }, [conceal]);
}
