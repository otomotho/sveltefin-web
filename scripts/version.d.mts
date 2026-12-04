export interface ReferenceInfo {
	project: string;
	version: string;
	commit: string;
	date: string;
}

export interface VersionInfo {
	name: string;
	version: string;
	license: string;
	reference: ReferenceInfo;
	compatibility: { jellyfinServer: string };
}

export const REPO_ROOT: string;
export const VERSION_FILE: string;

export function readVersion(root?: string): VersionInfo;
export function checkVersionFile(info: VersionInfo): void;
export function parseTag(tag: string): string;
export function assertTag(tag: string, info?: VersionInfo): string;
export function formatVersionJson(info: VersionInfo): string;
export function stampHtml(html: string, version: string): string;
