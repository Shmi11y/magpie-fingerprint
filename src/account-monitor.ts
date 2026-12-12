import type { Account, Model, Target } from './types';

export function monitorTargets(modelIds: string[], models: Model[], accounts: Account[]): Target[] {
  const visible = new Map(models.map((model) => [model.id, model]));
  return modelIds.flatMap((id) => {
    const model = visible.get(id);
    if (!model) return [];
    return accounts
      .filter((account) => account.provider === model.provider)
      .map((account) => ({ model: id, account: account.id, accountName: account.name }));
  });
}
