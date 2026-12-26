// The one command for the demo: starts the page and its server, starts a demo class on testnet,
// and opens the browser on it.
//
//   npm run demo

import { createServer } from 'vite';

const server = await createServer({
  server: { port: Number(process.env.PORT ?? 5212), open: '/#/demo' },
});
await server.listen();
server.printUrls();
console.log(
  '\nSetting up a demo class on testnet: a teacher and 30 test families (about a minute).',
);
console.log('Then six one-minute weeks of classes, two with none, and the button is yours.\n');
const url = server.resolvedUrls!.local[0]!;
await fetch(`${url}api/demo`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: '{}',
});
