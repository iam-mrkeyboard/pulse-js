import path from 'node:path';

type Output = Pick<Bun.BuildMetafile['outputs'][string], 'imports'>;

/** Index the flat JS output directory once, then walk only the static imports of each entry. */
export function modulePreloads(outputs: Record<string, Output>) {
  const imports = new Map<string, string[]>();
  for (const [file, meta] of Object.entries(outputs)) {
    if (!file.endsWith('.js')) continue;
    const deps = meta.imports
      .filter(dep => dep.kind === 'import-statement')
      .map(dep => path.basename(dep.path));
    imports.set(path.basename(file), deps);
  }

  return (entry: string): string[] => {
    const files = new Set([entry]);
    // Set iteration also visits newly added files, once each.
    for (const file of files) {
      for (const dep of imports.get(file) ?? []) {
        if (imports.has(dep)) files.add(dep);
      }
    }
    return Array.from(files, file => '/assets/' + file);
  };
}
