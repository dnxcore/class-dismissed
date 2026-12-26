import { deployment } from '../session.ts';

export function short(id: string): string {
  return `${id.slice(0, 4)}…${id.slice(-4)}`;
}

function Explorer({ path, children }: { path: string; children: string }) {
  const { explorerUrl } = deployment.network;
  if (!explorerUrl) return <code>{children}</code>;
  return (
    <a href={`${explorerUrl}/${path}`} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

export function TxLink({ hash, label }: { hash: string; label?: string }) {
  return <Explorer path={`tx/${hash}`}>{label ?? `transaction ${short(hash)} ↗`}</Explorer>;
}

export function AccountLink({ address }: { address: string }) {
  const kind = address.startsWith('C') ? 'contract' : 'account';
  return <Explorer path={`${kind}/${address}`}>{short(address)}</Explorer>;
}
