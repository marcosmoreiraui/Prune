// @vitest-environment jsdom
// A replica sends the portals of the component to its own document instead of the app's body. A portal
// into a node that is in no document (Radix builds a closed Select's items in a DocumentFragment) is not
// on screen in the app: it stays where the component put it, or the replica shows what the app hides.
import * as React from 'react';
import * as ReactDOMNs from 'react-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { installInterceptor } from '../runtime/react-internals';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('portals of a replica', () => {
  it('go to the replica host, unless their container is in no document', async () => {
    const ReactDOM: any = { ...ReactDOMNs };
    const I = installInterceptor({ React, ReactDOM } as any);
    const host = document.createElement('div');
    const source = { seedFor: () => null, portalHost: () => host, liveStore: (g: any) => g };
    const fragment = document.createDocumentFragment();
    function Comp() {
      return <>{ReactDOM.createPortal(<span>shown</span>, document.body)}{ReactDOM.createPortal(<span>offscreen</span>, fragment)}</>;
    }
    const el = document.createElement('div'); document.body.appendChild(el);
    I.setActive(1);
    await act(async () => { createRoot(el).render(<I.Marker source={source}><Comp /></I.Marker>); });
    I.setActive(0);
    expect(host.textContent).toBe('shown');
    expect(fragment.textContent).toBe('offscreen');
    I.dispose();
  });
});

describe('a portal into a node that joins the document later', () => {
  // the classic pattern: a detached div, a portal into it, the div appended to <body> in an effect. It is
  // on screen in the app, so in a replica it goes to the replica's host; only a fragment never shows
  it('goes to the replica host', async () => {
    const ReactDOM: any = { ...ReactDOMNs };
    const I = installInterceptor({ React, ReactDOM } as any);
    const host = document.createElement('div');
    const source = { seedFor: () => null, portalHost: () => host, liveStore: (g: any) => g };
    const detached = document.createElement('div');
    function Comp() {
      React.useEffect(() => { document.body.appendChild(detached); return () => detached.remove(); }, []);
      return ReactDOM.createPortal(<span>later</span>, detached);
    }
    const el = document.createElement('div'); document.body.appendChild(el);
    I.setActive(1);
    await act(async () => { createRoot(el).render(<I.Marker source={source}><Comp /></I.Marker>); });
    I.setActive(0);
    expect(host.textContent).toBe('later');
    expect(detached.textContent).toBe('');
    I.dispose();
  });
});

