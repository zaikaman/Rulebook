import { apiBaseUrl } from './api';
import { readEndpoints } from './endpoints';

export function indexerBaseUrl() {
  return (readEndpoints().indexer ?? apiBaseUrl).replace(/\/+$/, '');
}

export class IndexerUnavailable extends Error {
  constructor(cause: unknown) {
    super('The indexer is temporarily unavailable.', { cause });
  }
}

export async function indexerJson(
  path: string,
  init: RequestInit = {},
): Promise<{ response: Response; body: unknown }> {
  const timeout = AbortSignal.timeout(5_000);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  try {
    const response = await fetch(`${indexerBaseUrl()}${path}`, {
      cache: 'no-store',
      ...init,
      signal,
    });
    if (response.status >= 500 || response.status === 429) throw new IndexerUnavailable(response);
    const body: unknown = await response.json().catch((error: unknown) => {
      if (!response.ok && error instanceof SyntaxError) return null;
      throw error;
    });
    return { response, body };
  } catch (error) {
    init.signal?.throwIfAborted();
    if (error instanceof IndexerUnavailable) throw error;
    if (timeout.aborted || error instanceof TypeError || error instanceof SyntaxError) {
      throw new IndexerUnavailable(error);
    }
    throw error;
  }
}
