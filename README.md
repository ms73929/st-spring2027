# Team Scheduler

Availability poll for the **Captioning**, **Pressbooks**, and **Documents** teams. Each person picks a team and marks 30-minute blocks (8:00 AM to 4:00 PM, Monday to Friday) as Free or Busy. An admin view lists every response, sorts and filters by project team, and finds meeting times. Static page plus one Netlify Function that stores responses in [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs). No database or build step.

```
public/
  index.html, styles.css, app.js    front end
  config.js                         teams, days, time range (also read by the function)
netlify/functions/
  api.mjs                           the whole server side, one function
api.test.mjs                        server tests (npm test)
netlify.toml, package.json          Netlify and npm settings
```

The page calls one endpoint, `/.netlify/functions/api?op=<operation>`: `get-response` (GET one person's response), `save-response` (POST), `admin-responses` (GET everything, needs the admin code), and `admin-delete` (POST, needs the admin code).

## Deploy

1. Push this folder's contents to the **root** of a GitHub repository (`netlify.toml` must be at the top level). `netlify/functions/` must contain only `api.mjs`: every `.js` or `.mjs` file in that folder is deployed as its own function, so delete any other files left there from earlier versions.
2. In Netlify: **Add new site, Import an existing project**, pick the repo. `netlify.toml` already sets the publish folder (`public`) and functions folder. Leave the build command empty.
3. **Set the admin code.** In Netlify go to **Project configuration, Environment variables**, add a variable named `ADMIN_CODE`, and mark it as containing secret values. Choose a long code. Netlify says [environment variable changes need a new build and deploy](https://docs.netlify.com/build/environment-variables/get-started/) to take effect, so trigger a deploy afterward. Until `ADMIN_CODE` is set, admin access is off; there is no default code.

## How it works

- **My availability tab:** enter name, UVA email, and project team, then load the grid. An existing response for that team and email loads for editing. Select a block to flip it, or press and drag with a mouse to paint several. The **Quick fill a day** buttons mark a whole day Free or Busy.
- **Admin tab:** enter the admin code. The roster sorts by project team by default (then by name). Column header buttons sort by team, name, last updated, or free blocks. A team menu filters the list. Edit opens a response in the grid; Delete removes it.
- **Team overlap tab** (appears after unlocking admin): pick a team, or all teams for a whole-group time, and a meeting length. It lists the times with the most people free and shows a count for every block. "All teams" counts a person on several teams once.
- Respondents only ever see their own response. The admin code is sent in a request header over HTTPS and kept in the admin's browser tab (session storage) until it closes or they lock the view.

## Local development

```
npm install
ADMIN_CODE=test npx netlify-cli dev   # sandboxed local blob store, separate from production data
npm test
```

## Customize

Edit `public/config.js`: team names, days, and `START_HOUR` / `END_HOUR` / `STEP_MIN` (currently 8 to 16 in 30-minute steps). The server validates against the same file, so a changed grid is accepted automatically. Changing the grid or a team `id` orphans responses already saved under the old slot IDs or team.

## Known limits (read before sharing widely)

- **No per-person login.** Anyone who knows someone's UVA email and team can load or overwrite that response. Only the admin can delete. Fine for an internal team link; not for anything sensitive.
- **Admin code is a shared secret,** not an account. Failed guesses are slowed by a short delay, not locked out. Use a long code and change it if it leaks.
- Writes are last-write-wins ([Netlify docs](https://docs.netlify.com/build/data-and-storage/netlify-blobs)). Two saves for the same email and team at the same moment would collide.
- Data from the first version of this tool is stored under a different blob store name and does not appear here.
- The page loads IBM Plex fonts from Google Fonts. Remove the `<link>` tags in `index.html` to avoid the third-party request; the font stack falls back to system fonts.

## Accessibility (WCAG 2.1 AA)

Color pairs and component borders were computed, not estimated. Free and Busy are shown as words as well as color. Structure: real tables with row and column headers, one tab stop per grid with arrow-key movement, tabs with arrow-key navigation, labeled form fields with inline errors, status messages in a live region, skip link, visible focus, reduced-motion support. Not done: screen-reader testing (NVDA, JAWS, VoiceOver) and an axe or Lighthouse run in a real browser. Do both before relying on this.
