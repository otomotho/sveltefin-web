// Shared constants for the dual-run parity harness.
//
// The reference commit is read from `version.json` (source unique) : a harness
// that hard-codes it drifts at the first bump. The image tags, viewports and
// artifact layout stay here.

import { pinnedReference } from '../../../scripts/reference.mjs';

const reference = pinnedReference();

export const REFERENCE = {
	repository: 'https://github.com/jellyfin/jellyfin-web.git',
	commit: reference.commit,
	short: reference.shortCommit
};

export const IMAGES = {
	reference: `sveltefin-parity-reference:${REFERENCE.short}`,
	// Same nginx as the reference image's runtime, pinned by digest.
	nginx:
		'nginx:1.29-alpine@sha256:5616878291a2eed594aee8db4dade5878cf7edcb475e59193904b198d9b830de',
	// Exact references from qa/docker-compose.qa.yml (tag + digest).
	jellyfin:
		'jellyfin/jellyfin:12.4.20261026-211555@sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771',
	ffmpeg:
		'linuxserver/ffmpeg:9.0.2@sha256:6570e68912d840b3923fc9e9e396af4b88199a19dad44b53ff117d80a90babf5'
};

export const VIEWPORTS = [
	{ name: 'desktop-1440x900', width: 1440, height: 900 },
	{ name: 'mobile-390x844', width: 390, height: 844 }
];

export const PATHS = {
	/** Harness source directory (absolute). */
	parity: new URL('..', import.meta.url).pathname,
	/** Repository root (absolute). */
	root: new URL('../../..', import.meta.url).pathname,
	ids: new URL('../../ids.json', import.meta.url).pathname,
	artifacts: new URL('../artifacts', import.meta.url).pathname
};

/** Browser-side request origin allowlist: only the two client origins. */
export const CLIENT_IDS = ['reference', 'sveltefin'];

export const CLIENT_LABELS = {
	reference: 'jellyfin-web (référence)',
	sveltefin: 'Sveltefin (build)'
};
