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
			'.e2e-site/'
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
		// Un seul point d'entrée HTTP : `src/lib/api/`. AILLEURS, le SDK et `fetch`
		// sont interdits pour que timeout, retry, erreurs et trace restent centralisés.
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
						}
					],
					patterns: [
						{
							group: ['@jellyfin/sdk/*'],
							message: 'Passe par `$lib/api` : seul `src/lib/api/` peut importer le SDK.'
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
		// Navigation du shell : liens hash du routeur #3, pas de route SvelteKit à résoudre.
		files: ['src/lib/layout/**/*.svelte'],
		rules: {
			'svelte/no-navigation-without-resolve': 'off'
		}
	}
);
