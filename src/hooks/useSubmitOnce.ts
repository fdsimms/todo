import { useEffect, useState } from 'react';
import { createSubmitOnce, type SubmitOnce } from '../utils/submitOnce';

/**
 * Lets a sheet write what it was opened for once per opening.
 *
 * A sheet's Add button and its field's return key stay live through the
 * dismiss animation, and through any `await` before it, so a second tap inside
 * either made a second task, dose or project. Disabling the button on state
 * isn't enough: the second tap can land before that render.
 *
 *     const once = useSubmitOnce(visible);
 *     const add = () => {
 *       if (!title || !once.claim()) return;   // checks first, claim last
 *       addTask({ title });
 *       dismiss();
 *     };
 *
 * A write with an `await` in it goes through `during`, which gives the claim
 * back when the work says it wrote nothing (a refused limit, a failed save) or
 * throws, so the person can try again. A sheet that stays open for another
 * calls `release` once its fields are cleared.
 *
 * `CardSheet` ignores a second `close`, so a card that writes in the close
 * callback already has this and needs nothing.
 */
export function useSubmitOnce(visible: boolean): SubmitOnce {
  const [once] = useState(createSubmitOnce);

  useEffect(() => {
    if (visible) once.release();
  }, [visible, once]);

  return once;
}
