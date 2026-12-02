import { existsSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

const sharedRouter = { target: 'react', autoCodeSplitting: true } as const;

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
      router: { ...sharedRouter },
      routeTree: resolve(root, 'src/routeTree.gen.ts'),
      tsconfig: resolve(root, 'tsconfig.json'),
    };
  }
  if (edition !== 'cloud') {
    throw new Error('KAITEN_CONSOLE_EDITION must be ce or cloud');
  }

  const leaf = 'ee/routes/demo-status.tsx';
  if (!existsSync(resolve(root, leaf))) {
    throw new Error(
      'The Cloud console requires app/ee; use the CE default in a Community export',
    );
  }

  const work = resolve(root, '.kaiten-cloud');
  const routeTree = resolve(work, 'routeTree.gen.ts');
  return {
    cloud: true as const,
    routeTree,
    tsconfig: resolve(root, 'ee/tsconfig.json'),
    cacheDir: resolve(work, 'vite'),
    outDir: resolve(work, 'dist'),
    router: {
      ...sharedRouter,
      routesDirectory: './src',
      generatedRouteTree: routeTree,
      tmpDir: resolve(work, 'router-tmp'),
      // This is one static generator input. The zero-prefix mount keeps the
      // Apache routes at their original IDs and uses the same root layout.
      virtualRouteConfig: {
        type: 'root' as const,
        file: 'routes/__root.tsx',
        children: [
          { type: 'physical' as const, pathPrefix: '', directory: 'routes' },
          {
            type: 'route' as const,
            path: '/settings/demo-status',
            file: `../${leaf}`,
          },
        ],
      },
    },
  };
}
