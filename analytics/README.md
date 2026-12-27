# Carbon’s analytics

A page for Carbon’s developers that shows how Carbon is used. The numbers come from Google Analytics, where every Carbon server reports to. This only reads them. It is a Cloudflare Worker without a database, and the page in `public/` needs no build.

## Run it here

```bash
npm install
npm run fake    # answers like Google, with made-up numbers. Leave it running.
npm run dev     # http://localhost:8799
npm test
npm run check
```

Put this in `.dev.vars` first, with your own Steam ID and at least 32 random characters:

```
SESSION_SECRET=...
DEVELOPERS=steam:7656119...
FAKE_GOOGLE=http://127.0.0.1:8797
```

For the real numbers, leave out `FAKE_GOOGLE` and add `SERVICE_ACCOUNT='...'` with the key described below.

## Let it read Google Analytics

1. In the [Google Cloud console](https://console.cloud.google.com), pick or create a project and enable the **Google Analytics Data API**.
2. Create a service account under **IAM & Admin → Service accounts**. It needs no role.
3. Open it, and under **Keys** add a key of the type JSON. This downloads a file. Treat it like a password.
4. In Google Analytics, open **Admin → Property access management** for the property and add the service account’s email address as a **Viewer**.

The number of the property is `PROPERTY` in `wrangler.jsonc`.

## Deploy

1. `npx wrangler login`
2. Fill in `DEVELOPERS` in `wrangler.jsonc`.
3. `npm run deploy`
4. `npx wrangler secret put SERVICE_ACCOUNT -c wrangler.jsonc`, and paste the whole JSON file. Delete the file afterwards.
5. `npx wrangler secret put SESSION_SECRET -c wrangler.jsonc`, with at least 32 random characters. Nobody can sign in without it. Changing it signs everyone out.

After that `.github/workflows/analytics.yml` can do it: set the repository variable `ANALYTICS_DEPLOY` to `true`. It uses the same secrets as the relay.

## Who gets in

`DEVELOPERS` in `wrangler.jsonc` is the list, separated by commas: `steam:<Steam ID>`, `google:<email address>` or `github:<number>`. Someone who isn’t on it sees their own ID after signing in, to send to you. The list is checked on every request, so taking someone off works with the next deploy, not when their session ends (14 days).

Steam needs no key and no registration. For Google, make an OAuth client of the type “Web application” in the Google Cloud console, with the return address `https://<address>/auth/google/return`. Its ID goes into `GOOGLE_CLIENT_ID`, its secret is set with `npx wrangler secret put GOOGLE_CLIENT_SECRET -c wrangler.jsonc`. The button shows up once both are there.

For GitHub, make an OAuth app under **Settings → Developer settings → OAuth Apps** of the organization, with the callback address `https://<address>/auth/github/return`. Its ID goes into `GITHUB_CLIENT_ID`, its secret is set with `npx wrangler secret put GITHUB_CLIENT_SECRET -c wrangler.jsonc`. It asks for no permissions. The list has the number of an account and not its name, as a name can be changed and then taken by someone else. `https://api.github.com/users/<name>` shows the number as `id`.

## How fresh it is

- **Now** is the last 30 minutes, asked again every minute while the page is open. Google can break these down by what a server says about itself (version, Rust version, branch, edition, platform, country) and by event, but not by both at once, and not by plugin, hook or error. What needs that covers yesterday and today instead, and is asked again every 10 minutes.
- **The other ranges** end with yesterday and are kept for 30 minutes. Google needs a few hours to work through a day, sometimes up to two days.

## Filter

The box next to the ranges narrows everything down to servers with some Carbon version, Git branch, edition, Rust version or platform. Several values of one kind show servers with any of them, different kinds have to match all. The address keeps the range and the filter, so it can be shared.

Google can't narrow down the events of the last 30 minutes. With a filter, **Now** leaves out the activity and counts today's events in the tiles instead.

## Arrange the panels

Drag a panel by its top, or on a phone by the dots in its corner. With the keyboard, focus the dots and use the arrow keys. Panels snap to the grid, and rows that aren't full are filled up. **Now** and the other ranges each have their own order, which the browser remembers. **Reset layout** brings back the usual one.

## Add something

Carbon sends events in `Analytics.Metrics.cs`. Google keeps a parameter only from the day it is registered, under **Admin → Custom definitions**:

- What describes a server is a user property (`Segments` in `AnalyticsManager.cs`), at most 36 characters long. Register it as a dimension with the scope User. Only these work in **Now**.
- What describes an event is a parameter, at most 100 characters long. Register text as a dimension with the scope Event, and numbers as a metric.

Then ask for it in `src/stats.ts`: `customUser:<name>`, `customEvent:<name>`, or `averageCustomEvent:<name>` for the average of a number. If Google refuses one question, the page says why and still shows the rest.

Nothing that is sent may tell who someone is: no names, addresses, Steam IDs or folders. `Anonymize` in `Analytics.Metrics.cs` cuts them out of error messages.
