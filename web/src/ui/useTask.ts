import { useCallback, useState } from 'react';
import { explain } from './explain.ts';

export interface Done {
  text: string;
  hash?: string;
}

export interface Task {
  /** What is happening right now, for the person waiting. */
  busy: string | undefined;
  error: string | undefined;
  /** What the last piece of work achieved. */
  done: Done | undefined;
  /** Runs one piece of work at a time and keeps its outcome. */
  run: (
    label: string,
    work: (say: (label: string) => void) => Promise<Done | void>,
  ) => Promise<void>;
}

export function useTask(): Task {
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<Done>();
  const run = useCallback<Task['run']>(async (label, work) => {
    setBusy(label);
    setError(undefined);
    setDone(undefined);
    try {
      setDone((await work(setBusy)) ?? undefined);
    } catch (cause) {
      console.error(cause);
      setError(explain(cause));
    } finally {
      setBusy(undefined);
    }
  }, []);
  return { busy, error, done, run };
}
