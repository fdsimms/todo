export interface SubmitOnce {
  /** True for the first caller of this opening, false for every one after. */
  claim: () => boolean;
  release: () => void;
  /** Runs `work` under the claim. `work` resolves true when it wrote something. */
  during: (work: () => Promise<boolean>) => Promise<void>;
}

/** The claim behind `useSubmitOnce` (`src/hooks/`), which says when to use it. */
export function createSubmitOnce(): SubmitOnce {
  let claimed = false;
  const claim = () => {
    if (claimed) return false;
    claimed = true;
    return true;
  };
  const release = () => { claimed = false; };
  const during = async (work: () => Promise<boolean>) => {
    if (!claim()) return;
    let wrote = false;
    try {
      wrote = await work();
    } finally {
      if (!wrote) release();
    }
  };
  return { claim, release, during };
}
