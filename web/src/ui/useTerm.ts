import { useCallback, useEffect, useState } from 'react';
import { api, type DemoStatus } from '../chain/api.ts';
import { read } from '../chain/send.ts';
import { connect, type View } from '../chain/term.ts';
import { deployment } from '../session.ts';
import { explain } from './explain.ts';

const EVERY = 3000;

export interface Live {
  view: View | undefined;
  /** The ledger's clock, carried forward between reads. */
  now: number;
  error: string | undefined;
  demo: DemoStatus | undefined;
  refresh: () => Promise<void>;
}

export function useTerm(id: number): Live {
  const [view, setView] = useState<View>();
  const [error, setError] = useState<string>();
  const [demo, setDemo] = useState<DemoStatus>();
  const [skew, setSkew] = useState(0);
  const [tick, setTick] = useState(() => Date.now() / 1000);

  const refresh = useCallback(async () => {
    try {
      const { terms } = await connect(deployment);
      const fresh = await read(terms.view({ id }));
      setView(fresh);
      setSkew(Number(fresh.now) - Date.now() / 1000);
      setError(undefined);
    } catch (cause) {
      setError(explain(cause));
    }
    // There is no server when the page is only being read; the chain is still all there is to see.
    await api.demo().then(setDemo, () => setDemo(undefined));
  }, [id]);

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    const loop = async () => {
      await refresh();
      if (!stopped) timer = window.setTimeout(loop, EVERY);
    };
    void loop();
    const clock = window.setInterval(() => setTick(Date.now() / 1000), 250);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearInterval(clock);
    };
  }, [refresh]);

  return { view, now: tick + skew, error, demo, refresh };
}
