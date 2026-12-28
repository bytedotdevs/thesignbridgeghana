/// <reference types="vite/client" />

/** Where the camera's files are and how big they are. Set in vite.config.ts. */
declare const __DETECTOR__: {
  base: string;
  sizes: Record<string, { size: number; transfer: number }>;
};
