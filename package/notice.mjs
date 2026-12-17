// In a Next prune does not run on (withPrune adds this, in `next dev` with webpack only, instead of the loader):
// only the note that says why, from PRUNE_DEV_NOTICE. Nothing of prune loads.
import { showNotice } from './loader-core.mjs';

if (typeof window !== 'undefined' && process.env.PRUNE_DEV_NOTICE) {
  try { showNotice(JSON.parse(process.env.PRUNE_DEV_NOTICE)); } catch { /* no note */ }
}
