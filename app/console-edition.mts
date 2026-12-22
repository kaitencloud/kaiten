import { existsSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { physical, rootRoute } from '@tanstack/virtual-file-routes';

const sharedRouter = { target: 'react', autoCodeSplitting: true } as const;

/**
 * The Cloud route tree: every route of `src/routes`, where the Community tree
 * finds them, and the Cloud's own from `ee/routes`, merged into the same tree.
 * A Cloud route sits under the layouts of the shared routes its path names, and
 * no shared route changes its id or its parent. Directories are relative to
 * `src/routes`, the router's routes directory.
 */
const cloudRoutes = rootRoute('__root.tsx', [
  physical('', '.'),
  physical('', '../../ee/routes'),
]);

export function assertCommunityModule(root: string, id: string) {
  const filename = id.split('?', 1)[0];
  if (!isAbsolute(filename)) return;
  const directory = relative(root, filename).split(sep, 1)[0];
  if (directory === 'ee' || directory === '.kaiten-cloud') {
    throw new Error('CE cannot bundle Cloud console inputs');
  }
}

export function consoleInputs(
  root: string,
  edition = process.env.KAITEN_CONSOLE_EDITION,
) {
  if (edition === undefined || edition === 'ce') {
    return {
      cloud: false as const,
      edition: resolve(root, 'src/lib/edition/community.ts'),
      locales: resolve(root, 'src/lib/i18n/community-locales.ts'),
      router: { ...sharedRouter },
      routeTree: resolve(root, 'src/routeTree.gen.ts'),
      tsconfig: resolve(root, 'tsconfig.json'),
    };
  }
  if (edition !== 'cloud') {
    throw new Error('KAITEN_CONSOLE_EDITION must be ce or cloud');
  }

  const tsconfig = resolve(root, 'ee/tsconfig.json');
  if (!existsSync(tsconfig)) {
    throw new Error(
      'The Cloud console requires app/ee; use the CE default in a Community export',
    );
  }

  const work = resolve(root, '.kaiten-cloud');
  const routeTree = resolve(work, 'routeTree.gen.ts');
  return {
    cloud: true as const,
    edition: resolve(root, 'ee/edition.ts'),
    locales: resolve(root, 'ee/locales/index.ts'),
    routeTree,
    tsconfig,
    cacheDir: resolve(work, 'vite'),
    outDir: resolve(work, 'dist'),
    router: {
      ...sharedRouter,
      generatedRouteTree: routeTree,
      tmpDir: resolve(work, 'router-tmp'),
      virtualRouteConfig: cloudRoutes,
    },
  };
}
