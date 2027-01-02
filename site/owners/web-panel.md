---
title: Control Panel
description: Turn on Carbon's browser panel, connect to it safely and give each person on your team their own access.
keywords: Manage it from a browser
---

# Control Panel

Console, chat, players, plugins and a map of your server, from any browser. The server part comes with every edition of Carbon and is switched off until you turn it on.

## Turn it on

In the server console:

```console
c.webpanel.setowner 76561198000000000
c.webpanel.setrelay true
c.webpanel.setenabled true
```

The first one takes your own Steam ID, which you get by [signing in with Steam](/steam). Whoever has it is the owner: they can do everything in the panel and give others access.

You should see the ID of your server:

```console
Connected to the relay. ID for the Control Panel: jzw253uuo3lcnehkxh5jg32d4domst7q
```

`c.webpanel.setrelay` without anything after it prints the ID again.

::: tip You don't know your Steam ID?
[Sign in with Steam](/steam) on this site. **Add a server** in the Control Panel then has the whole command with your Steam ID in it.
:::

::: warning The server doesn't know `c.webpanel.setowner`?
Then its version of Carbon still uses passwords. They work for now, but are deprecated and go away with the wipe update. See [Servers that still use passwords](#servers-that-still-use-passwords).
:::

## Connect

Open the [Control Panel](/tools/control-panel/), add a server and enter the ID. Then press **Sign in with Steam**. The window that opens says [what your Steam ID is used for](/steam), and goes on to Steam.

The server remembers your browser, so you only do that once. After 30 days without using it, or on another browser, you sign in again.

On a computer that isn’t yours, press **Sign out** at the top when you’re done. The server then forgets that browser. **Disconnect** only ends the connection.

You don't need an open port, a domain or a certificate. Your server and your browser both connect out to `panel.carbon-relay.workers.dev`, and it passes on what they send each other.

### What the relay can see

- It can't read the console or anything else you do. Your server and your browser encrypt all of it with keys the relay never gets.
- It can't pretend to be your server. The ID is made from your server's own key, and the panel checks it before it sends anything.
- It does see the IP address of your server and of everyone who opens the panel, when they are connected and how much they send. It stores none of that. Cloudflare runs the machines it is on.
- The panel itself is a page from carbonmod.gg, so you trust this site with what you do in it, with or without the relay.

The code of all three parts is public: [the relay](https://github.com/CarbonCommunity/Carbon.Documentation/tree/main/relay), the panel next to it, and [Carbon](https://github.com/CarbonCommunity/Carbon). Turn the relay off with `c.webpanel.setrelay false`.

### How signing in works

There is no password, neither in your files nor in your browser.

1. Your browser makes a key for this server. It never gives the private half away, not even to the page.
2. Steam sends your browser back with a signed answer that says who you are. It's made for this one server and this one key.
3. Your browser hands that answer to your server, and the server asks Steam directly if it's real. Nothing your browser, this site or the relay says counts before that.
4. From then on your browser proves with its key that it's the same one. The server only keeps the public half.

An answer that someone copied doesn't work a second time, on another server or in another browser. Steam only gives out your Steam ID. carbonmod.gg has no account of you and isn't asked: the page only passes the answer on inside your browser.

Your server has to reach `steamcommunity.com` on port 443 when someone signs in. Browsers that are signed in already don't need it.

## Connect without the relay

Give the panel a port of its own instead. Any free one works:

```console
c.webpanel.setport 28507
c.webpanel.setenabled true
```

You should see:

```console
Started Carbon.Bridge on port 28507 (WebControlPanel)
ID of this server: abcdefghijklmnopqrstuvwxyz234567
```

In the Control Panel, choose **Direct**. What the address is depends on where your server runs. The port and the relay can both be on.

The first time you connect, the panel shows the server's ID. If you're on a network you don't trust, check that it's the one from the console.

What you do is encrypted here as well, the same way as through the relay. Someone in between can't read it, change it or act as you. The exception is a server that [still uses passwords](#servers-that-still-use-passwords).

::: warning Browsers don't know that
The address still starts with `ws://`, and a browser refuses to open one of those from a page on `https://`, like this site, unless the server is on your own computer. The ways below get around that.
:::

### The server is on this computer

Use `127.0.0.1:28507`. Nothing leaves your machine, so there is nothing to encrypt.

### You can log in with SSH

Run this on your own computer and leave it open:

```bash
ssh -L 28507:127.0.0.1:28507 you@your-server
```

Then connect to `127.0.0.1:28507`. SSH carries the connection. You don't have to open the port to the internet at all. This works from Windows, macOS and Linux, and Safari is the one browser that may refuse it.

To make sure nobody reaches the port directly, set `Ip` to `127.0.0.1` in the config file. The value `localhost` that is there at first listens on every address of the machine, not only the local one.

### You have a domain

Put a web server with a certificate in front. With [Caddy](https://caddyserver.com) the whole configuration is:

```text
panel.example.com {
	reverse_proxy 127.0.0.1:28507
}
```

Then connect to `panel.example.com` with **Connect with wss** on. Raise `MaxConnectionsPerIp` in the config file, because now everyone seems to come from the same address.

### You only have a hosting panel

Use the relay if you can. Without it, ask your host for an extra TCP port and use it in `c.webpanel.setport`. The address is a `ws://` one, so your browser blocks it from this site.

It does work from a copy of this site on your own computer. It is [open source](https://github.com/CarbonCommunity/Carbon.Documentation): with [Node.js](https://nodejs.org) installed, download it, run `npm install` and `npm run dev`, and open the Control Panel at the address it prints.

## Servers that still use passwords

::: warning Passwords are deprecated
They go away with the wipe update. From then on Carbon has none, and everyone signs in with Steam. The Control Panel keeps taking passwords until servers had time to update.
:::

This is for servers that don't know `c.webpanel.setowner`. They have no relay and no signing in with Steam yet, only a port and passwords.

### Connect with a password

1. Give the panel a port and turn it on:

```console
c.webpanel.setport 28507
c.webpanel.setenabled true
```

2. Open `carbon/config.webpanel.json`. Under `WebAccounts` is an account called `owner`, with a password that Carbon made up.
3. In the Control Panel, add a server and choose **Direct**. Enter the address, turn on **Use a password instead of Steam** and enter the password.

What the address is, and how to get around the browser refusing it, is under [Connect without the relay](#connect-without-the-relay).

For more people, add more accounts to `WebAccounts`, each with its own `Password` and `Permissions`. Then run `c.webpanel.loadcfg`.

::: warning The password isn't encrypted
Whoever can listen in between can read it and use it from then on. [SSH](#you-can-log-in-with-ssh) or [a domain with a certificate](#you-have-a-domain) prevents that.
:::

### When you update to a Carbon without passwords

The update deletes everything under `WebAccounts`, and the console lists the names once. **Write down before you update what each account may do.** Then:

1. Run `c.webpanel.setowner` with your Steam ID.
2. Open the server in the Control Panel and sign in with Steam. The password you saved for it in your browser is forgotten by itself.
3. Open **Accounts** and add everyone again with their Steam ID.

## Give each person their own account

Open **Accounts** in the panel. Only the owner sees that page. Choose **Add a person**, enter their Steam ID or the link to their profile, tick what they may do and save. They add the server in their own panel and sign in with Steam.

- **Change** what someone may do at any time. It counts right away, also while they're connected.
- **Sign out** makes every browser of an account go through Steam again. Use it when someone lost a laptop.
- **Remove** disconnects them and keeps them out.

The owner can only be changed in the server console, with `c.webpanel.setowner`.

### Groups

Set rights once for all your moderators instead of for each of them. Under **Accounts**, choose **Add a group**, tick what it allows and who is in it. You can also pick the groups of an account when you add or change it.

- An account can do everything its groups allow, plus what you tick for the account itself. It can be in several groups.
- A group can't take a right away that an account has from somewhere else.
- Changing a group counts right away for everyone in it. Removing it keeps the accounts, without what it allowed.

### In the config file

You can also write groups and accounts into `carbon/config.webpanel.json`. A right you leave out is off:

```json
{
	"Groups": [
		{
			"Name": "Moderators",
			"Permissions": {
				"chat_view": true,
				"chat_input": true,
				"players_view": true
			}
		}
	],
	"Accounts": [
		{
			"SteamId": "76561198000000000",
			"Name": "mia",
			"Groups": ["Moderators"],
			"Permissions": {
				"map_view": true
			}
		}
	]
}
```

Then load the file. This disconnects everyone for a moment:

```console
c.webpanel.loadcfg
```

### Rights that amount to full control

| Right | Because |
| --- | --- |
| `console_input` | The console can do anything, including making someone else the owner of the panel |
| `plugins_edit` | Loads and unloads plugins |
| `files_edit` | Changes and adds plugins, and a plugin can do anything |
| `files_view` | Reads the RCON password, and whoever has that can run any command |
| `draw_ui` | Puts a button on an admin's screen, which runs its command as that admin when they click it |
| `permissions_edit` | Hands out every permission |
| `entities_edit` | Spawns, changes and deletes anything on the server, and moves players |
| `players_inventory` | Shows inventories and also moves and removes items, even in the box, body or player that someone has open |

`content_view` and `content_edit` are for the **User Generated Content (UGC)** page, where you look through the signs, photos, recordings and shop names that players made and remove them. They came later than the others, so accounts you already had start without them.

`players_view` also opens the **Teams** and **Clans** pages. A clan shows what its members see in the game: message of the day, roles, notes, score and log. Its chat needs `chat_view` too.

The **Entities** page lists everything in the world, on a map with `map_view`. Pick the folder Rust is installed in there to see the real models in 3D (Steam's client and Ferrite clients both work), and change or remove it under **Settings**. On an older Carbon the page can only search, with 200 results at most.

## Look into an inventory

Click someone under **Players** to see what they wear and carry, laid out like in the game. While they have something open, like a box, a corpse or a sleeping player, you see that next to it.

- Drag an item to move it. The middle mouse button takes half of a stack, the right one a single piece, and a right click sends it to the other side. On a phone, select the item and press **Move**.
- Select an item to see its condition and what is loaded, to split a stack, to change attachments or to unload a weapon.
- **Drop** puts an item on the ground in front of the player. **Delete** removes it for good.
- **Give an item** shows every item with a search. It runs a console command, so it also takes `console_input`.

On an older Carbon you only see storage boxes that someone has open, and can only move whole stacks of what they carry.

## See what happens on the map

The 3D map under **Map** shows your server as it is right now: players and NPCs with their clothes and the item in their hands, animals, vehicles, bases, loot, shots and explosions. Turn it on and off with **Live** under **View**, or with Shift L.

- It takes `map_entities`. Real players only show with `players_view`, and that goes for their bodies and shots too.
- Only what is around the camera comes over, so go close to see more. The server does nothing for it while nobody watches, and **View** says how much of a server frame it takes.
- With the folder Rust is installed in picked, you see the real models, with their skins. Without it, things are plain boxes.
- Vehicles don't turn their wheels and rotors. Players stand, run, sit, sleep and aim with their item like in the game, but you don't see them swing, reload or throw it.

Settings in `carbon/config.webpanel.json` limit it, under `LiveMap`: `Enabled`, `MaxViewers` for how many people can watch at once, `MaxRadius` for how far around the camera it goes, and `Voices` for whether anyone can hear players.

**Nearby**, or N, lists what is around the camera by kind, from near to far. What is attached to something is below it, like the seats of a boat and who sits on them. Click a line to put a frame around that thing on the map and to see more about it, and double-click to fly there.

### Hear players talk

Turn on **Voices** under **View**, or press Shift K, to hear the voice chat of players around the camera. You hear them from where they stand, up to 220 meters away, and bars next to a name show who talks. **Settings** has the volume.

- It takes `map_voices`, `map_entities` and `players_view`. Only the owner has `map_voices` at first, so give it to the people who need it.
- Players who are hidden with vanish, and those a plugin muted, aren't heard.
- Players don't see that somebody listens. Tell them in your rules, as some countries have laws about that.
- On an older Carbon, **Voices** can't be turned on.

To turn it off for everyone, set `Voices` to `false` under `LiveMap` in `carbon/config.webpanel.json`.

### Spawn and change things

Press **Edit** on the map, or T, to change what is on your server. Players see it right away. It takes `entities_edit` and `map_entities`, and a mouse.

- **Spawn**, or O, lists everything the server can spawn. Pick something and click on the map, or drag it there.
- Click things to select them, or drag a box around them. Move, turn and scale them with the same handles and keys as in the [Map Editor](/tools/map-editor/).
- What you selected shows on the side. Change its health, owner, skin, code or fuel there, and turn its flags on and off.
- **Skin** takes the number of a Steam skin, and the map shows it right away. In the app for Windows, press **Browse** beside it to choose one from Steam's Workshop.
- **All fields** opens every value the game keeps for it. They come straight from the game's code, and a wrong one can break the thing. Players don't have it, as their fields also decide who is an admin.
- What you put in the air stays there, also after a restart. **Needs no support** on the side shows that and turns it off, so that it breaks like anything else that nothing holds. Back on the ground it turns off by itself.
- Ctrl Z takes back what you did, and also brings back what you removed.

While you edit, the letters pick tools, so hold the right mouse button to fly. Press **?** for all keys.

Trees and bushes can't be selected. Trains and other things that drive themselves go back to their way. On an older Carbon you can only watch.

### Record a demo

**Demos** records what happens on the live map, to play it back later. Press **Record** there or Shift R, and again to stop. A demo has a time line, plays slower or faster, and can follow the camera of whoever recorded it.

Demos stay in the browser you recorded them in. Download one to keep it or to give it to someone, who opens it on their own map with **Open a file**. A demo only has what was around the camera while it was recorded.

Turn on **With the voices of players** to record what they say too. It is the same switch as **Voices** under **View**, so you hear them while you record. A demo plays voices at half to double speed, and is silent when it goes slower or faster than that.

::: warning Demos hold data of your players
Their names, Steam IDs and where they were are in the file, and what they said if you recorded voices. Think about who you give it to.
:::

### Make pictures and videos

Press **Showcase** on the map, or Y, to make pictures and videos of it. It is the same tool as in the [Map Editor](/tools/map-editor/), and takes a mouse.

- Move until the frame shows what you want, and press **Keep this view**. Each shot has its own time of day and weather, and your server doesn't change.
- Under **Video** you make scenes in which the camera moves, and put them together to one video.
- Players, animals and everything else on the server stand still in pictures and videos. To have them move, record a demo and play it: the video then shows the demo from where its bar is. Videos have no sound, so no voices either.
- Shots and scenes are only in this page, and gone when you close it. **Export** puts them all into a file, and **Import** adds those of a file.

`files_view` and `files_edit` are for the **Files** page, further down. `files_view` opens every text file of the server, with the passwords and keys that are in them. `files_edit` changes, makes, moves and deletes files, and needs `files_view` too. Accounts and groups you already had start without them.

`players_ip` shows the addresses of your players. Give it only to people who need them. Without it, addresses in the console show as `hidden`. Older versions of Carbon still show them there, to everyone with `console_view`.

`chat_input` can write under any name and Steam ID. The console of the server says which account it was.

<For edition="vanilla minimal">

The `permissions_` rights do nothing on your edition, the panel can only edit permissions on Carbon + Oxide.

</For>

## Read and change files

**Files** shows the folder your server runs in, with everything below it. The owner sees that page, and so does everyone with the `files_view` right. Changing anything takes `files_edit` as well. If several people run the server with you, put them in a group with both under **Accounts**.

If you moved folders of Carbon with [switches](/references/switches/) like `-carbon.rootdir` or `-carbon.scriptdir`, those outside of the server's folder are at the top of the list, with their whole path. **Files** shows everything in them too, so don't point a switch at a folder with private things in it.

::: warning Only for people you trust with the whole server
Whoever can change files can add a plugin that does anything. The console of the server says who changed, made, moved or deleted what.
:::

If **Files** isn't among the rights you can tick, update Carbon. Before, only the owner could open files.

- Text opens in an editor: plugins, configs, logs, `server.cfg` and the like. Programs, maps and other files that aren't text don't open.
- Save with **Ctrl + S**. Carbon loads a plugin again after you save it, and its errors show up next to the lines they're about.
- If a file changed on the server while you had it open, the panel asks which version to keep before it saves.
- Right-click a file or folder to rename, move or delete it, or to make a new one next to it. You can also drag it to another folder. Nothing gets replaced: if the name is taken, the panel says so.
- Text files up to 5 MB can be changed. A larger one shows only its end. New lines of a log appear as they are written.

### Write plugins

In a `.cs` file the editor knows the game, Carbon and Oxide, because your server looks at the code with the same assemblies it compiles plugins with.

- Suggestions come up as you type, also every hook with its parameters. `Ctrl + Space` brings them up at any time.
- Errors show while you write, before you save. If only a `using` is missing, the error offers to add it.
- Hold the mouse over anything to see what it is. `F12` or `Ctrl` and a click goes to where it is written. For something from the game or Carbon, that shows its code.
- The types of another plugin work as soon as yours has a `// Requires:` line for it, the same as when Carbon compiles it. Without one, the error offers to add it.
- Right-click the text for everything else: find where something is used, rename it, or remove usings the plugin doesn't need.

Some keys from Visual Studio work too. `Ctrl` can stay down for the second key.

| Keys | What they do |
| --- | --- |
| `Ctrl + M`, `O` | Fold all methods |
| `Ctrl + M`, `M` | Fold or unfold the block the cursor is in |
| `Ctrl + M`, `L` | Fold or unfold everything |
| `Ctrl + M`, `P` | Unfold everything |
| `Ctrl + K`, `C` | Comment lines out |
| `Ctrl + K`, `U` | Bring them back |
| `F2` | Rename |
| `F8` | Go to the next error |
| `Shift + F12` | Find where something is used |

What the editor knows about code needs a Carbon that has it. With an older one, the bottom of the editor says so and the rest works as before.

::: warning Deleted files don't come back
There is no recycle bin. Deleting a plugin's `.cs` file also unloads the plugin.
:::

Links to other places aren't followed. `config.webpanel.json` and `config.webpanel.devices.json` hold the keys of the panel, so they don't open, and the `carbon` folder around them can't be moved or deleted.

## Clusters

A cluster is a few servers from your list that you look after together. You see them all on one page, and give them the same plugins, configs, files and permissions.

With at least two servers in the Control Panel, press **New cluster** below the list. Tick the servers and choose the main one, which the others are made like when you sync. Your clusters are saved in your browser, like the list itself.

### Watch all of them

The **Dashboard** shows each server with its players, and its console and chat as they happen. Below each one you can run a command or write in its chat. The field at the top sends to all of them at once. For a command it asks first.

A server you added with WebRCON shows here too, but it can't be synced.

### Make them the same

**Plugins**, **Configs**, **Files** and **Permissions** list what is different from the main server. Click **Different** to see what exactly.

1. Under **Copy from**, choose the server that has it right. It is the main server unless you change it.
2. Tick what the other servers should get.
3. Press **Sync**. The panel says what it changed, and what didn't work on which server.
4. If that wasn't what you wanted, press **Undo**. It is there until you close the message, sync again or reload the page.

Nothing happens on its own. When you change the main server later, open the cluster and sync again.

If something is meant to be different on each server, like a config with the name of the server in it, press the eye at the end of its line. It then stays out of the list, under **Left out**.

- **Plugins**: Carbon loads them on the other servers right away. A plugin you unloaded somewhere stays unloaded there.
- **Configs**: their plugins load again to read them, unless you turn **Reload their plugins** off.
- **Files**: **Pick files** chooses the files and folders to compare. At first those are the translations and the settings of the modules. Only text up to 5 MB can be copied.
- **Permissions**: compares groups, or players you search for. **Members too** also puts the same players into the groups. The groups `default`, `admin` and `moderator` keep their members, because the server fills them itself. The title, rank and parent of a group aren't copied, and a group is never deleted.

::: warning What the main server doesn't have gets deleted
Lines marked **Extra** are on another server, but not on the main one. Syncing a plugin, config or file like that deletes it. They are only ticked if you tick them yourself, and the panel names them before it starts.
:::

A server writes some files itself, like those in `carbon/data`, and can replace your copy while it runs. Restart it after syncing those.

A permission belongs to a plugin. If a server doesn't have that plugin, the line says **Plugin missing**, so sync the plugins first.

It takes `files_view` and `files_edit` on each server to sync files, with `plugins_view` and `plugins_edit` so that plugins load again after their config changed. Permissions take `permissions_view` and `permissions_edit`. New groups and their members need `console_view` and `console_input` as well. The owner has all of them.

## Every setting

The file is `carbon/config.webpanel.json`. After a change, run `c.webpanel.loadcfg`.

<ConfigEditor source="webpanel" />

## When it doesn't connect

Through the relay, the panel says what is wrong. If it says the server isn't connected, run `c.webpanel.setrelay` in the server console. It prints `Connected` when everything is fine. The server has to be able to reach `panel.carbon-relay.workers.dev` on port 443.

If Steam says who you are but the server doesn't let you in, your Steam ID has no account there. The panel shows the ID, so you can send it to the owner.

After 10 failed sign-ins, your address has to wait 10 minutes.

If the server says its clock is wrong, set the time of the machine. Steam's answers are only good for 10 minutes.

If you run a copy of this site on a domain of your own, add its address to `Pages` in the config file. Otherwise the server refuses sign-ins from it.

If you copied a server together with its config file, both have the same ID and only one can be connected. Empty `Key` under `Relay` in one of them and run `c.webpanel.loadcfg`. That server then gets a new ID, and everyone signs in with Steam again.

Without the relay, the browser doesn't say why. Check in this order:

1. `c.webpanel.connected` in the server console prints `True`. If not, look for `WebControlPanel couldn't start:` in the log. The reason follows it, most often `The server port isn't set in the config and the relay is off`.
2. The port is open in the firewall, for TCP. With SSH it doesn't need to be.
3. You used this port and not the one for WebRCON.
4. After many quick attempts, wait a few seconds. More than five in five seconds from one address are dropped.
