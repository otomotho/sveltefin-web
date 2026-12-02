import { fireEvent, render } from '@testing-library/svelte';
import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { tick } from 'svelte';

import Empty from '#lib/ui/states/Empty.svelte';
import ErrorState from '#lib/ui/states/ErrorState.svelte';
import Loading from '#lib/ui/states/Loading.svelte';
import UpdateBanner from '#lib/ui/states/UpdateBanner.svelte';
import OfflineBannerHarness from '../fixtures/OfflineBannerHarness.svelte';

afterEach(() => {
	document.body.innerHTML = '';
});

describe('Loading — squelette à la géométrie du contenu', () => {
	it('annonce le chargement et masque le squelette aux lecteurs d’écran', () => {
		const view = render(Loading, { props: {} });

		const status = view.getByRole('status');
		expect(status).toHaveAccessibleName('Chargement…');
		expect(status).toHaveAttribute('aria-busy', 'true');
		expect(view.container.querySelector('.skeleton-text')).toHaveAttribute('aria-hidden', 'true');
	});

	it('accepte un libellé explicite et rend les lignes demandées', () => {
		const view = render(Loading, {
			props: { label: 'Chargement des films', variant: 'text', rows: 5 }
		});

		expect(view.getByRole('status')).toHaveAccessibleName('Chargement des films');
		expect(view.container.querySelectorAll('[data-skeleton="line"]')).toHaveLength(6);
	});

	it('rend la géométrie des cartes pour une grille', () => {
		const view = render(Loading, { props: { variant: 'cards', cards: 6 } });

		expect(view.container.querySelectorAll('[data-skeleton="card"]')).toHaveLength(6);
		expect(view.container.querySelector('[data-skeleton="card"] .line-title')).not.toBeNull();
	});

	it('rend la géométrie d’une fiche détail', () => {
		const view = render(Loading, { props: { variant: 'detail', rows: 4 } });

		expect(view.container.querySelector('[data-skeleton="poster"]')).not.toBeNull();
		expect(view.container.querySelectorAll('[data-skeleton="line"]')).toHaveLength(5);
	});
});

describe('Empty — titre, explication, action', () => {
	it('affiche un titre, une explication et une action bouton', async () => {
		let calls = 0;
		const view = render(Empty, {
			props: {
				title: 'Aucun film',
				description: 'Votre médiathèque ne contient encore aucun film.',
				actionLabel: 'Parcourir les films',
				onAction: () => {
					calls += 1;
				}
			}
		});

		expect(view.getByRole('heading', { level: 2, name: 'Aucun film' })).toBeInTheDocument();
		expect(view.getByText('Votre médiathèque ne contient encore aucun film.')).toBeInTheDocument();

		await fireEvent.click(view.getByRole('button', { name: 'Parcourir les films' }));
		expect(calls).toBe(1);
	});

	it('rend un lien quand une destination est fournie', () => {
		const view = render(Empty, {
			props: {
				title: 'Aucun film',
				actionLabel: 'Retour à l’accueil',
				actionHref: '#/home'
			}
		});

		expect(view.getByRole('link', { name: 'Retour à l’accueil' })).toHaveAttribute(
			'href',
			'#/home'
		);
		expect(view.queryByRole('button')).not.toBeInTheDocument();
	});

	it('respecte le niveau de titre demandé', () => {
		const view = render(Empty, { props: { title: 'Vide', headingLevel: 1 } });

		expect(view.getByRole('heading', { level: 1, name: 'Vide' })).toBeInTheDocument();
	});
});

describe('ErrorState — message et reprise', () => {
	it('affiche le titre, le message réseau et un bouton de reprise', async () => {
		let retries = 0;
		const view = render(ErrorState, {
			props: {
				error: { kind: 'network' },
				onRetry: () => {
					retries += 1;
				}
			}
		});

		expect(view.getByRole('alert')).toBeInTheDocument();
		expect(view.getByRole('heading', { level: 1, name: 'Une erreur est survenue' })).toBeInTheDocument();
		expect(
			view.getByText('Le serveur est injoignable. Vérifiez votre connexion puis réessayez.')
		).toBeInTheDocument();

		await fireEvent.click(view.getByRole('button', { name: 'Réessayer' }));
		expect(retries).toBe(1);
	});

	it('mappe chaque catégorie d’erreur API sur un message dédié', () => {
		const cases: Array<[string, string]> = [
			['network', 'Le serveur est injoignable. Vérifiez votre connexion puis réessayez.'],
			['timeout', 'Le serveur met trop de temps à répondre.'],
			['server', 'Le serveur a signalé une erreur.'],
			['unauthorized', 'Votre session n’est plus autorisée. Reconnectez-vous.'],
			['notFound', 'Le contenu demandé n’existe pas.']
		];

		for (const [kind, message] of cases) {
			const view = render(ErrorState, { props: { error: { kind } } });
			expect(view.getByText(message)).toBeInTheDocument();
			view.unmount();
		}
	});

	it('ne divulgue ni le message brut ni le détail console d’une erreur', () => {
		const consoleError = spyOn(console, 'error').mockImplementation(() => {});
		const view = render(ErrorState, {
			props: { error: new Error('Authorization: Bearer SECRET-TOKEN') }
		});

		expect(view.getByText('Le contenu n’a pas pu être chargé.')).toBeInTheDocument();
		expect(view.container.textContent).not.toContain('SECRET-TOKEN');
		expect(view.container.textContent).not.toContain('Authorization');
		expect(consoleError).not.toHaveBeenCalled();

		consoleError.mockRestore();
	});

	it('accepte un message déjà traduit par l’appelant', () => {
		const view = render(ErrorState, {
			props: { message: 'La bibliothèque est momentanément indisponible.' }
		});

		expect(view.getByText('La bibliothèque est momentanément indisponible.')).toBeInTheDocument();
	});
});

describe('UpdateBanner — mise à jour proposée', () => {
	it('ne rend rien sans mise à jour disponible', () => {
		const view = render(UpdateBanner, {
			props: { available: false, onUpdate: () => {}, onDismiss: () => {} }
		});

		expect(view.queryByRole('status')).not.toBeInTheDocument();
	});

	it('propose de recharger ou de reporter, sans forcer', async () => {
		let updates = 0;
		let dismissals = 0;
		const view = render(UpdateBanner, {
			props: {
				available: true,
				onUpdate: () => {
					updates += 1;
				},
				onDismiss: () => {
					dismissals += 1;
				}
			}
		});

		const status = view.getByRole('status');
		expect(status).toHaveTextContent('Une mise à jour est disponible');
		expect(status).toHaveAttribute('aria-live', 'polite');

		await fireEvent.click(view.getByRole('button', { name: 'Recharger' }));
		await fireEvent.click(view.getByRole('button', { name: 'Plus tard' }));

		expect(updates).toBe(1);
		expect(dismissals).toBe(1);
	});
});

describe('OfflineBanner — non bloquant et réapparaissant', () => {
	it('apparaît hors ligne, disparaît en ligne et revient à la coupure suivante', async () => {
		const view = render(OfflineBannerHarness, {});

		const toggle = view.getByRole('button', { name: 'Basculer la connexion' });
		expect(view.queryByTestId('offline-banner')).not.toBeInTheDocument();

		await fireEvent.click(toggle);
		await tick();

		const banner = view.getByTestId('offline-banner');
		expect(banner).toHaveAttribute('role', 'status');
		expect(banner).toHaveAttribute('aria-live', 'polite');
		expect(banner).toHaveTextContent('Vous êtes hors ligne');
		// Non bloquant : la page reste lisible et interactive sous le bandeau.
		expect(view.getByTestId('page-header')).toBeVisible();
		expect(view.getByTestId('page-content')).toBeVisible();

		await fireEvent.click(toggle);
		await tick();
		expect(view.queryByTestId('offline-banner')).not.toBeInTheDocument();

		await fireEvent.click(toggle);
		await tick();
		expect(view.getByTestId('offline-banner')).toBeInTheDocument();
	});
});
