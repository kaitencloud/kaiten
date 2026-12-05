import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

// The logger folds its gate when the module is loaded, as the bundler folds it
// when the app is built: each case sets the environment, then loads a fresh copy.
async function loadLogger({
  dev,
  e2eBuild,
}: {
  dev: boolean;
  e2eBuild: boolean;
}) {
  vi.stubEnv('DEV', dev);
  vi.stubEnv('VITE_E2E_MSW', e2eBuild ? 'true' : 'false');
  vi.resetModules();
  return (await import('../logger')).logger;
}

describe('logger gate', () => {
  const hook = vi.fn();

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    window.__KAITEN_E2E_TRACK__ = hook;
  });

  afterEach(() => {
    hook.mockReset();
    delete window.__KAITEN_E2E_TRACK__;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('writes to the console and feeds the E2E hook in development', async () => {
    const logger = await loadLogger({ dev: true, e2eBuild: false });

    logger.warn('careful');
    logger.track('saved', { id: 1 });

    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledWith('saved', { id: 1 });
  });

  it('does the same in a production build made for the E2E suite', async () => {
    const logger = await loadLogger({ dev: false, e2eBuild: true });

    logger.warn('careful');
    logger.track('saved', { id: 1 });

    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledWith('saved', { id: 1 });
  });

  it('stays silent in a real production build', async () => {
    const logger = await loadLogger({ dev: false, e2eBuild: false });

    logger.warn('careful');
    logger.error(new Error('failed'));
    logger.track('saved', { id: 1 });
    logger.identify('user-1');
    logger.page('Dashboard');

    expect(console.warn).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
    expect(console.log).not.toHaveBeenCalled();
    expect(hook).not.toHaveBeenCalled();
  });
});
