import * as ExpoCrypto from 'expo-crypto';

type CryptoSubset = {
  getRandomValues?: (array: Uint8Array) => Uint8Array;
  randomUUID?: () => string;
  subtle?: {
    digest?: (algorithm: string, data: Uint8Array) => Promise<ArrayBuffer>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

const existing = globalThis.crypto as unknown as CryptoSubset | undefined;

// The MCP SDK's PKCE helper captures globalThis.crypto at module load and needs
// secure random bytes plus SHA-256. Expo Crypto supplies native implementations;
// install this before importing the MCP client so PKCE works in Hermes as well.
if (!existing?.getRandomValues || !existing.subtle?.digest) {
  const compatible: CryptoSubset = {
    ...existing,
    getRandomValues: (array) => ExpoCrypto.getRandomValues(array),
    randomUUID: existing?.randomUUID?.bind(existing) ?? ExpoCrypto.randomUUID,
    subtle: {
      ...existing?.subtle,
      digest: (algorithm, data) => {
        if (algorithm.toUpperCase() !== 'SHA-256') {
          throw new Error(`Unsupported WebCrypto digest algorithm: ${algorithm}`);
        }
        return ExpoCrypto.digest(ExpoCrypto.CryptoDigestAlgorithm.SHA256, data as unknown as BufferSource);
      },
    },
  };
  Object.defineProperty(globalThis, 'crypto', { configurable: true, writable: true, value: compatible });
}
