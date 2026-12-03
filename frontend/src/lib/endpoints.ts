import { z } from 'zod';

const storageKey = 'rulebook.endpoints';
export const httpsEndpointSchema = z
  .string()
  .trim()
  .url()
  .pipe(
    z.string().refine((value) => {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password && !value.includes('#');
    }, 'Enter an HTTPS URL without embedded credentials or a fragment.'),
  );
export const indexerEndpointSchema = httpsEndpointSchema.pipe(
  z
    .string()
    .refine((value) => !value.includes('?'), 'Enter the indexer base URL without a query string.'),
);

const endpointsSchema = z.object({
  indexer: indexerEndpointSchema.optional(),
  rpc: z.record(z.string(), httpsEndpointSchema.catch('')),
});

export type Endpoints = z.infer<typeof endpointsSchema>;

export function readEndpoints(): Endpoints {
  try {
    const data: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? 'null');
    const result = endpointsSchema.safeParse(data);
    if (result.success) return result.data;
  } catch {
    // A blocked or malformed storage entry leaves the built-in endpoints available.
  }
  return { rpc: {} };
}

export function saveEndpoints(value: Endpoints) {
  window.localStorage.setItem(storageKey, JSON.stringify(endpointsSchema.parse(value)));
}

export function resetEndpoints() {
  window.localStorage.removeItem(storageKey);
}
