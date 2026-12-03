import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';

export default ts.config(
	{
		ignores: [
			'build/',
			'.svelte-kit/',
			'node_modules/',
			'.cache/',
			'scripts/parity-fixtures/',
			'bench/',
			'playwright-report/',
			'test-results/',
			'blob-report/',
			'.e2e-site/',
			'tests/fixtures/media/'
		]
	},
	js.configs.recommended,
	...ts.configs.recommended,
	...svelte.configs.recommended,
	prettier,
	...svelte.configs.prettier,
	{
		languageOptions: {
			globals: {
				...globals.browser,
				...globals.node
			}
		}
	},
	{
		files: ['**/*.svelte'],
		languageOptions: {
			parserOptions: {
				parser: ts.parser
			}
		}
	},
	{
		files: ['**/*.svelte.ts', '**/*.svelte.js'],
		languageOptions: {
			parser: ts.parser
		}
	},
	{
		// Un seul point d'entrée HTTP : `src/lib/api/`. AILLEURS, le SDK, `fetch`
		// et `axios` sont interdits pour que timeout, retry, erreurs et trace
		// restent centralisés (y compris pour les assets locaux comme config.json).
		files: [
			'src/**/*.ts',
			'src/**/*.js',
			'src/**/*.svelte',
			'src/**/*.svelte.ts',
			'src/**/*.svelte.js'
		],
		ignores: ['src/lib/api/**'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					paths: [
						{
							name: '@jellyfin/sdk',
							message: 'Passe par `$lib/api` : seul `src/lib/api/` peut importer le SDK.'
						},
						{
							name: 'axios',
							message:
								'Passe par `$lib/api` : aucun client HTTP direct (`axios`) hors de `src/lib/api/`.'
						}
					],
					patterns: [
						{
							group: ['@jellyfin/sdk/*'],
							message: 'Passe par `$lib/api` : seul `src/lib/api/` peut importer le SDK.'
						},
						{
							group: ['axios/*'],
							message:
								'Passe par `$lib/api` : aucun client HTTP direct (`axios`) hors de `src/lib/api/`.'
						}
					]
				}
			],
			'no-restricted-globals': [
				'error',
				{
					name: 'fetch',
					message: 'Passe par `$lib/api` : aucun `fetch` brut hors de `src/lib/api/`.'
				}
			],
			'no-restricted-properties': [
				'error',
				{
					object: 'window',
					property: 'fetch',
					message: 'Passe par `$lib/api` : aucun `fetch` brut hors de `src/lib/api/`.'
				},
				{
					object: 'globalThis',
					property: 'fetch',
					message: 'Passe par `$lib/api` : aucun `fetch` brut hors de `src/lib/api/`.'
				}
			]
		}
	},
	{
		// Aucune couleur en dur dans les composants : tout passe par les tokens et les
		// feuilles `src/themes/*.css`. Le test `theme-catalog` couvre le CSS des Svelte.
		files: ['src/**/*.ts', 'src/**/*.js', 'src/**/*.svelte'],
		ignores: [
			'src/themes/**',
			'src/lib/theme/themes.ts',
			'src/lib/theme/contrast.ts'
		],
		rules: {
			'no-restricted-syntax': [
				'error',
				{
					selector: 'Literal[value=/^#(?:[0-9a-fA-F]{3,8})$/]',
					message: 'Couleur en dur interdite : utilise un token de thème.'
				},
				{
					selector: 'Literal[value=/^(?:rgb|rgba|hsl|hsla)\\(/]',
					message: 'Couleur en dur interdite : utilise un token de thème.'
				}
			]
		}
	},
	{
		// Navigation du shell : liens hash du routeur #3, pas de route SvelteKit à résoudre.
		files: ['src/lib/layout/**/*.svelte'],
		rules: {
			'svelte/no-navigation-without-resolve': 'off'
		}
	}
);
