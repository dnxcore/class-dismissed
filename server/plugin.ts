// The app's own small server, inside Vite. It holds the test keys that pay fees, so it listens on
// this computer only and refuses requests that other websites send through your browser.

import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import type { SignedCheckIn } from '../web/src/chain/checkin.ts';
import type { Deployment } from '../web/src/chain/network.ts';
import { explain } from '../web/src/ui/explain.ts';
import { DemoRunner } from './demo-run.ts';
import { serverKeys } from './keys.ts';
import { Refused, Relay } from './relay.ts';
import { studentAccountTransaction } from './sponsor.ts';

const MAX_BODY = 16_384;
/** Sponsored student accounts one run of the server will pay the reserve for. */
const MAX_STUDENT_ACCOUNTS = 200;

export function apiPlugin(network: string): Plugin {
  let handle: ReturnType<typeof createHandler> | undefined;
  const use = (middlewares: { use: (path: string, fn: Middleware) => void }) => {
    handle ??= createHandler(network);
    middlewares.use('/api', handle);
  };
  return {
    name: 'class-dismissed-api',
    configureServer: (server) => use(server.middlewares),
    configurePreviewServer: (server) => use(server.middlewares),
  };
}

type Middleware = (request: IncomingMessage, response: ServerResponse) => void;

/** True for requests from a page this server served, or from a script on this computer. */
export function isLocal(request: {
  headers: { origin?: string; host?: string };
  socket: { remoteAddress?: string };
}): boolean {
  const { origin, host } = request.headers;
  const address = request.socket.remoteAddress ?? '';
  const loopback = address === '::1' || address.replace('::ffff:', '').startsWith('127.');
  return loopback && (!origin || origin === `http://${host}`);
}

function createHandler(network: string): Middleware {
  const file = new URL(`../deployments/${network}.json`, import.meta.url);
  const deployment = JSON.parse(readFileSync(file, 'utf8')) as Deployment;
  let relayLoading: Promise<Relay> | undefined;
  const relay = () =>
    (relayLoading ??= serverKeys(deployment.network).then(
      (keys) => new Relay(deployment, keys.channels),
    ));
  const demo = new DemoRunner(deployment, relay);
  let studentAccounts = 0;

  async function route(method: string, path: string, body: Record<string, unknown>) {
    if (method === 'GET' && path === '/demo') return demo.current();
    if (method === 'POST' && path === '/demo') {
      const seconds = Number(body.weekSeconds ?? 60);
      if (!Number.isInteger(seconds) || seconds < 20 || seconds > 600) {
        throw new Refused('A demo week lasts between 20 and 600 seconds.');
      }
      return demo.start(seconds);
    }
    if (method === 'POST' && path === '/demo/stop') return demo.stop();
    if (method === 'POST' && path === '/check-in') {
      const { term, family, func, auth } = body as unknown as SignedCheckIn;
      if (
        !Number.isInteger(term) ||
        !Number.isInteger(family) ||
        typeof func !== 'string' ||
        typeof auth !== 'string'
      ) {
        throw new Refused('That is not a signed check-in.');
      }
      return (await relay()).checkIn({ term, family, func, auth });
    }
    if (method === 'POST' && path === '/student-account') {
      if (typeof body.address !== 'string') throw new Refused('Which account?');
      if (studentAccounts >= MAX_STUDENT_ACCOUNTS) {
        throw new Refused('This server has sponsored all the student accounts it will.');
      }
      const { sponsor } = await serverKeys(deployment.network);
      const transaction = await studentAccountTransaction(
        deployment.network,
        sponsor,
        body.address,
      );
      if (transaction) studentAccounts += 1;
      return { transaction };
    }
    return undefined;
  }

  return (request, response) => {
    void (async () => {
      const answer = (status: number, value: unknown) => {
        response.writeHead(status, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
        });
        response.end(JSON.stringify(value));
      };
      try {
        if (!isLocal(request)) return answer(403, { error: 'Only this computer may ask.' });
        const method = request.method ?? 'GET';
        const body = method === 'POST' ? await readJson(request) : {};
        const result = await route(method, (request.url ?? '/').split('?')[0]!, body);
        if (result === undefined) return answer(404, { error: 'No such thing here.' });
        answer(200, result);
      } catch (error) {
        if (!(error instanceof Refused)) console.error(error);
        answer(400, { error: explain(error) });
      }
    })();
  };
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  if (!request.headers['content-type']?.startsWith('application/json')) {
    throw new Refused('Send JSON.');
  }
  let text = '';
  for await (const chunk of request) {
    text += String(chunk);
    if (text.length > MAX_BODY) throw new Refused('Too much data.');
  }
  return JSON.parse(text || '{}') as Record<string, unknown>;
}
