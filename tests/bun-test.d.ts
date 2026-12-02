import type { TestingLibraryMatchers } from '@testing-library/jest-dom/matchers';

// Les matchers jest-dom sont étendus à l'exécution dans tests/bun-preload.ts.
// Bun documente cette augmentation de l'interface Matchers pour les matchers custom.
declare module 'bun:test' {
	// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- augmentation déclarative, aucun membre propre
	interface Matchers<T = unknown> extends TestingLibraryMatchers<unknown, T> {}
}
