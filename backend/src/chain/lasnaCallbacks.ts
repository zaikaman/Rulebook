import {
  callbackRecordSchema,
  systemContractAbi,
  workflowAgentV2Abi,
  type Address,
  type CallbackRecord,
  type TxHash,
} from '@rulebook/shared';
import { isAddressEqual, parseEventLogs, toEventSelector, toHex, type PublicClient } from 'viem';

// Omni emits callback requests from the system contract. Older agents emitted Callback directly.
const omniCallbackTopic = '0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133';
const legacyCallbackTopic = toEventSelector('Callback(uint256,address,uint64,bytes)');

/** Reads the authoritative callback records for one reactive transaction. */
export interface CallbackReader {
  readCallbacks(reactiveTxHash: TxHash): Promise<CallbackRecord[]>;
  readCallbackIndex(reactiveTxHash: TxHash, agent: Address, runId: TxHash): Promise<number | null>;
}

/**
 * `getCallbacks` is the judge-facing proof source: the automation → destination half of a
 * proof never depends on our indexer (SC-005). The tuple ABI lives in `@rulebook/shared` so the
 * browser fallback and this reader cannot drift apart.
 */
export function createLasnaCallbackReader(
  client: PublicClient,
  systemContract: Address,
): CallbackReader {
  return {
    async readCallbackIndex(reactiveTxHash, agent, runId) {
      const { logs } = await client.getTransactionReceipt({ hash: reactiveTxHash });
      const dispatches = parseEventLogs({ abi: workflowAgentV2Abi, eventName: 'Dispatched', logs });
      const dispatch = dispatches.find(
        (log) =>
          isAddressEqual(log.address, agent) &&
          log.args.runId.toLowerCase() === runId.toLowerCase(),
      );
      if (!dispatch) return null;
      const nextLog = logs.find((log) => log.logIndex === dispatch.logIndex + 1);
      const requests = logs.filter(
        (log) =>
          (isAddressEqual(log.address, systemContract) && log.topics[0] === omniCallbackTopic) ||
          log.topics[0] === legacyCallbackTopic,
      );
      if (!nextLog) return null;
      const index = requests.indexOf(nextLog);
      return index >= 0 ? index : null;
    },
    async readCallbacks(reactiveTxHash: TxHash): Promise<CallbackRecord[]> {
      const records = await client.readContract({
        address: systemContract,
        abi: systemContractAbi,
        functionName: 'getCallbacks',
        args: [BigInt(reactiveTxHash)],
      });

      return records.map((record) =>
        callbackRecordSchema.parse({
          block_number: Number(record.blockNumber),
          reacting_contract: record.reactingContract,
          callback_index: Number(record.callbackIndex),
          destination_chain_id: Number(record.destinationChainId),
          destination_tx_hash: toHex(record.destinationTxHash, { size: 32 }),
          error_data: record.errorData,
        }),
      );
    },
  };
}
