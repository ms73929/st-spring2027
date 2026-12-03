# Team Scheduler

Availability poll for the **Captioning**, **Pressbooks**, and **Documents** teams. Static page plus two Netlify Functions that store responses in [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs). No database or build step.

```
public/
  index.html, styles.css, app.js   front end
  config.js                        teams, days, hours (shared with the functions)
netlify/
  functions/get-responses.mjs      GET  /.netlify/functions/get-responses?gid=<team>
  functions/save-response.mjs      POST /.netlify/functions/save-response
  lib/handlers.mjs                 validation + storage logic
test/handlers.test.mjs             server tests (npm test)
```

## Deploy

1. Create a GitHub repository and push this folder to it.
2. In Netlify: **Add new site → Import an existing project**, pick the repo. `netlify.toml` already sets the publish folder (`public`) and functions folder. Leave the build command empty.
3. Deploy. Blobs needs no extra configuration inside Netlify Functions.

Each team has its own link: `https://<your-site>.netlify.app/#captioning`, `#pressbooks`, `#documents`.

## Local development

```
npm install
npx netlify-cli dev      # uses a sandboxed local blob store, separate from production data
npm test
```

## Customize

Edit `public/config.js`: team names and descriptions, days, hours, `MIN_RESPONSES` (responses needed before "best time" shows; currently 3), `EMAIL_DOMAIN`, and each team's `currentSlot` (e.g. `'mon-9'`) to mark an existing meeting time. The server validates against the same file, so a changed grid is accepted automatically.

To add a team, add an entry to `TEAMS`. Its `id` is the storage prefix; don't rename an `id` after people have responded or their responses are orphaned.

## Known limits (read before sharing widely)

- **No authentication.** Anyone with the link can see every name and email, and can overwrite a response by submitting the same email. Fine for an internal team link; not for anything sensitive. Check Netlify's docs for site access-control options on your plan.
- Responses are keyed by email. A participant can edit only from the browser that saved the response (it remembers them in localStorage). "Not you?" clears that memory but does not delete the saved response.
- There is no in-app delete or admin view. Remove entries through Netlify Blobs (store: `team-scheduler-responses`).
- Writes are last-write-wins ([Netlify docs](https://docs.netlify.com/build/data-and-storage/netlify-blobs)). Two people saving the same email at once is the only collision case.
- The page loads IBM Plex Sans from Google Fonts. Remove the `<link>` in `index.html` to avoid the third-party request; the font stack falls back to system fonts.

## Accessibility (WCAG 2.1 AA)

Colour pairs were computed, not estimated. Structure: tab pattern with arrow-key navigation, real `<button>`s for vote cells, table with `caption`, `colgroup` and row headers, scrollable table region reachable by keyboard, skip link, visible focus, status messages via a live region, reduced-motion support. Not done: screen-reader testing (NVDA/JAWS/VoiceOver) and an axe/Lighthouse run in a real browser. Do both before relying on this.
