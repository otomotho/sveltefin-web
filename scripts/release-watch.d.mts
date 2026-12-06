export interface Semver {
	major: number;
	minor: number;
	patch: number;
	prerelease: string[];
}

export interface ReleasePayload {
	tag_name?: string;
	tag?: string;
	name?: string;
	published_at?: string;
	html_url?: string;
	body?: string;
	draft?: boolean;
	prerelease?: boolean;
	[key: string]: unknown;
}

export interface Release {
	tag: string;
	version: string | null;
	name: string;
	date: string;
	notesUrl: string;
	body: string;
}

export interface ComparePayload {
	status?: string;
	total_commits?: number;
	ahead_by?: number;
	behind_by?: number;
	files?: Array<{ status?: string; filename?: string }>;
	[key: string]: unknown;
}

export interface ReleaseDelta {
	kind: 'clone' | 'compare' | 'unavailable';
	commits?: number;
	aheadBy?: number;
	behindBy?: number;
	status?: string | null;
	reason?: string;
	files?: {
		total: number;
		byStatus: Record<string, number>;
		byPriority: Record<string, number>;
		truncated?: boolean;
	};
	categories?: unknown;
	classification?: {
		decision: 'mechanical' | 'decision';
		reasons: string[];
		blockers: string[];
	} | null;
}

export interface RequestFn {
	(path: string, init?: Record<string, unknown>): Promise<unknown>;
}

export interface IssueRef {
	number: number;
	state: string;
	url: string;
}

export interface SummaryDecision {
	action: string;
	title?: string;
	release?: Release;
	pin?: { commit?: string; version?: string; date?: string };
	pinVersion?: string;
	issue?: { number: number | null; url: string };
	existing?: IssueRef | null;
}

export interface FetchResponse {
	ok: boolean;
	status: number;
	text(): Promise<string>;
}

export type FetchLike = (input: string, init?: Record<string, unknown>) => Promise<FetchResponse>;

export interface MainDeps {
	fetchImpl?: FetchLike;
	token?: string;
	log?: (line: string) => void;
	warn?: (line: string) => void;
}

export const DEFAULT_REPO: string;
export const DEFAULT_API: string;
export const DEFAULT_OUT: string;
export const ISSUE_LABEL: string;
export const EXIT: { none: number; published: number; error: number };

export function parseSemver(input: unknown): Semver | null;
export function formatSemver(version: Semver): string;
export function compareSemver(a: string, b: string): number;
export function normalizeRelease(raw: ReleasePayload): Release;
export function issueTitle(release: { tag: string }): string;
export function pickNewerRelease(
	releases: ReleasePayload[],
	pinVersion: string
): { release: Release | null; newest: Release | null; considered: number };
export function parseArgs(argv: string[]): Record<string, string | boolean>;
export function createClient(params: {
	api: string;
	token?: string;
	fetchImpl?: FetchLike;
}): RequestFn;
export function collectReleases(params: {
	request: RequestFn;
	repo: string;
}): Promise<ReleasePayload[]>;
export function compareDelta(compare: ComparePayload): ReleaseDelta;
export function cloneDelta(params: {
	cacheDir: string;
	pin: string;
	tag: string;
	versionInfo: unknown;
	root?: string;
}): ReleaseDelta;
export function buildIssueBody(params: {
	release: Release;
	pin: { commit?: string; version?: string; date?: string };
	pinVersion: string;
	delta: ReleaseDelta;
	simulated?: boolean;
}): string;
export function findExistingIssue(params: {
	request: RequestFn;
	repo: string;
	title: string;
}): Promise<IssueRef | null>;
export function renderSummary(decision: SummaryDecision, delta: ReleaseDelta): string;
export function main(argv?: string[], deps?: MainDeps): Promise<number>;
