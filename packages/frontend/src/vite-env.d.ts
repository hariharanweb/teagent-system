/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string;
  /** Lambda Function URLs for the slow endpoints; unset in local dev. */
  readonly VITE_EXTRACT_URL?: string;
  readonly VITE_TRANSLATE_URL?: string;
  readonly VITE_NARRATE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
