import { useEffect } from 'react';

const SITE = 'SignBridge Ghana';

export function usePageTitle(title?: string): void {
  useEffect(() => {
    document.title = title ? `${title} | ${SITE}` : `${SITE} | Ghanaian Sign Language dictionary`;
  }, [title]);
}
