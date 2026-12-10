import React, { useEffect } from 'react';
import { BannerBar } from './BannerBar';
import { useBesideFab } from './Fab';
import { useLingering } from '../hooks/useLingering';

// Long enough to read one sentence, short enough to stay out of the way.
const VISIBLE_MS = 4000;

/**
 * What a long-press on an event in a read-only calendar says, in place of the
 * lift it would have started. `notice` is the sentence, or null when nothing
 * is showing; `onClear` runs when the timer ends or the bar is swiped away.
 * The Calendar screen owns the state, so a new hold replaces the text.
 */
export function ReadOnlyEventBar({ notice, onClear }: { notice: { text: string } | null; onClear: () => void }) {
  // Beside the add button rather than above it, so the button stays in view while it's up.
  const { bottom, edges } = useBesideFab();
  const { value, leaving, onLeft } = useLingering(notice);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(onClear, VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [notice, onClear]);

  if (!value) return null;
  return (
    <BannerBar
      bottom={bottom}
      edges={edges}
      label={value.text}
      liveRegion
      onDismiss={onClear}
      leaving={leaving}
      onLeft={onLeft}
    />
  );
}
