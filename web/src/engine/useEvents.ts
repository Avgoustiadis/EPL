import type { AnswerEvent } from '@qat/shared';
import { useEffect, useState } from 'react';
import { localDb } from '../lib/db';
import { useStore } from './store';

/** All local answer events (guest data + everything pulled from the account), reloaded when they change. */
export function useEvents(): AnswerEvent[] | null {
  const version = useStore((s) => s.eventsVersion);
  const [events, setEvents] = useState<AnswerEvent[] | null>(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      void localDb()
        .allEvents()
        .then((es) => live && setEvents(es));
    }, events ? 300 : 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);
  return events;
}

export function useSessionEvents(sessionId: string): AnswerEvent[] | null {
  const version = useStore((s) => s.eventsVersion);
  const [events, setEvents] = useState<AnswerEvent[] | null>(null);
  useEffect(() => {
    let live = true;
    void localDb()
      .eventsForSession(sessionId)
      .then((es) => live && setEvents(es.sort((a, b) => a.ts - b.ts)));
    return () => {
      live = false;
    };
  }, [sessionId, version]);
  return events;
}
