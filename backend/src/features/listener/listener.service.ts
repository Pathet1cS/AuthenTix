import { ethers } from 'ethers';
import { env } from '@/config/env';
import { SyncState } from '@/shared/models/syncState.model';
import { EVENT_TICKET_NFT_ABI } from '@/shared/services/blockchain.service';
import { handleTicketMinted } from './handlers/ticketMinted.handler';
import { handleTicketTransferred } from './handlers/ticketTransferred.handler';
import { handleTicketUsed } from './handlers/ticketUsed.handler';
import { ParsedEventLog } from './listener.types';

const KNOWN_EVENT_NAMES = ['TicketMinted', 'TicketTransferred', 'TicketUsed'] as const;
const TICK_INTERVAL_MS = 30_000;

/**
 * ListenerService orchestrates blockchain event synchronization:
 * - On startup, catches up on all events missed since the last checkpoint.
 * - After catch-up, subscribes to live events for real-time processing.
 *
 * See design spec: docs/superpowers/specs/2026-10-01-task-be-09-event-listener-design.md
 */
export class ListenerService {
  private provider!: ethers.WebSocketProvider | ethers.JsonRpcProvider;
  private contract!: ethers.Contract;
  private isListening = false;
  private tickTimer?: NodeJS.Timeout;
  private ticking = false;

  async start(): Promise<void> {
    console.log('[Listener] Starting Event Listener Service...');

    this.connectProvider();
    await this.catchUpFromLastCheckpoint();
    await this.subscribeToEvents();
    // Blocks mined while the first catch-up ran (or before subscribing) were
    // seen by neither path; replay that gap now (handlers are idempotent).
    await this.catchUpFromLastCheckpoint();

    // unref: the tick alone must not keep the process (or a Jest run) alive.
    this.tickTimer = setInterval(() => void this.tick(), TICK_INTERVAL_MS).unref();

    console.log('[Listener] Service is now running and listening for events.');
  }

  private connectProvider(): void {
    try {
      if (env.WS_RPC_URL) {
        this.provider = new ethers.WebSocketProvider(env.WS_RPC_URL);
        console.log('[Listener] Using WebSocket provider for real-time events.');
      } else {
        this.provider = new ethers.JsonRpcProvider(env.RPC_URL);
        console.log('[Listener] WS_RPC_URL not set, using HTTP polling provider.');
      }

      this.contract = new ethers.Contract(
        env.CONTRACT_ADDRESS,
        EVENT_TICKET_NFT_ABI,
        this.provider,
      );
    } catch (error) {
      console.error('[Listener] Failed to initialize provider:', error);
      throw error;
    }
  }

  /**
   * Replays all historical events between the last recorded checkpoint
   * (`SyncState.lastProcessedBlock`) and the current chain head, in
   * chronological order, before real-time subscription begins. This is
   * what allows the service to recover state after any amount of downtime.
   */
  private async catchUpFromLastCheckpoint(): Promise<void> {
    console.log('[Listener] Starting catch-up from last checkpoint...');

    const syncState = await SyncState.findOne({});
    // A checkpoint is the last block fully processed; the deployment block has
    // not been processed yet, so it is included.
    const firstBlock = syncState
      ? syncState.lastProcessedBlock + 1
      : env.CONTRACT_DEPLOYMENT_BLOCK;
    const toBlock = await this.provider.getBlockNumber();

    console.log(`[Listener] Catch-up range: block ${firstBlock} to ${toBlock}`);

    if (firstBlock > toBlock) {
      console.log('[Listener] Already up-to-date, no catch-up needed.');
      return;
    }

    await this.replayRange(firstBlock, toBlock, true);
    console.log('[Listener] Catch-up complete.');
  }

  /**
   * Processes every known event in [firstBlock, toBlock] in chronological
   * order. With saveCheckpoint, advances SyncState after each batch; an admin
   * resync replays already-checkpointed blocks and must not rewind it.
   */
  private async replayRange(firstBlock: number, toBlock: number, saveCheckpoint: boolean): Promise<void> {
    const batchSize = env.LISTENER_BATCH_SIZE;

    for (let start = firstBlock; start <= toBlock; start += batchSize) {
      const end = Math.min(start + batchSize - 1, toBlock);

      console.log(`[Listener] Querying logs from block ${start} to ${end}...`);

      const [mintedLogs, transferredLogs, usedLogs] = await Promise.all([
        this.contract.queryFilter('TicketMinted', start, end),
        this.contract.queryFilter('TicketTransferred', start, end),
        this.contract.queryFilter('TicketUsed', start, end),
      ]);

      const allLogs = [...mintedLogs, ...transferredLogs, ...usedLogs]
        .filter((log): log is ethers.EventLog => 'args' in log)
        .map((log) => this.parseEventLog(log))
        .sort((a, b) => {
          if (a.blockNumber !== b.blockNumber) return a.blockNumber - b.blockNumber;
          return a.logIndex - b.logIndex;
        });

      console.log(`[Listener] Processing ${allLogs.length} events...`);

      for (const log of allLogs) {
        await this.processEvent(log);
      }

      // Checkpoint is only advanced after every event in the batch has been
      // processed successfully. If processEvent throws, this line is never
      // reached, so a restart will safely retry the same range (idempotent
      // handlers make this safe) rather than silently skipping failed events.
      if (saveCheckpoint) {
        await SyncState.findOneAndUpdate({}, { lastProcessedBlock: end }, { upsert: true });
        console.log(`[Listener] Checkpoint updated to block ${end}`);
      }
    }
  }

  /**
   * Runs every TICK_INTERVAL_MS: executes a pending admin resync request
   * (TASK-BE-14), then a regular catch-up. The catch-up keeps
   * lastProcessedBlock (and updatedAt, the liveness signal) current even when
   * no live events fire, and re-covers live events whose handler failed.
   */
  private async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const request = (await SyncState.findOne({}))?.resyncFromBlock ?? null;
      if (request !== null) {
        const head = await this.provider.getBlockNumber();
        console.log(`[Listener] Admin resync: replaying blocks ${request} to ${head}...`);
        await this.replayRange(request, head, false);
        // Conditional clear: a newer request made during the replay survives for the next tick.
        await SyncState.updateOne({ resyncFromBlock: request }, { resyncFromBlock: null });
        if (request <= this.lowestFailedBlock) this.lowestFailedBlock = Infinity;
        console.log('[Listener] Admin resync complete.');
      }
      await this.catchUpFromLastCheckpoint();
    } catch (error) {
      // The request (if any) stays in SyncState and is retried next tick.
      console.error('[Listener] Tick failed:', error);
    } finally {
      this.ticking = false;
    }
  }

  private parseEventLog(log: ethers.EventLog): ParsedEventLog {
    return {
      eventName: log.eventName,
      args: log.args as unknown as ParsedEventLog['args'],
      blockNumber: log.blockNumber,
      blockHash: log.blockHash,
      transactionHash: log.transactionHash,
      logIndex: log.index,
    };
  }

  private async processEvent(log: ParsedEventLog): Promise<void> {
    if (!KNOWN_EVENT_NAMES.includes(log.eventName as (typeof KNOWN_EVENT_NAMES)[number])) {
      return;
    }

    try {
      if (log.eventName === 'TicketMinted') {
        await handleTicketMinted(log, this.provider);
      } else if (log.eventName === 'TicketTransferred') {
        await handleTicketTransferred(log, this.provider);
      } else if (log.eventName === 'TicketUsed') {
        await handleTicketUsed(log, this.provider);
      }
    } catch (error) {
      console.error(`[Listener] Error processing ${log.eventName} event:`, error);
      throw error;
    }
  }

  /**
   * Subscribes to live contract events for real-time processing after
   * catch-up completes. Each handler invocation is wrapped so a single
   * failure is logged and does not crash the process or block subsequent
   * events; the failed event's txHash/block are logged for manual
   * investigation (idempotent handlers make it safe to replay later via
   * a service restart and catch-up).
   *
   * Checkpoint updates are throttled (not written on every single event)
   * to avoid hammering MongoDB during bursts of activity; see
   * updateCheckpointThrottled().
   */
  private async subscribeToEvents(): Promise<void> {
    console.log('[Listener] Starting real-time event subscription...');

    this.contract.on('TicketMinted', async (...args: unknown[]) => {
      const rawLog = (args[args.length - 1] as ethers.ContractEventPayload).log as ethers.EventLog;
      await this.handleLiveEvent(rawLog);
    });

    this.contract.on('TicketTransferred', async (...args: unknown[]) => {
      const rawLog = (args[args.length - 1] as ethers.ContractEventPayload).log as ethers.EventLog;
      await this.handleLiveEvent(rawLog);
    });

    this.contract.on('TicketUsed', async (...args: unknown[]) => {
      const rawLog = (args[args.length - 1] as ethers.ContractEventPayload).log as ethers.EventLog;
      await this.handleLiveEvent(rawLog);
    });

    this.isListening = true;
    console.log('[Listener] Real-time subscription active.');
  }

  private async handleLiveEvent(rawLog: ethers.EventLog): Promise<void> {
    const log = this.parseEventLog(rawLog);
    try {
      await this.processEvent(log);
      await this.updateCheckpointThrottled(log.blockNumber);
    } catch (error) {
      // Hold the checkpoint below this block so a restart replays it.
      this.lowestFailedBlock = Math.min(this.lowestFailedBlock, log.blockNumber);
      console.error(
        `[Listener] Real-time handler error for ${log.eventName} (block=${log.blockNumber}, txHash=${log.transactionHash}):`,
        error,
      );
    }
  }

  private lastCheckpointUpdateAt = 0;
  private highestCheckpointedBlock = 0;
  private lowestFailedBlock = Infinity;
  private readonly checkpointIntervalMs = 30_000; // shortcut: LISTENER_CHECKPOINT_INTERVAL env (documented in blocks) is unused, wire it up if tuning is needed

  /**
   * Writes SyncState.lastProcessedBlock at most once per checkpointIntervalMs,
   * and never moves it backwards (relevant because live event handlers run
   * concurrently and may settle out of block order).
   */
  private async updateCheckpointThrottled(blockNumber: number): Promise<void> {
    if (blockNumber > this.highestCheckpointedBlock) {
      this.highestCheckpointedBlock = blockNumber;
    }

    const now = Date.now();
    if (now - this.lastCheckpointUpdateAt <= this.checkpointIntervalMs) {
      return;
    }

    const checkpoint = Math.min(this.highestCheckpointedBlock, this.lowestFailedBlock - 1);
    // $max: never move the persisted checkpoint backwards.
    await SyncState.findOneAndUpdate(
      {},
      { $max: { lastProcessedBlock: checkpoint } },
      { upsert: true },
    );
    this.lastCheckpointUpdateAt = now;
    console.log(`[Listener] Checkpoint updated to block ${checkpoint}`);
  }

  async stop(): Promise<void> {
    console.log('[Listener] Stopping listener service...');

    clearInterval(this.tickTimer);

    if (this.contract) {
      await this.contract.removeAllListeners();
    }

    if (this.provider) {
      // Drop provider-level subscriptions and let an in-flight eth_newFilter settle
      // first; otherwise destroy() rejects it as an unhandled "cancelled request".
      await this.provider.removeAllListeners();
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    if (this.provider && 'destroy' in this.provider) {
      // destroy() throws when it cancels a still-pending subscription request
      // (e.g. an in-flight eth_newFilter); the provider is torn down either way.
      try {
        await (this.provider as ethers.WebSocketProvider).destroy();
      } catch (error) {
        console.warn('[Listener] Provider destroy reported:', (error as Error)?.message);
      }
    }

    this.isListening = false;
    console.log('[Listener] Listener service stopped.');
  }
}
