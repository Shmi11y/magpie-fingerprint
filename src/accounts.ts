import type { Account } from './types';

export function resolveAccount(accounts: Account[], provider: string, idOrName: string) {
  const providerAccounts = accounts.filter((account) => account.provider === provider);
  const id = providerAccounts.find(
    (account) => account.id.toLowerCase() === idOrName.toLowerCase(),
  );
  if (id) return id;
  const named = providerAccounts.filter((account) => account.name === idOrName);
  return named.length === 1 ? named[0] : undefined;
}
