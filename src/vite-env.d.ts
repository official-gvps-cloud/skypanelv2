/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string
}

interface AppRuntimeConfig {
  CLIENT_URL?: string
  PUBLIC_ORIGIN?: string
}

interface Window {
  __APP_RUNTIME_CONFIG__?: AppRuntimeConfig
}
