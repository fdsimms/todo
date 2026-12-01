import React from 'react';
import { useSettingsStore } from '../store/useSettingsStore';
import { readSavedPlaces } from '../utils/savedPlaces';
import { travelOriginPickerOptions, travelOriginPickKey } from '../utils/travelTasks';
import { setTravelOriginForEvent } from '../utils/travelModeWrite';
import { EventOptionSheet } from './EventOptionSheet';

interface Props {
  visible: boolean;
  /** The local calendar event id the "Leave for X" row was written for, which the per-event preference is keyed by. */
  eventId: string | null;
  onClose: () => void;
}

/** The "Start from" card for a "Leave for X" row, raised from its "From ..." line. */
export function TravelOriginSheet({ visible, eventId, onClose }: Props) {
  const defaultPlaceId = useSettingsStore(s => s.travelOriginPlaceId);
  const pick = useSettingsStore(s => (eventId ? s.travelEventPrefs[eventId]?.originPlaceId ?? null : null));
  const places = readSavedPlaces();
  return (
    <EventOptionSheet
      visible={visible}
      title="Start from"
      options={travelOriginPickerOptions(defaultPlaceId, places)}
      selectedKey={travelOriginPickKey(pick, places)}
      onSelect={key => { if (eventId) setTravelOriginForEvent(eventId, key); }}
      onClose={onClose}
    />
  );
}
