// prune addition to Arc: floating pieces (menus, tooltips) must render inside prune's shadow root,
// not in document.body, or they lose their styles and leak into the app.
import { createContext, useContext } from 'react';

export const PortalContainerContext = createContext<HTMLElement | null>(null);
export const usePortalContainer = (): HTMLElement | undefined => useContext(PortalContainerContext) ?? undefined;
