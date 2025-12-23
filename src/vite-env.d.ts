/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_RPC_URL: string;
  readonly VITE_NETWORK_PASSPHRASE: string;
  readonly VITE_ACCOUNT_WASM_HASH: string;
  readonly VITE_WEBAUTHN_VERIFIER: string;
  readonly VITE_NATIVE_TOKEN: string;
  readonly VITE_DEFINDEX_API_URL: string;
  readonly VITE_DEFINDEX_VAULT: string;
  readonly VITE_SPONSOR_SECRET: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
