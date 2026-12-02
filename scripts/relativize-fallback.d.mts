export function relativizePath(path: string, base?: string): string;
export function relativizeFallback(html: string, options?: { base?: string }): string;
export function findAbsoluteReferences(html: string): string[];
export function assertRelativeOnly(html: string): void;
