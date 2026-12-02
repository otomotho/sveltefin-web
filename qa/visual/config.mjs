// Shared constants for the visual gate.
//
// The renderer runs inside a pinned Playwright Docker image so a capture made
// on the QA host (linux/amd64) and in CI (linux/amd64) are produced by the
// same Chromium build with the same font stack. That is what makes a
// committed baseline meaningful: no `{platform}` suffix, no font noise.

import { fileURLToPath } from 'node:url';

export const VISUAL_IMAGE =
	'mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5';

export const VIEWPORTS = {
	mobile: { width: 390, height: 844 },
	desktop: { width: 1440, height: 900 },
	tv: { width: 1920, height: 1080 }
};

// Explicit, documented comparison tolerance.
//
// `channelThreshold` ignores a per-channel delta up to 12/255 (3.4 %): it
// absorbs the last bit of PNG/AA quantization without hiding a layout change.
// A view fails when more than `maxDiffRatio` of its pixels differ, with a
// floor of `maxDiffPixels` so a 1-pixel border change is never lost.
export const DIFF = {
	channelThreshold: 12,
	maxDiffRatio: 0.0005,
	maxDiffPixels: 4
};

export const PATHS = {
	visual: fileURLToPath(new URL('.', import.meta.url)),
	root: fileURLToPath(new URL('../..', import.meta.url)),
	baselines: fileURLToPath(new URL('./baselines', import.meta.url)),
	artifacts: fileURLToPath(new URL('./artifacts', import.meta.url)),
	report: fileURLToPath(new URL('./report', import.meta.url))
};
