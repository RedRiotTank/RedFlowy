import { useEffect } from 'react';
import { Helmet } from 'react-helmet';

import { ViewIcon } from '@/application/types';

function ViewHelmet({ name }: { name?: string; icon?: ViewIcon }) {
  useEffect(() => {
    const ensureFavicon = () => {
      let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement | null;

      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }

      if (link.getAttribute('href') !== '/appflowy.ico') {
        link.type = 'image/x-icon';
        link.href = '/appflowy.ico';
      }
    };

    ensureFavicon();
  }, []);

  const url = window.location.href;

  useEffect(() => {
    const setCanonical = () => {
      let link = document.querySelector("link[rel*='canonical']") as HTMLLinkElement;

      if (link) {
        document.getElementsByTagName('head')[0].removeChild(link);
      }

      let ogLink = document.querySelector("link[rel*='og:url']") as HTMLLinkElement;

      if (ogLink) {
        document.getElementsByTagName('head')[0].removeChild(ogLink);
      }

      link = document.createElement('link');

      link.rel = 'canonical';
      link.href = url;
      document.getElementsByTagName('head')[0].appendChild(link);

      ogLink = document.createElement('link');
      ogLink.rel = 'og:url';
      ogLink.href = url;
      document.getElementsByTagName('head')[0].appendChild(ogLink);
    };

    setCanonical();
  }, [url]);

  if (!name) return null;
  return (
    <Helmet>
      <title>{name} | RedFlowy</title>
    </Helmet>
  );
}

export default ViewHelmet;
