---
layout: landing
title: Carbon 3.0
description: A Control Panel and a Map Editor in your browser, faster starts, a Carbon without Oxide, and support for Rust's new engine. See what is new and what you have to do.
image: /three/social.jpg
---

<script setup>
import CarbonThree from '@/three/CarbonThree.vue'
</script>

<CarbonThree>
<template #panel>

```console
c.webpanel.setowner 76561198000000000
c.webpanel.setrelay true
c.webpanel.setenabled true
```

</template>
<template #carbon>

<!-- only: carbon -->
```cs
namespace Carbon.Plugins;

[Info("Medic", "You", "1.0.0")]
public class Medic : CarbonPlugin // [!code highlight]
{
	private void OnServerInitialized()
	{
		timer.Every(600f, Remind); // [!code highlight]
	}

	private void Remind()
	{
		foreach (BasePlayer player in BasePlayer.activePlayerList)
		{
			player.ChatMessage("Hurt? Type /heal");
		}
	}

	[ChatCommand("heal"), Permission("medic.heal")] // [!code highlight]
	private void HealCommand(BasePlayer player, string command, string[] args)
	{
		player.Heal(100f);
	}
}
```

</template>
<template #vanilla>

```cs
using Carbon.Components; // [!code highlight]

namespace Carbon.Plugins;

[Info("Medic", "You", "1.0.0")]
public class Medic : VanillaPlugin // [!code highlight]
{
	private Scheduler.Delay _reminder; // [!code highlight]

	private void OnServerInitialized()
	{
		_reminder = Community.Runtime.Scheduler.Every(600f, Remind); // [!code highlight]
	}

	private void Unload() => _reminder?.Destroy(); // [!code highlight]

	private void Remind()
	{
		foreach (BasePlayer player in BasePlayer.activePlayerList)
		{
			player.ChatMessage("Hurt? Type /heal");
		}
	}

	[ChatCommand("heal"), Access("medic.heal")] // [!code highlight]
	private void HealCommand(BasePlayer player, string command, string[] args)
	{
		player.Heal(100f);
	}
}
```

</template>
</CarbonThree>
