export interface ServerBindConfig {
  port: number;
  host: string;
}

export function resolveServerBindConfig(params: {
  argv?: string[];
  envPort?: string;
  envHost?: string;
  defaultPort?: number;
  defaultHost?: string;
}): ServerBindConfig {
  const argv = Array.isArray(params.argv) ? params.argv : [];
  const defaultPort = params.defaultPort ?? 3000;
  const defaultHost = params.defaultHost ?? '0.0.0.0';

  let cliPort: number | undefined;
  let cliHost: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' && i + 1 < argv.length) {
      const parsed = Number(argv[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
        cliPort = parsed;
      }
      i++;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
        cliPort = parsed;
      }
    } else if (arg === '--host' && i + 1 < argv.length) {
      const nextHost = argv[i + 1]?.trim();
      if (nextHost) {
        cliHost = nextHost;
      }
      i++;
    } else if (arg.startsWith('--host=')) {
      const nextHost = arg.slice('--host='.length).trim();
      if (nextHost) {
        cliHost = nextHost;
      }
    }
  }

  const parsedEnvPort = params.envPort ? Number(params.envPort) : NaN;
  const validEnvPort =
    Number.isInteger(parsedEnvPort) && parsedEnvPort > 0 && parsedEnvPort <= 65535
      ? parsedEnvPort
      : undefined;

  return {
    port: cliPort ?? validEnvPort ?? defaultPort,
    host: cliHost || params.envHost?.trim() || defaultHost,
  };
}
