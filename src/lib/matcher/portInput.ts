type PortInputResult = {
  port: number | undefined;
  error: string | null;
};

export const PORT_INPUT_ERROR = 'Port must be a whole number from 1 to 65535.';

/**
 * Parse the access tester's optional port field. An empty field means
 * "any port". Anything else must be a plain integer in 1-65535; inputs
 * such as `1e3`, `0x50` or `80.5` are rejected instead of being coerced.
 */
export function parsePortInput(raw: string): PortInputResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { port: undefined, error: null };
  }

  if (!/^\d+$/.test(trimmed)) {
    return { port: undefined, error: PORT_INPUT_ERROR };
  }

  const port = Number(trimmed);
  if (port < 1 || port > 65535) {
    return { port: undefined, error: PORT_INPUT_ERROR };
  }

  return { port, error: null };
}
