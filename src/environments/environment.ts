/**
 * Development Environment Configuration
 *
 * Transport and bootstrap settings for development mode.
 */

import { TEnvironment } from "@/app/shared/types/environment.type";
import { qaCatalog } from './qa-preview';

export const environment: TEnvironment = {
  production: false,
  development: true,
  qaPreview: {
    ...qaCatalog, mode: 'local',
    origin: 'http://127.0.0.1:4331',
    portal: 'http://127.0.0.1:4330/report',
  },
  apiUrl: 'https://test.zoolandingpage.com.mx',
  apiProxyUrl: 'https://11zpm6wug2.execute-api.us-east-1.amazonaws.com/Prod',
  apiProxyTestUrl: 'https://11zpm6wug2.execute-api.us-east-1.amazonaws.com/Prod',
  configApiUrl: 'https://api.zoolandingpage.com.mx',
  configApiRuntimeFallbackUrl: 'https://jaay9p8gv5.execute-api.us-east-1.amazonaws.com/Prod',
  configApiServerFallbackUrl: 'https://jaay9p8gv5.execute-api.us-east-1.amazonaws.com/Prod',
  drafts: {
    enabled: true,
    basePath: 'drafts',
  }
} as const;
