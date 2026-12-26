# Accounts with a password are temporary

Everyone signs in to the Control Panel with Steam. Carbon itself has no passwords anymore on `main`, `staging` and `release` (CarbonCommunity/Carbon#162). **This site still takes them for now**, because servers on `production` have nothing else until the wipe update reaches them. Don't build anything on them.

WebRCON's password (`+rcon.password`) is something else and stays. So `Password` in `SavedServer`, the field for it, and "Include WebRCON passwords" stay too, but only for WebRCON.

## How it goes until then

- An older server gets the password in the address, or as the first encrypted message through the relay (version 1).
- A server without passwords answers that it needs Steam: `Login` with `needsSteam` on its own port, code 4010 through the relay. The panel then forgets the password it had saved and goes on with Steam. That part of the server (`HasPassword` in `WebControlPanel.Login.cs`) can go together with the support here.

## What to take out here

Do it once the wipe update is on `production` and servers had time to update. Whoever is on an older Carbon can only use WebRCON after that. Every place has `@temporary passwords` in a comment:

```bash
git grep "@temporary passwords"
```

- `app/tools/server/bridge.ts`: `password`, `usesPassword`, `path`, `isPasswordObsolete`, `startsOver` and `forgetPassword`. Every connection is encrypted then.
- `app/tools/server/encrypted.ts`: version 1 and its password.
- `app/tools/server/relay.ts`: the codes 4003, 4030 and `NEEDS_STEAM`, and what is said about older versions of Carbon.
- `app/tools/server/servers.ts`: whatever looks at `isPasswordObsolete`. Drop the password of saved servers that aren't WebRCON.
- `app/tools/server/calls.ts`: accounts without a Steam ID, and `replaces` in `saveAccount`.
- `app/tools/control-panel/`: the switch in `ServerForm.vue`, the list in `sections/Accounts.vue`, "Add Steam ID" in `AccountForm.vue`, and what `address.ts`, `ConnectionHelp.vue`, `AddServer.vue`, `GroupForm.vue` and `sections/Settings.vue` say or do about them.
- `app/content/ConfigEditor.vue`: `lacksPassword`.
- `site/owners/web-panel.md`: the section "Servers that still use passwords", and the links to it.
- `relay/README.md` and the note on READY in `relay/src/room.ts`. The relay itself never sees passwords.
- This file.

`data/webpanel-config.json` and `data/commands.json` still have `AllowPasswords`, `WebAccounts` and `c.webpanel.setpasswords` for the servers that have them, marked as deprecated by hand. Making the data again from a newer Carbon takes them out, so don't do that before this list is due, or put them back.
