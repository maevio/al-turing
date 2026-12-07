export interface NpmPackage {
  name: string;
  version: string;
  license: string | undefined;
  overridden: boolean;
  runtime: boolean;
  dir: string;
}
export interface Crate {
  name: string;
  version: string;
  license: string;
  dir: string;
  licenseFile: string | null;
}
export function npmPackages(root: string): NpmPackage[];
export function cargoCrates(root: string): Crate[];
export function licenseFilesOf(dir: string, extra?: string | null): string[];
