import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

const BASE = 'https://erp.softv.cloud';

// Public pages only; the app (dashboard) and /pagar (token links) stay out.
export default function sitemap(): MetadataRoute.Sitemap {
  return ['', '/register', '/login', '/termos', '/privacidade'].map((path) => ({ url: `${BASE}${path}` }));
}
