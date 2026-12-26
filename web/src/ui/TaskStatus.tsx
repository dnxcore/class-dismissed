import { TxLink } from './Links.tsx';
import type { Task } from './useTask.ts';

export function TaskStatus({ task }: { task: Task }) {
  return (
    <div className="task" role="status" aria-live="polite">
      {task.busy && <p className="busy">{task.busy}…</p>}
      {task.error && <p className="error">{task.error}</p>}
      {task.done && (
        <p className="done">
          {task.done.text} {task.done.hash && <TxLink hash={task.done.hash} />}
        </p>
      )}
    </div>
  );
}
