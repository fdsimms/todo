import React, { useState } from 'react';
import { useSettingsStore } from '../store/useSettingsStore';
import { readSavedPlaces, writeSavedPlaces } from '../utils/savedPlaces';
import { TRAVEL_ORIGIN_CUSTOM, travelOriginPickerOptions, travelOriginPickKey } from '../utils/travelTasks';
import { setTravelOriginForEvent } from '../utils/travelModeWrite';
import { saveOriginAsPlace } from '../utils/travelAddress';
import { EventOptionSheet } from './EventOptionSheet';
import { TravelAddressSheet } from './TravelAddressSheet';

interface Props {
  visible: boolean;
  /** The local calendar event id the "Leave for X" row was written for, which the per-event preference is keyed by. */
  eventId: string | null;
  onClose: () => void;
}

/** The "Start from" card for a "Leave for X" row, raised from its "From ..." line. */
export function TravelOriginSheet({ visible, eventId, onClose }: Props) {
  const defaultPlaceId = useSettingsStore(s => s.travelOriginPlaceId);
  const pref = useSettingsStore(s => (eventId ? s.travelEventPrefs[eventId] ?? null : null));
  const [addressOpen, setAddressOpen] = useState(false);
  const places = readSavedPlaces();
  const custom = pref?.originCustom ?? null;
  const pick = pref?.originPlaceId ?? null;
  return (
    <>
      <EventOptionSheet
        visible={visible}
        title="Start from"
        options={travelOriginPickerOptions(defaultPlaceId, places, custom)}
        selectedKey={travelOriginPickKey(pick, places, custom)}
        onSelect={key => { if (eventId) setTravelOriginForEvent(eventId, key); }}
        onOther={() => setAddressOpen(true)}
        otherLabel="Other address…"
        footer={pick === TRAVEL_ORIGIN_CUSTOM && custom ? 'The address you picked is used for this event only.' : undefined}
        onClose={onClose}
      />
      <TravelAddressSheet
        visible={addressOpen}
        places={places}
        onUse={(address, saveAs) => {
          if (!eventId) return;
          const saved = saveAs ? saveOriginAsPlace(places, address, saveAs) : null;
          if (saved) {
            // Kept as a place, so the pick is that place and not a one-off.
            writeSavedPlaces(saved.places);
            setTravelOriginForEvent(eventId, saved.id);
          } else {
            setTravelOriginForEvent(eventId, TRAVEL_ORIGIN_CUSTOM, address);
          }
        }}
        onClose={() => setAddressOpen(false)}
      />
    </>
  );
}
