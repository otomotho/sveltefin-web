<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type {
		DeinterlaceMethod,
		DownMixStereoAlgorithms,
		EncoderPreset,
		EncodingOptions,
		HardwareAccelerationType,
		HlsAudioSeekStrategy,
		JellyfinApiClient,
		TonemappingAlgorithm,
		TonemappingMode,
		TonemappingRange
	} from '#lib/api/index.js';
	import { resolveActiveClient } from '#lib/dashboard/libraries/active-client.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import {
		availableCodecs,
		HEVC_10BIT_PROFILE,
		HEVC_REXT_12_PROFILE,
		HEVC_REXT_8_10_PROFILE,
		supportsHevcRext,
		supportsHevcVp9TenBit,
		VP9_10BIT_PROFILE
	} from './codecs.js';
	import PlaybackForm from './PlaybackForm.svelte';
	import SettingsCheck from './SettingsCheck.svelte';
	import SettingsField from './SettingsField.svelte';
	import SettingsSelect from './SettingsSelect.svelte';
	import { numberIssueFor, type Translate } from './messages.js';
	import {
		applyEncodingSettings,
		DEINTERLACE_OPTIONS,
		DOWNMIX_ALGORITHM_OPTIONS,
		ENCODING_NUMBER_FIELDS,
		ENCODING_THREAD_COUNTS,
		ENCODER_PRESET_OPTIONS,
		hardwareAccelerationOptions,
		HLS_AUDIO_SEEK_OPTIONS,
		isEncodingFieldVisible,
		isHwaSelected,
		readEncodingSettings,
		TONEMAPPING_ALGORITHM_OPTIONS,
		TONEMAPPING_MODE_OPTIONS,
		TONEMAPPING_RANGE_OPTIONS,
		validateEncodingSettings,
		type EncodingField,
		type EncodingNumberField,
		type EncodingSettings
	} from './settings.js';

	const CONFIG_KEY = 'encoding';

	let {
		client = undefined
	}: {
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const translate: Translate = (key, params) => i18n.t(key, params);
	const resolvedClient = untrack(() => resolveActiveClient(client));

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let saving = $state(false);
	let saved = $state(false);
	let saveError = $state(false);
	let showErrors = $state(false);
	let options = $state.raw<EncodingOptions | null>(null);
	let values = $state<EncodingSettings>(readEncodingSettings({}));

	const issues = $derived(validateEncodingSettings(values));
	const accelType = $derived(values.hardwareAccelerationType);
	const codecs = $derived(availableCodecs(accelType));

	const threadCountOptions = ENCODING_THREAD_COUNTS.map((count) =>
		count === -1
			? { value: count, labelKey: 'Auto' }
			: count === 0
				? { value: count, labelKey: 'OptionMax' }
				: { value: count, label: String(count) }
	);

	function visible(field: EncodingField): boolean {
		return isEncodingFieldVisible(field, accelType);
	}

	function errorFor(field: EncodingNumberField): string | undefined {
		if (!showErrors) return undefined;
		const spec = ENCODING_NUMBER_FIELDS.find((entry) => entry.field === field);

		return numberIssueFor(
			issues.find((issue) => issue.field === field),
			spec?.rule ?? { min: 0 },
			translate
		);
	}

	function update<K extends keyof EncodingSettings>(field: K, value: EncodingSettings[K]): void {
		values = { ...values, [field]: value };
		saved = false;
	}

	function toggleCodec(codec: string, checked: boolean): void {
		const current = values.hardwareDecodingCodecs;
		update(
			'hardwareDecodingCodecs',
			checked ? [...current, codec] : current.filter((entry) => entry !== codec)
		);
	}

	async function load(): Promise<void> {
		if (!resolvedClient) {
			status = 'error';
			return;
		}

		status = 'loading';
		try {
			const loaded = await resolvedClient.getNamedConfiguration<EncodingOptions>(CONFIG_KEY);
			options = loaded;
			values = readEncodingSettings(loaded);
			showErrors = false;
			saved = false;
			saveError = false;
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!resolvedClient || !options) return;

		showErrors = true;
		if (issues.length > 0) return;

		saving = true;
		saved = false;
		saveError = false;

		try {
			const applied = applyEncodingSettings(options, values);
			await resolvedClient.updateNamedConfiguration(CONFIG_KEY, applied);
			options = applied;
			values = readEncodingSettings(applied);
			showErrors = false;
			saved = true;
		} catch {
			saveError = true;
		} finally {
			saving = false;
		}
	}

	onMount(() => {
		void load();
	});
</script>

{#snippet numberField(field: EncodingNumberField)}
	{@const spec = ENCODING_NUMBER_FIELDS.find((entry) => entry.field === field)}
	{#if spec}
		<SettingsField
			id={`encoding-${spec.field}`}
			label={i18n.t(spec.labelKey)}
			help={spec.helpKey ? i18n.t(spec.helpKey) : undefined}
			value={values[spec.field]}
			type="number"
			inputmode={spec.rule.integer ? 'numeric' : 'decimal'}
			min={spec.rule.min}
			max={spec.rule.max}
			step={spec.step}
			disabled={saving}
			error={errorFor(spec.field)}
			onvalue={(value) => update(spec.field, value)}
		/>
	{/if}
{/snippet}

<PlaybackForm
	{status}
	{saved}
	{saving}
	{saveError}
	validationSummary={showErrors && issues.length > 0}
	errorKey="TranscodingLoadError"
	testId="transcoding-form"
	onsubmit={(event) => void save(event)}
	onretry={() => load()}
>
	<div class="pb-group">
		<SettingsSelect
			id="encoding-hardwareAccelerationType"
			label={i18n.t('LabelHardwareAccelerationType')}
			help={i18n.t('LabelHardwareAccelerationTypeHelp')}
			value={values.hardwareAccelerationType}
			options={hardwareAccelerationOptions()}
			disabled={saving}
			onvalue={(value) => update('hardwareAccelerationType', value as HardwareAccelerationType)}
		/>

		{#if visible('vaapiDevice')}
			<SettingsField
				id="encoding-vaapiDevice"
				label={i18n.t('LabelVaapiDevice')}
				help={i18n.t('LabelVaapiDeviceHelp')}
				value={values.vaapiDevice}
				disabled={saving}
				onvalue={(value) => update('vaapiDevice', value)}
			/>
		{/if}

		{#if visible('qsvDevice')}
			<SettingsField
				id="encoding-qsvDevice"
				label={i18n.t('LabelQsvDevice')}
				help={i18n.t('LabelQsvDeviceHelp')}
				value={values.qsvDevice}
				disabled={saving}
				onvalue={(value) => update('qsvDevice', value)}
			/>
		{/if}
	</div>

	{#if accelType !== 'none'}
		<section class="pb-group" aria-labelledby="encoding-decoding">
			<h2 id="encoding-decoding">{i18n.t('LabelEnableHardwareDecodingFor')}</h2>

			{#each codecs as codec (codec.codec)}
				<SettingsCheck
					id={`encoding-codec-${codec.codec}`}
					label={codec.name}
					checked={values.hardwareDecodingCodecs.includes(codec.codec)}
					disabled={saving}
					onchange={(checked) => toggleCodec(codec.codec, checked)}
				/>
			{/each}

			{#if supportsHevcVp9TenBit(accelType)}
				<SettingsCheck
					id="encoding-hevc10"
					label={HEVC_10BIT_PROFILE}
					checked={values.enableDecodingColorDepth10Hevc}
					disabled={saving}
					onchange={(checked) => update('enableDecodingColorDepth10Hevc', checked)}
				/>
				<SettingsCheck
					id="encoding-vp910"
					label={VP9_10BIT_PROFILE}
					checked={values.enableDecodingColorDepth10Vp9}
					disabled={saving}
					onchange={(checked) => update('enableDecodingColorDepth10Vp9', checked)}
				/>
			{/if}

			{#if supportsHevcRext(accelType)}
				<SettingsCheck
					id="encoding-hevcrext8"
					label={HEVC_REXT_8_10_PROFILE}
					checked={values.enableDecodingColorDepth10HevcRext}
					disabled={saving}
					onchange={(checked) => update('enableDecodingColorDepth10HevcRext', checked)}
				/>
				<SettingsCheck
					id="encoding-hevcrext12"
					label={HEVC_REXT_12_PROFILE}
					checked={values.enableDecodingColorDepth12HevcRext}
					disabled={saving}
					onchange={(checked) => update('enableDecodingColorDepth12HevcRext', checked)}
				/>
			{/if}
		</section>
	{/if}

	{#if visible('enableEnhancedNvdecDecoder')}
		<SettingsCheck
			id="encoding-enableEnhancedNvdecDecoder"
			label={i18n.t('EnableEnhancedNvdecDecoder')}
			help={i18n.t('EnableEnhancedNvdecDecoderHelp')}
			checked={values.enableEnhancedNvdecDecoder}
			disabled={saving}
			onchange={(checked) => update('enableEnhancedNvdecDecoder', checked)}
		/>
	{/if}

	{#if visible('preferSystemNativeHwDecoder')}
		<SettingsCheck
			id="encoding-preferSystemNativeHwDecoder"
			label={i18n.t('PreferSystemNativeHwDecoder')}
			checked={values.preferSystemNativeHwDecoder}
			disabled={saving}
			onchange={(checked) => update('preferSystemNativeHwDecoder', checked)}
		/>
	{/if}

	{#if visible('enableHardwareEncoding')}
		<section class="pb-group" aria-labelledby="encoding-hardware-encoding">
			<h2 id="encoding-hardware-encoding">{i18n.t('LabelHardwareEncodingOptions')}</h2>

			<SettingsCheck
				id="encoding-enableHardwareEncoding"
				label={i18n.t('EnableHardwareEncoding')}
				checked={values.enableHardwareEncoding}
				disabled={saving}
				onchange={(checked) => update('enableHardwareEncoding', checked)}
			/>

			{#if accelType === 'qsv' || accelType === 'vaapi'}
				<SettingsCheck
					id="encoding-intelLowPowerH264"
					label={i18n.t('EnableIntelLowPowerH264HwEncoder')}
					checked={values.enableIntelLowPowerH264HwEncoder}
					disabled={saving}
					onchange={(checked) => update('enableIntelLowPowerH264HwEncoder', checked)}
				/>
				<SettingsCheck
					id="encoding-intelLowPowerHevc"
					label={i18n.t('EnableIntelLowPowerHevcHwEncoder')}
					checked={values.enableIntelLowPowerHevcHwEncoder}
					disabled={saving}
					onchange={(checked) => update('enableIntelLowPowerHevcHwEncoder', checked)}
				/>
				<p class="pb-help">{i18n.t('IntelLowPowerEncHelp')}</p>
			{/if}
		</section>
	{/if}

	<section class="pb-group" aria-labelledby="encoding-format">
		<h2 id="encoding-format">{i18n.t('LabelEncodingFormatOptions')}</h2>
		<p class="pb-help">{i18n.t('EncodingFormatHelp')}</p>

		<SettingsCheck
			id="encoding-allowHevcEncoding"
			label={i18n.t('AllowHevcEncoding')}
			checked={values.allowHevcEncoding}
			disabled={saving}
			onchange={(checked) => update('allowHevcEncoding', checked)}
		/>
		<SettingsCheck
			id="encoding-allowAv1Encoding"
			label={i18n.t('AllowAv1Encoding')}
			checked={values.allowAv1Encoding}
			disabled={saving}
			onchange={(checked) => update('allowAv1Encoding', checked)}
		/>
	</section>

	{#if accelType === 'qsv' || accelType === 'vaapi'}
		<div class="pb-group">
			<SettingsCheck
				id="encoding-enableVppTonemapping"
				label={i18n.t('EnableVppTonemapping')}
				help={i18n.t('AllowVppTonemappingHelp')}
				checked={values.enableVppTonemapping}
				disabled={saving}
				onchange={(checked) => update('enableVppTonemapping', checked)}
			/>

			{#each ENCODING_NUMBER_FIELDS.filter( (field) => field.field.startsWith('vpp') ) as spec (spec.field)}
				<SettingsField
					id={`encoding-${spec.field}`}
					label={i18n.t(spec.labelKey)}
					help={spec.helpKey ? i18n.t(spec.helpKey) : undefined}
					value={values[spec.field]}
					type="number"
					inputmode="decimal"
					min={spec.rule.min}
					max={spec.rule.max}
					step={spec.step}
					disabled={saving}
					error={errorFor(spec.field)}
					onvalue={(value) => update(spec.field, value)}
				/>
			{/each}
		</div>
	{/if}

	{#if accelType === 'videotoolbox'}
		<SettingsCheck
			id="encoding-enableVideoToolboxTonemapping"
			label={i18n.t('EnableVideoToolboxTonemapping')}
			help={i18n.t('AllowVideoToolboxTonemappingHelp')}
			checked={values.enableVideoToolboxTonemapping}
			disabled={saving}
			onchange={(checked) => update('enableVideoToolboxTonemapping', checked)}
		/>
	{/if}

	{#if visible('tonemappingDesat')}
		<div class="pb-group">
			{#if isHwaSelected(accelType)}
				<SettingsCheck
					id="encoding-enableTonemapping"
					label={i18n.t('EnableTonemapping')}
					help={i18n.t('AllowTonemappingHelp')}
					checked={values.enableTonemapping}
					disabled={saving}
					onchange={(checked) => update('enableTonemapping', checked)}
				/>
			{/if}

			<SettingsSelect
				id="encoding-tonemappingAlgorithm"
				label={i18n.t('LabelTonemappingAlgorithm')}
				help={i18n.t('TonemappingAlgorithmHelp')}
				value={values.tonemappingAlgorithm}
				options={TONEMAPPING_ALGORITHM_OPTIONS}
				disabled={saving}
				onvalue={(value) => update('tonemappingAlgorithm', value as TonemappingAlgorithm)}
			/>

			{#if isHwaSelected(accelType)}
				<SettingsSelect
					id="encoding-tonemappingMode"
					label={i18n.t('LabelTonemappingMode')}
					help={i18n.t('TonemappingModeHelp')}
					value={values.tonemappingMode}
					options={TONEMAPPING_MODE_OPTIONS}
					disabled={saving}
					onvalue={(value) => update('tonemappingMode', value as TonemappingMode)}
				/>
			{/if}

			<SettingsSelect
				id="encoding-tonemappingRange"
				label={i18n.t('LabelTonemappingRange')}
				help={i18n.t('TonemappingRangeHelp')}
				value={values.tonemappingRange}
				options={TONEMAPPING_RANGE_OPTIONS}
				disabled={saving}
				onvalue={(value) => update('tonemappingRange', value as TonemappingRange)}
			/>

			{#each ENCODING_NUMBER_FIELDS.filter( (field) => field.field.startsWith('tonemapping') ) as spec (spec.field)}
				<SettingsField
					id={`encoding-${spec.field}`}
					label={i18n.t(spec.labelKey)}
					help={spec.helpKey ? i18n.t(spec.helpKey) : undefined}
					value={values[spec.field]}
					type="number"
					inputmode="decimal"
					min={spec.rule.min}
					max={spec.rule.max}
					step={spec.step}
					disabled={saving}
					error={errorFor(spec.field)}
					onvalue={(value) => update(spec.field, value)}
				/>
			{/each}
		</div>
	{/if}

	<div class="pb-group">
		<SettingsSelect
			id="encoding-encodingThreadCount"
			label={i18n.t('LabelTranscodingThreadCount')}
			help={i18n.t('LabelTranscodingThreadCountHelp')}
			value={values.encodingThreadCount}
			options={threadCountOptions}
			disabled={saving}
			onvalue={(value) => update('encodingThreadCount', Number(value))}
		/>

		<SettingsField
			id="encoding-encoderAppPathDisplay"
			label={i18n.t('LabelffmpegPath')}
			help={i18n.t('LabelffmpegPathHelp')}
			value={values.encoderAppPathDisplay}
			disabled
			onvalue={() => undefined}
		/>

		<SettingsField
			id="encoding-transcodingTempPath"
			label={i18n.t('LabelTranscodePath')}
			help={i18n.t('LabelTranscodingTempPathHelp')}
			value={values.transcodingTempPath}
			disabled={saving}
			onvalue={(value) => update('transcodingTempPath', value)}
		/>

		<SettingsField
			id="encoding-fallbackFontPath"
			label={i18n.t('LabelFallbackFontPath')}
			help={i18n.t('LabelFallbackFontPathHelp')}
			value={values.fallbackFontPath}
			disabled={saving}
			onvalue={(value) => update('fallbackFontPath', value)}
		/>

		<SettingsCheck
			id="encoding-enableFallbackFont"
			label={i18n.t('EnableFallbackFont')}
			help={i18n.t('EnableFallbackFontHelp')}
			checked={values.enableFallbackFont}
			disabled={saving}
			onchange={(checked) => update('enableFallbackFont', checked)}
		/>

		<SettingsCheck
			id="encoding-enableAudioVbr"
			label={i18n.t('LabelEnableAudioVbr')}
			help={i18n.t('LabelEnableAudioVbrHelp')}
			checked={values.enableAudioVbr}
			disabled={saving}
			onchange={(checked) => update('enableAudioVbr', checked)}
		/>

		{@render numberField('downMixAudioBoost')}

		<SettingsSelect
			id="encoding-downMixStereoAlgorithm"
			label={i18n.t('LabelStereoDownmixAlgorithm')}
			help={i18n.t('StereoDownmixAlgorithmHelp')}
			value={values.downMixStereoAlgorithm}
			options={DOWNMIX_ALGORITHM_OPTIONS}
			disabled={saving}
			onvalue={(value) => update('downMixStereoAlgorithm', value as DownMixStereoAlgorithms)}
		/>

		<SettingsSelect
			id="encoding-hlsAudioSeekStrategy"
			label={i18n.t('LabelHlsAudioSeekStrategy')}
			help={i18n.t('HlsAudioSeekStrategy')}
			value={values.hlsAudioSeekStrategy}
			options={HLS_AUDIO_SEEK_OPTIONS}
			disabled={saving}
			onvalue={(value) => update('hlsAudioSeekStrategy', value as HlsAudioSeekStrategy)}
		/>

		{@render numberField('maxMuxingQueueSize')}

		<SettingsSelect
			id="encoding-encoderPreset"
			label={i18n.t('LabelEncoderPreset')}
			help={i18n.t('EncoderPresetHelp')}
			value={values.encoderPreset}
			options={ENCODER_PRESET_OPTIONS}
			disabled={saving}
			onvalue={(value) => update('encoderPreset', value as EncoderPreset)}
		/>

		{@render numberField('h265Crf')}
		{@render numberField('h264Crf')}

		<SettingsSelect
			id="encoding-deinterlaceMethod"
			label={i18n.t('LabelDeinterlaceMethod')}
			help={i18n.t('DeinterlaceMethodHelp')}
			value={values.deinterlaceMethod}
			options={DEINTERLACE_OPTIONS}
			disabled={saving}
			onvalue={(value) => update('deinterlaceMethod', value as DeinterlaceMethod)}
		/>

		<SettingsCheck
			id="encoding-deinterlaceDoubleRate"
			label={i18n.t('UseDoubleRateDeinterlacing')}
			help={i18n.t('UseDoubleRateDeinterlacingHelp')}
			checked={values.deinterlaceDoubleRate}
			disabled={saving}
			onchange={(checked) => update('deinterlaceDoubleRate', checked)}
		/>

		<SettingsCheck
			id="encoding-enableSubtitleExtraction"
			label={i18n.t('AllowOnTheFlySubtitleExtraction')}
			help={i18n.t('AllowOnTheFlySubtitleExtractionHelp')}
			checked={values.enableSubtitleExtraction}
			disabled={saving}
			onchange={(checked) => update('enableSubtitleExtraction', checked)}
		/>

		<SettingsCheck
			id="encoding-enableThrottling"
			label={i18n.t('AllowFfmpegThrottling')}
			help={i18n.t('AllowFfmpegThrottlingHelp')}
			checked={values.enableThrottling}
			disabled={saving}
			onchange={(checked) => update('enableThrottling', checked)}
		/>

		<SettingsCheck
			id="encoding-enableSegmentDeletion"
			label={i18n.t('AllowSegmentDeletion')}
			help={i18n.t('AllowSegmentDeletionHelp')}
			checked={values.enableSegmentDeletion}
			disabled={saving}
			onchange={(checked) => update('enableSegmentDeletion', checked)}
		/>

		{@render numberField('throttleDelaySeconds')}
		{@render numberField('segmentKeepSeconds')}
	</div>
</PlaybackForm>
