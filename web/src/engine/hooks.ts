import { describeLevel, fastLimitFromPace, levelList, levelStatus, type Op } from '@qat/shared';
import { useMemo } from 'react';
import { levelIdxFor, paceFor, useStore } from './store';

/** Current level, its pass status, and the personal pace for the selected table type. */
export function useLevelInfo(opOverride?: Op) {
  const settings = useStore((s) => s.settings);
  const mastery = useStore((s) => s.mastery);
  const levels = useStore((s) => s.levels);
  const paceDoc = useStore((s) => s.pace);
  const op = opOverride ?? settings.op;
  return useMemo(() => {
    const st = { settings, levels, pace: paceDoc } as Parameters<typeof levelIdxFor>[0];
    const L = levelList(settings.max);
    const i = levelIdxFor(st, op);
    const pace = paceFor(st, op);
    const limit = fastLimitFromPace(pace);
    const status = levelStatus(L[i], op, settings.max, mastery, pace, limit);
    return { op, list: L, i, set: L[i], count: L.length, name: describeLevel(L[i]), pace, limit, status, last: i >= L.length - 1 };
  }, [settings, mastery, levels, paceDoc, op]);
}
