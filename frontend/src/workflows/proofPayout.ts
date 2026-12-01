import {
  getChain,
  isFundsChain,
  workflowV2Action,
  workflowVaultV2Abi,
  type WorkflowV2RunProof,
} from '@rulebook/shared';
import { erc20Abi, isAddressEqual, parseEventLogs, type TransactionReceipt } from 'viem';

export function readProofPayout(
  run: WorkflowV2RunProof,
  settlementLogs: TransactionReceipt['logs'] | undefined,
  originLogs: TransactionReceipt['logs'] | undefined,
) {
  const vault = run.vault;
  if (!vault || run.status !== 'confirmed' || !settlementLogs) return null;

  const logs = parseEventLogs({
    abi: workflowVaultV2Abi,
    eventName: ['Step', 'Observation'],
    logs: settlementLogs.filter((log) => isAddressEqual(log.address, vault)),
  }).filter((log) => log.args.runId.toLowerCase() === run.id);
  const payouts = logs.flatMap((log) => {
    if (log.eventName !== 'Step') return [];
    const { kind, spent, account, index } = log.args;
    return kind === workflowV2Action.send || kind === workflowV2Action.inactivityPayout
      ? [{ index, amount: spent, recipient: account }]
      : [];
  });
  const observation = logs.find((log) => log.eventName === 'Observation');
  let incomingAmount: bigint | undefined;
  if (observation && isFundsChain(run.originChain) && originLogs) {
    const token = getChain(run.originChain).usdc;
    const transfer = parseEventLogs({
      abi: erc20Abi,
      eventName: 'Transfer',
      logs: originLogs.filter(
        (log) => String(log.logIndex) === run.originLogIndex && isAddressEqual(log.address, token),
      ),
    })[0];
    if (
      transfer &&
      isAddressEqual(transfer.args.to, vault) &&
      isAddressEqual(transfer.args.from, observation.args.actor) &&
      transfer.args.value === observation.args.value
    ) {
      incomingAmount = observation.args.value;
    }
  }
  return { incomingAmount, payouts };
}
