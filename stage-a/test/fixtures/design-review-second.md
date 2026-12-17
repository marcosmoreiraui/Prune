---
name: design-review
description: After changing the UI, send the designer the components you created or changed, so they can review each one in prune (its page, variants and examples) and comment. Use when the user types /design-review, or when you finish a task that changed how components look or behave.
---

# Design review

The designer reviews your change in the running app, in prune. You tell prune what to show.

1. Make sure the change is done and the app's dev server is running with prune. If prune does not answer, say so and stop.
2. List every component whose look or behaviour changed in this task. Include the ones you created (`kind: "new"`) and the ones you edited (`kind: "changed"`). A screen that only uses a component differently counts as a change to that screen's component.
   - `name`: the component's name as its code declares it.
   - `file`: the file that defines it, from the app root.
   - `change`: one line in design words: what the designer will see ("new `xl` size", "icon on the left", "radius 8 → 12"). Not the code you wrote.
   - `routes`: the app's paths where it shows, when you know them.
3. Call the MCP tool `open_review` of the `prune-dev` server with that list and a one-line `title` for the task. If something changed that is not a component (a token, a global style), say it in `not_listed`.
4. Tell the user, in one or two lines: open the app and click the inbox button in prune's toolbar (it shows a dot); the **Changes** tab lists them. Components on the open screen open their page; for the others prune shows where they are used.
5. Then wait for comments: `list_comments` (only the open ones), act on each, and `resolve_comment` with a one-line note when the change is in the code.

Do not judge the result for the designer, and do not leave out a component because you think the change is small. If you are not sure whether a component changed, include it.
