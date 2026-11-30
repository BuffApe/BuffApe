import { getMe, type Right, RightPart } from '@buffcore/contracts/identity';
import { useQueries } from '@buffcore/sdk/react';
import { useEffect, useState } from 'react';
import { useShell } from '../context.ts';

type Part = NonNullable<Right['part']>;
const partKey = ({ type, id }: Part) => JSON.stringify([type, id]);

export function usePartRights(userId: string) {
  const { api } = useShell();
  const [parts, setParts] = useState<Part[]>([]);
  const named = new Map<string, Part>();
  const reads = useQueries({
    queries: parts.map(({ type, id }) => {
      const input = { query: { partType: type, partId: id } };
      return {
        queryKey: ['GET', getMe.path, input, api.locale(), api.accountId, userId],
        queryFn: () => api.call(getMe, input),
      };
    }),
  });

  // The screen names its parts while rendering. Start their reads after that render commits.
  useEffect(() => {
    if (named.size !== parts.length || parts.some((part) => !named.has(partKey(part)))) {
      setParts([...named.values()]);
    }
  });

  return (part: Part, accountId: string) => {
    const parsed = RightPart.safeParse(part);
    if (!parsed.success) return undefined;
    const key = partKey(part);
    named.set(key, parsed.data);
    const read = reads[parts.findIndex((value) => partKey(value) === key)];
    const result = read?.isSuccess && !read.isFetching ? read.data : undefined;
    if (result?.user.id !== userId) return undefined;
    return result.accounts
      .find(({ id }) => id === accountId)
      ?.effectiveCan?.parts.find(({ part }) => partKey(part) === key);
  };
}
