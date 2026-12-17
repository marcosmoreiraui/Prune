// What the skills prune gives an app tell the agent to do. The file `init` leaves in the app only asks for these
// (the MCP's skill_steps), so they are always the ones of the installed prune and no copy goes out of date.
export const SKILL_STEPS = {
  'design-review': `# Design review

The designer reviews your change in the running app, in prune. You tell prune what to show.

1. Make sure the change is done and the app's dev server is running with prune (\`list_comments\` answers). If prune does not answer, say so and stop.
2. List every component whose look or behaviour changed in this task. Include the ones you created (\`kind: "new"\`) and the ones you edited (\`kind: "changed"\`). A screen that only uses a component differently counts as a change to that screen's component. A small helper used only inside another component of the list does not need its own entry.
   - \`name\`: the component's name as its code declares it.
   - \`file\`: the file that defines it, from the app root.
   - \`change\`: one line in design words: what the designer will see ("new \`xl\` size", "icon on the left", "radius 8 → 12"). Not the code you wrote.
   - \`routes\`: the app's paths where it shows, when you know them. Real ones that open (\`/orders/A1\`), not patterns (\`/orders/[id]\`).
3. Decide if the change needs cases. A case is one situation of a screen, drawn with made-up data.
   - Write them when you changed a screen, a panel or a dialog that looks different with other data, permissions or network answers.
   - Skip them for a small piece (a button, a badge) or one small adjustment: the component's page already shows it in all its forms.
   - To write them, call the MCP tool \`case_format\` of the \`prune-dev\` server and follow it. The files go in \`.prune/cases/\`, which git does not see. Cover what you changed and the awkward situations that screen really has. Use the app's real component and invented data: never copy data from the app, a database, a log or a real person.
4. Call the MCP tool \`open_review\` with the components, the case files in \`cases\` (each with the \`components\` it shows) and a one-line \`title\` for the task. If something changed that is not a component (a token, a global style, a new field in the data), say it in \`not_listed\`. If it answers that a file does not load, fix the file and call it again.
5. Tell the user in one or two lines. If you had to assume something only they can decide, ask it there.
   - With cases: end your answer with the link that \`open_review\` gives. It opens the cases directly.
   - Without cases: open the app and click the inbox button in prune's toolbar (it shows a dot); the **Changes** tab lists the components. Those on the open screen open their page; for the others prune shows where they are used.
6. Then wait for comments, or start here when you are only asked to attend to them: \`list_comments\` (only the open ones), read each with \`get_comment\`, act on it, and \`resolve_comment\` with a one-line note when the change is in the code. A comment on a case is about the component it shows: change the component, not the case, unless the comment asks for the case itself: missing responses, its made-up data, or a case prune couldn't draw. If they ask something, explain with \`reply_comment\`; ask your own questions in the chat. \`resolve_comment\` is enough for the designer to see the change: the open cases are drawn again. Call \`open_review\` again only when the list changed (another component, a case file written or removed), and send the whole list, since it replaces the one before.

Do not judge the result for the designer, and, apart from those helpers, do not leave out a component because you think the change is small. If you are not sure whether a component changed, include it.`,
  reuse: `# Look for a component before writing one

1. Say in a few words what you are about to build: its job, not its look ("search field", "user avatar", "date picker").
2. Call the MCP tool \`find_components\` of the \`prune-dev\` server with those words, and synonyms (\`search\`, \`filter\`, \`input\`, \`field\`). It lists the app's components (the ones its code writes as an element, \`<Name …>\`) whose name or folder share words with them.
3. Read the files it lists that could fit. Check their props: an existing component with a prop or a variant for what you need is better than a new one.
4. Then decide, and tell the user in one line:
   - **Reuse**: name the component and how you will use it.
   - **Extend**: name the component and the prop or variant you will add. Ask first if it is shared widely.
   - **New**: say which ones you looked at and why none fits.

\`find_components\` matches words, not meaning: a component it does not list may still fit. A component no file writes as \`<Name …>\` yet (only passed around, or just created) is not listed. It lists only the app's own components, not the ones of a library (MUI, Ant Design, shadcn's sources count as the app's). Look at the library's docs for those.`,
};
