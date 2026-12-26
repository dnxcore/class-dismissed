// Runs one demo class at a time and keeps what the page needs to follow it.

import type { Deployment } from '../web/src/chain/network.ts';
import type { DemoStatus } from '../web/src/chain/api.ts';
import { explain } from '../web/src/ui/explain.ts';
import { DEMO_PLAN, setUpClass, teach, type ClassPlan } from './demo-class.ts';
import { serverKeys } from './keys.ts';
import type { Relay } from './relay.ts';

export class DemoRunner {
  private status: DemoStatus = { state: 'idle', log: [] };
  private stopping: AbortController | undefined;
  private readonly deployment: Deployment;
  private readonly relay: () => Promise<Relay>;

  constructor(deployment: Deployment, relay: () => Promise<Relay>) {
    this.deployment = deployment;
    this.relay = relay;
  }

  current(): DemoStatus {
    return this.status;
  }

  /** Starts a fresh class unless one is being set up or taught right now. */
  start(weekSeconds = DEMO_PLAN.weekSeconds): DemoStatus {
    if (this.status.state === 'setting-up' || this.status.state === 'teaching') return this.status;
    const plan: ClassPlan = {
      ...DEMO_PLAN,
      weekSeconds,
      // The first family's student is left to whoever is watching.
      leaveForYou: 0,
    };
    this.stopping = new AbortController();
    this.status = { state: 'setting-up', log: [] };
    void this.run(plan, this.status, this.stopping.signal);
    return this.status;
  }

  /** The teacher stops coming now, not after week six. */
  stop(): DemoStatus {
    this.stopping?.abort();
    return this.status;
  }

  private async run(plan: ClassPlan, status: DemoStatus, signal: AbortSignal): Promise<void> {
    const say = (text: string, hash?: string) => {
      status.log.push({ at: Date.now(), text, ...(hash && { hash }) });
      console.log(`demo: ${text}`);
    };
    try {
      const keys = await serverKeys(this.deployment.network);
      const demo = await setUpClass(this.deployment, keys, plan, say);
      // Throwaway test keys, made a moment ago for this run, so the page can act as these people.
      status.keys = {
        teacher: demo.teacher.secret(),
        parents: demo.parents.map((key) => key.secret()),
        students: demo.students.map((key) => key.secret()),
      };
      status.termId = demo.termId;
      status.state = 'teaching';
      await teach(this.deployment, demo, await this.relay(), say, { signal });
      status.state = 'silent';
    } catch (error) {
      console.error(error);
      status.state = 'failed';
      status.error = explain(error);
    }
  }
}
