import type { TQaPreview } from '@/app/shared/types/environment.type';

// Public catalog identifiers are hints, never authorization.
export const qaCatalog: Pick<TQaPreview, 'domain' | 'project' | 'pages'> = {
  domain: 'zooberiahsystems.com',
  project: 'zooberiah',
  pages: [
    {
      path: '/', pageId: 'default', alias: 'home', label: 'Inicio',
      targets: [
        { id: 'heroTitle', label: 'Título principal', type: 'text' },
        { id: 'heroPrimaryAction', label: 'Explorar consultoría B2B', type: 'link' },
        { id: 'heroSecondaryAction', label: 'Probar un pedido', type: 'link' },
      ],
    },
    {
      path: '/sitios-web', pageId: 'sitios-web', alias: 'sites', label: 'Sitios web',
      targets: [
        { id: 'landingFilters', label: 'Formulario de filtros', type: 'interaction-scope' },
        { id: 'landingApply', label: 'Buscar', type: 'button' },
        { id: 'landingReset', label: 'Restablecer', type: 'button' },
      ],
    },
  ],
};
