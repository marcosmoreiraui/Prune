---
name: reuse
description: Before writing a new UI component, look for one the app already has that could do the job. Use when the user types /reuse, and on your own before you create any new component.
---

# Look for a component before writing one

1. Say in a few words what you are about to build: its job, not its look ("search field", "user avatar", "date picker").
2. Call the MCP tool `find_components` of the `prune-dev` server with those words, and synonyms (`search`, `filter`, `input`, `field`). It lists the app's components (the ones its code writes as an element, `<Name …>`) whose name or folder share words with them.
3. Read the files it lists that could fit. Check their props: an existing component with a prop or a variant for what you need is better than a new one.
4. Then decide, and tell the user in one line:
   - **Reuse**: name the component and how you will use it.
   - **Extend**: name the component and the prop or variant you will add. Ask first if it is shared widely.
   - **New**: say which ones you looked at and why none fits.

`find_components` matches words, not meaning: a component it does not list may still fit. A component no file writes as `<Name …>` yet (only passed around, or just created) is not listed. It lists only the app's own components, not the ones of a library (MUI, Ant Design, shadcn's sources count as the app's). Look at the library's docs for those.
