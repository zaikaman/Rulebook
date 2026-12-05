import { simulateWorkflowV2Draft, v2DraftSchema, weeklyBudgetFromDraft } from '@rulebook/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { formatUnits, getAddress } from 'viem';

import publishedPreview from '../../../deployments/workflows-v2-testnet-income-sweep-preview.json';
import { smallerIncomeSweepRun } from '@/lib/featuredIncomeSweep';
import { withNetworkQuery } from '@/lib/networkMode';
import { appRoutes } from '@/lib/routes';
import { LinkButton, PageHeading, Panel, PanelBody, PanelHeader, PanelTitle, Toolbar } from '@/ui';
import { WorkflowProgramSummary } from './BuilderV2';
import { diagramV2 } from './diagramV2';
import { WorkflowCanvas } from './Graph';
import { createInitialSimulationScenario, WorkflowSimulator } from './WorkflowSimulator';

const draft = v2DraftSchema.parse(publishedPreview.draft);
const diagram = diagramV2(draft);
const weeklyBudget = weeklyBudgetFromDraft(draft);
const simulationContext = {
  owner: getAddress(publishedPreview.owner),
  vault: getAddress(publishedPreview.vault),
};

export function IncomeSweepPreview() {
  const [params] = useSearchParams();
  const reviewing = params.get('review') === '1';
  const [scenario, setScenario] = useState(() => createInitialSimulationScenario(draft));
  const simulation = simulateWorkflowV2Draft(draft, scenario, undefined, simulationContext);
  const headline =
    simulation.outcome === 'would_execute'
      ? `Would send ${formatUnits(simulation.totalUsdcSpent, 6)} USDC`
      : undefined;
  const nextView = reviewing
    ? appRoutes.incomeSweepPreview
    : `${appRoutes.incomeSweepPreview}?review=1`;

  return (
    <section className="app-page">
      <PageHeading
        title={reviewing ? 'Income sweep review' : 'Income sweep preview'}
        description="Try a published Unichain Sepolia workflow. The simulation runs locally without a wallet."
        aside={
          <Toolbar>
            <LinkButton
              to={withNetworkQuery(`${appRoutes.runs}/${smallerIncomeSweepRun}`, 'testnet', true)}
            >
              See the Testnet payout
            </LinkButton>
            <LinkButton variant="primary" to={withNetworkQuery(nextView, 'testnet', true)}>
              {reviewing ? 'Back to simulator' : 'Review workflow'}
            </LinkButton>
          </Toolbar>
        }
      />
      {reviewing ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Program review</PanelTitle>
          </PanelHeader>
          <PanelBody>
            <WorkflowProgramSummary draft={draft} weekly={weeklyBudget} />
          </PanelBody>
        </Panel>
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Panel role="region" aria-label="Workflow simulator" className="min-w-0">
            <PanelBody>
              <WorkflowSimulator
                draft={draft}
                diagram={diagram}
                scenario={scenario}
                onScenarioChange={setScenario}
                result={simulation}
                headline={headline}
              />
            </PanelBody>
          </Panel>
          <Panel role="region" aria-labelledby="income-sweep-preview-canvas" className="min-w-0">
            <PanelHeader>
              <PanelTitle id="income-sweep-preview-canvas">Canvas</PanelTitle>
            </PanelHeader>
            <PanelBody>
              <WorkflowCanvas draft={diagram.canvas} leaf={simulation.leafIndex ?? undefined} />
            </PanelBody>
          </Panel>
        </div>
      )}
    </section>
  );
}
