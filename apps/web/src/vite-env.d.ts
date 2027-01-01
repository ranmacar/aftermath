/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GOOGLE_TILES_API_KEY?: string;
  readonly VITE_GOOGLE_MAPS_API_KEY?: string;
  readonly VITE_CESIUM_ION_TOKEN?: string;
  /** Comma-separated websocket URLs. Empty uses the three public relays. */
  readonly VITE_SOIL_RELAYS?: string;
  /** `1` is reserved for drawing claims. Unset leaves the map unchanged. */
  readonly VITE_SOIL_NOSTR?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
