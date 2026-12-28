import type { TEnvironment } from '@/app/shared/types/environment.type';
import { environment as production } from './environment.prod';
import { qaCatalog } from './qa-preview';

// The hosted preview uses the normal optimized SSR runtime and API-backed drafts.
export const environment: TEnvironment = {
  ...production,
  qaPreview: {
    ...qaCatalog, mode: 'testing',
    origin: 'https://test.zoolandingpage.com.mx',
    portal: 'https://qa-test.zooberiahsystems.com/report',
  },
};
