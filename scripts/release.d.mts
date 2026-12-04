export interface ReleaseOptions {
	version: string;
	buildDir: string;
	distDir: string;
	docs: Record<string, string>;
	sbom?: string | null;
	notice?: string | null;
	mtime: number;
}

export interface ReleaseResult {
	archive: string;
	version: string;
	files: number;
	bytes: number;
	sha256: string;
	assets: string[];
	sums: string;
}

export function createTarGz(entries: Array<{ path: string; name: string }>, mtime: number): Buffer;
export function sha256(buffer: Buffer): string;
export function packageRelease(options: ReleaseOptions): ReleaseResult;
