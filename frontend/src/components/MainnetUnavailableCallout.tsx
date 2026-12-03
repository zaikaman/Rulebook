import type { ReactNode } from 'react';

import { useNetworkMode } from '@/lib/networkMode';
import { Button, Callout, Toolbar } from '@/ui';

/** Honest empty notice when Mainnet is selected before contracts are deployed in this environment. */
export function MainnetUnavailableCallout({
  context = 'Workflow actions',
  secondaryAction,
}: {
  readonly context?: string;
  readonly secondaryAction?: ReactNode;
}) {
  const { setMode } = useNetworkMode();
  const switchAction = (
    <Button variant="primary" onClick={() => setMode('testnet')}>
      Switch to Testnet
    </Button>
  );

  return (
    <Callout
      title="Mainnet contracts are not deployed yet"
      action={
        secondaryAction ? (
          <Toolbar>
            {switchAction}
            {secondaryAction}
          </Toolbar>
        ) : (
          switchAction
        )
      }
    >
      <p>
        {context} requires deployed Mainnet Agent and Vault factories. Switch back to Testnet to
        build, fund, and run workflows now.
      </p>
    </Callout>
  );
}
