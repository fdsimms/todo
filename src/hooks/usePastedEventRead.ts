import { useCallback, useEffect, useRef, useState } from 'react';
import { describeAIError, extractCalendarEvents } from '../services/aiSuggestions';
import { TITLE_MAX_LENGTH } from '../types';
import { isDemoModeActive } from '../utils/demoState';
import { pastedReadOutcome, type PastedEventFill } from '../utils/pastedEvent';
import { useAiRoute } from './useOnDeviceAi';
import { useSheetOpening } from './useSheetOpening';

export interface PastedReadStatus {
  phase: 'reading' | 'failed' | 'note';
  /** The line's text while this status applies. Any other text means it has moved on. */
  held: string;
  message: string | null;
  /** A request that failed can be sent again; a text with nothing in it can't. */
  retry: boolean;
}

/**
 * Sends an unlabeled block pasted into a new event's line to Claude, under the
 * "Import event from photo or text" switch and its key.
 *
 * `line` is the event line as it is now: once it changes (typing, a favorite,
 * a reopen) the request's answer is dropped and its status goes. `before` is
 * whatever the caller wants handed back with the answer, so it can leave alone
 * a field that was changed while waiting.
 */
export function usePastedEventRead<Before>(
  visible: boolean,
  line: string,
  onRead: (fill: PastedEventFill, before: Before) => void,
) {
  const route = useAiRoute('calendarImport');
  const [status, setStatus] = useState<PastedReadStatus | null>(null);
  const openings = useSheetOpening(visible);
  const request = useRef(0);
  const last = useRef<{ pasted: string; before: Before } | null>(null);
  // The answer lands renders later, so it goes to the caller's latest handler.
  const handler = useRef(onRead);
  handler.current = onRead;

  const clear = useCallback(() => {
    request.current += 1;
    last.current = null;
    setStatus(null);
  }, []);

  useEffect(() => {
    if (status && line !== status.held) clear();
  }, [line, status, clear]);
  useEffect(() => {
    if (visible) clear();
  }, [visible, clear]);

  /** `pasted` is the whole text; the line holds as much of it as a title can. */
  const read = async (pasted: string, before: Before) => {
    const held = pasted.slice(0, TITLE_MAX_LENGTH);
    const opening = openings.begin();
    const asked = ++request.current;
    const stale = () => !openings.isCurrent(opening) || asked !== request.current;
    last.current = { pasted, before };
    setStatus({ phase: 'reading', held, message: null, retry: false });
    try {
      const outcome = pastedReadOutcome(await extractCalendarEvents(pasted));
      if (stale()) return;
      if (!outcome.fill) {
        setStatus({ phase: 'failed', held, message: outcome.message, retry: false });
        return;
      }
      handler.current(outcome.fill, before);
      setStatus(outcome.note ? { phase: 'note', held: outcome.fill.title, message: outcome.note, retry: false } : null);
    } catch (e) {
      if (stale()) return;
      setStatus({ phase: 'failed', held, message: `Couldn’t read the pasted text. ${describeAIError(e)}`, retry: true });
    }
  };

  return {
    /** False with the feature off, no key, or in a demo: a paste then stays as typed text. */
    available: route === 'claude' && !isDemoModeActive(),
    status,
    read,
    retry: () => { if (last.current) void read(last.current.pasted, last.current.before); },
  };
}
