# How prune works

**Loading.** The Vite plugin or `withPrune` adds prune to the dev server only. A small loader hands prune the app's own React and loads the rest. A production build that contains prune fails.

**Drawing a component.** When you open a component, prune captures what it needs (props, context, styles) from the running app and draws a copy in a separate document, with the app's own React and styles. prune blocks the network writes a copy starts, so trying a component does not change your data. Some paths are not covered: web workers, `postMessage` and some code that continues after an `await`.

**Variants.** They come from the component's types and from what its drawing changes, never from a list of prop names.

**Examples.** The local server reads your code with your app's TypeScript and finds each way the component is used.

**Component notes.** `<Name>.prune.md`, next to the component, holds its description and extra variants. Your agent writes it; prune only reads it.

**Cases.** Files in `.prune/cases`, kept out of git. Each case is drawn on another origin with the answers written in it. A request with no answer is blocked, and the case says which one is missing.

**Your data.** Captures and comments live in memory and are gone when the dev server stops. What your agent receives is your comment, the screen's route, the names and files of the components involved, the text of the element and what its list item shows, and a crop of the screen around it. The server listens on `127.0.0.1` only.

**The interface.** It lives in a Shadow DOM, so its styles and the app's do not mix.
