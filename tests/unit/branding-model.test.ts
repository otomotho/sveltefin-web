import { describe, expect, it } from 'bun:test';

import {
	isImageFile,
	readBrandingSettings,
	splashscreenUrl,
	toBrandingOptions
} from '#lib/dashboard/branding/model.js';

describe('image de marque — configuration', () => {
	it('normalise une réponse absente ou partielle', () => {
		expect(readBrandingSettings(undefined)).toEqual({
			loginDisclaimer: '',
			customCss: '',
			splashscreenEnabled: false
		});
		expect(readBrandingSettings({ LoginDisclaimer: null, SplashscreenEnabled: true })).toEqual({
			loginDisclaimer: '',
			customCss: '',
			splashscreenEnabled: true
		});
	});

	it('reconstruit le DTO attendu par le serveur', () => {
		expect(
			toBrandingOptions({
				loginDisclaimer: 'Bienvenue',
				customCss: '.x { color: red; }',
				splashscreenEnabled: true
			})
		).toEqual({
			LoginDisclaimer: 'Bienvenue',
			CustomCss: '.x { color: red; }',
			SplashscreenEnabled: true
		});
	});
});

describe('image de marque — URL du splashscreen', () => {
	it('ajoute la version pour éviter une image en cache', () => {
		expect(splashscreenUrl('http://jellyfin.test', 1)).toBe(
			'http://jellyfin.test/Branding/Splashscreen?t=1'
		);
		expect(splashscreenUrl('http://jellyfin.test/', 2)).not.toBe(
			splashscreenUrl('http://jellyfin.test/', 1)
		);
	});
});

describe('image de marque — fichier accepté', () => {
	it('accepte les images et refuse le reste', () => {
		expect(isImageFile({ type: 'image/png' })).toBe(true);
		expect(isImageFile({ type: 'image/webp' })).toBe(true);
		expect(isImageFile({ type: 'application/pdf' })).toBe(false);
		expect(isImageFile({ type: '' })).toBe(false);
	});
});
