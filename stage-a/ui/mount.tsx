// Mounts prune's UI (its own React, not the app's) inside the host's shadow root. Every render goes
// through the portal provider, so menus and tooltips always land inside the shadow root.
import { StrictMode } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { PortalContainerContext } from './arc/lib/portal';
import type { Host } from './host';

export interface UiRoot { render(node: ReactNode): void; unmount(): void }

export function mountUi(host: Host): UiRoot {
  const root = createRoot(host.root);
  return {
    render(node) { root.render(<StrictMode><PortalContainerContext.Provider value={host.portal}>{node}</PortalContainerContext.Provider></StrictMode>); },
    unmount() { root.unmount(); },
  };
}
