export interface PackageLicense {
	name: string;
	version: string;
	license: string;
}

export function collectPackages(
	directory: string,
	packages?: Map<string, PackageLicense>
): Map<string, PackageLicense>;
export function renderNotice(packages: PackageLicense[]): string;
