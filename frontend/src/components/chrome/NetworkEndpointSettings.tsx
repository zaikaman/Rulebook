import { Settings02Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { getChain } from '@rulebook/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { createPublicClient, http } from 'viem';

import {
  httpsEndpointSchema,
  indexerEndpointSchema,
  readEndpoints,
  resetEndpoints,
  saveEndpoints,
} from '@/lib/endpoints';
import { useNetworkMode } from '@/lib/networkMode';
import { Button, Dialog, Field, PanelBody, PanelCopy, PanelTitle, Toolbar } from '@/ui';

export function NetworkEndpointSettings({ compact = false }: { readonly compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="quiet" aria-label="Network endpoints" onClick={() => setOpen(true)}>
        <HugeiconsIcon icon={Settings02Icon} size={16} strokeWidth={1.8} aria-hidden="true" />
        {!compact && 'Network endpoints'}
      </Button>
      {open && <EndpointDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function EndpointDialog({ onClose }: { readonly onClose: () => void }) {
  const { mode, automationChainId, fundsChainIds } = useNetworkMode();
  const title = useId();
  const description = useId();
  const queryClient = useQueryClient();
  const [saved] = useState(readEndpoints);
  const [rpc, setRpc] = useState(saved.rpc);
  const [indexer, setIndexer] = useState(saved.indexer ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const chains = [automationChainId, ...fundsChainIds];

  function finish(apply: () => void) {
    try {
      apply();
    } catch {
      setErrors({ storage: 'The browser could not save your endpoint settings.' });
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['workflow-v2'] });
    onClose();
  }

  async function save() {
    const nextRpc = { ...saved.rpc };
    const nextErrors: Record<string, string> = {};
    const nextIndexer = indexer.trim() ? indexerEndpointSchema.safeParse(indexer) : undefined;
    if (nextIndexer && !nextIndexer.success) {
      nextErrors.indexer = nextIndexer.error.issues[0]!.message;
    }
    for (const chain of chains) {
      const value = rpc[chain]?.trim();
      if (!value) {
        delete nextRpc[chain];
        continue;
      }
      const parsed = httpsEndpointSchema.safeParse(value);
      if (parsed.success) nextRpc[chain] = parsed.data;
      else nextErrors[chain] = parsed.error.issues[0]!.message;
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setBusy(true);
    await Promise.all(
      chains.map(async (chain) => {
        const url = nextRpc[chain];
        if (!url || url === saved.rpc[chain]) return;
        try {
          const client = createPublicClient({
            transport: http(url, { timeout: 5_000, retryCount: 0 }),
          });
          if ((await client.getChainId()) !== chain) {
            nextErrors[chain] =
              `This endpoint serves a different chain. Choose an RPC for ${getChain(chain).name}.`;
          }
        } catch {
          nextErrors[chain] = 'Could not connect to this RPC from your browser.';
        }
      }),
    );
    setBusy(false);
    if (Object.keys(nextErrors).length) {
      setErrors({ ...nextErrors });
      return;
    }
    finish(() => saveEndpoints({ rpc: nextRpc, indexer: nextIndexer?.data }));
  }

  return (
    <Dialog
      labelledBy={title}
      describedBy={description}
      onCancel={onClose}
      busy={busy}
      data-network-mode={mode}
    >
      <PanelBody className="grid gap-4">
        <PanelTitle id={title}>Network endpoints</PanelTitle>
        <PanelCopy id={description}>
          Override the RPCs Rulebook uses for public reads or connect a compatible indexer. Leave a
          field blank to use the default.
        </PanelCopy>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          {chains.map((chain) => (
            <Field key={chain} label={`${getChain(chain).name} RPC`} error={errors[chain]}>
              {({ error }) => (
                <input
                  className="app-input"
                  type="url"
                  placeholder="https://"
                  value={rpc[chain] ?? ''}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error}
                  disabled={busy}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => setRpc({ ...rpc, [chain]: event.target.value })}
                />
              )}
            </Field>
          ))}
          <Field label="Indexer base URL" error={errors.indexer}>
            {({ error }) => (
              <input
                className="app-input"
                type="url"
                placeholder="https://"
                value={indexer}
                aria-invalid={Boolean(error)}
                aria-describedby={error}
                disabled={busy}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setIndexer(event.target.value)}
              />
            )}
          </Field>
          {errors.storage && <p role="alert">{errors.storage}</p>}
          <Toolbar>
            <Button onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => finish(resetEndpoints)} disabled={busy}>
              Reset to defaults
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? 'Checking RPCs…' : 'Save endpoints'}
            </Button>
          </Toolbar>
        </form>
      </PanelBody>
    </Dialog>
  );
}
