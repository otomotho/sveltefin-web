export interface ParsedTitle {
	type: string;
	scope: string | null;
	breaking: boolean;
	subject: string;
	section: string;
}

export interface PullRequest {
	number: number;
	title: string;
	url: string;
	mergedAt: string;
}

export function parseConventional(title: string): ParsedTitle;
export function renderChangelog(input: {
	version: string;
	date: string;
	reference: { short: string; date: string };
	pullRequests: PullRequest[];
}): string;
export function listMergedPullRequests(options: {
	repo: string;
	limit: number;
	token?: string | null;
}): PullRequest[];
