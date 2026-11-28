/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly BASE_URL: string;
  readonly DEV: boolean;
  readonly PROD: boolean;
  readonly MODE: string;
  /** Public URL of the Cloudflare Worker endpoint ending in /parse-product. */
  readonly VITE_PRODUCT_PARSER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
