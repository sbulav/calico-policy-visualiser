import { useEffect, useRef } from 'react';

import header from '../../generated/profile/header.js';

export default function DeploymentHeader() {
  const slot = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = slot.current;
    if (!element || !header) return;
    try {
      const cleanup = header.mountHeader(element);
      return () => {
        try {
          cleanup();
        } catch (error) {
          console.warn('Cannot clean up deployment header', error);
        }
        element.replaceChildren();
      };
    } catch (error) {
      element.replaceChildren();
      console.warn('Cannot mount deployment header', error);
    }
  }, []);

  return header ? <div ref={slot} data-deployment-header="" className="empty:hidden" /> : null;
}
