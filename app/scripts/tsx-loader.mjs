// Loads .tsx (and resolves the bundler-style extensionless relative imports the app uses)
// for the behavioral tests: node's type stripping cannot transform JSX, so this hook
// compiles through esbuild with the same automatic runtime as the app's tsconfig.
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const extensions = ['.tsx', '.ts', '.jsx', '.js'];

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (e) {
    if (!specifier.startsWith('.') && !specifier.startsWith('file:')) throw e;
    for (const ext of extensions) {
      try {
        return await nextResolve(specifier + ext, context);
      } catch { /* try the next extension */ }
    }
    throw e;
  }
}

export async function load(url, context, nextLoad) {
  if (!url.endsWith('.tsx') && !url.endsWith('.jsx')) return nextLoad(url, context);
  const source = await readFile(new URL(url), 'utf8');
  const out = await transform(source, { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'es2022', sourcemap: 'inline' });
  return { format: 'module', source: out.code, shortCircuit: true };
}
