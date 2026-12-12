import { describe, expect, it, mock } from 'bun:test';
import { fireEvent, render } from '@testing-library/svelte';

import DetailsTracks from '../../src/lib/details/DetailsTracks.svelte';

const audio = [
	{
		Index: 1,
		Type: 'Audio' as const,
		Codec: 'eac3',
		Language: 'fre',
		DisplayTitle: 'Français VFF · EAC3 5.1',
		IsDefault: true
	},
	{
		Index: 2,
		Type: 'Audio' as const,
		Codec: 'eac3',
		Language: 'eng',
		DisplayTitle: 'English · EAC3 5.1'
	}
];

const subtitles = [
	{ Index: 3, Type: 'Subtitle' as const, Codec: 'subrip', Language: 'fre', DisplayTitle: 'Français' },
	{ Index: 4, Type: 'Subtitle' as const, Codec: 'subrip', Language: 'eng', DisplayTitle: 'English' }
];

describe('sélection des pistes de la fiche', () => {
	it('propose un sélecteur audio avec la piste retenue', async () => {
		const view = render(DetailsTracks, { audio, subtitles, audioIndex: 2 });

		const select = (await view.findByTestId('details-audio-select')) as HTMLSelectElement;
		expect(select.value).toBe('2');
		expect([...select.options].map((option) => option.textContent)).toEqual([
			'Français VFF · EAC3 5.1',
			'English · EAC3 5.1'
		]);
	});

	it('remonte l’index audio choisi', async () => {
		const onSelectAudio = mock<(_index: number | null) => void>(() => undefined);
		const view = render(DetailsTracks, { audio, subtitles, audioIndex: 1, onSelectAudio });

		const select = (await view.findByTestId('details-audio-select')) as HTMLSelectElement;
		await fireEvent.change(select, { target: { value: '2' } });

		expect(onSelectAudio).toHaveBeenCalledWith(2);
	});

	it('propose « Désactivés » pour les sous-titres et remonte -1', async () => {
		const onSelectSubtitle = mock<(_index: number | null) => void>(() => undefined);
		const view = render(DetailsTracks, {
			audio,
			subtitles,
			subtitleIndex: 3,
			onSelectSubtitle
		});

		const select = (await view.findByTestId('details-subtitle-select')) as HTMLSelectElement;
		expect(select.value).toBe('3');
		await fireEvent.change(select, { target: { value: '-1' } });

		expect(onSelectSubtitle).toHaveBeenCalledWith(-1);
	});
});
