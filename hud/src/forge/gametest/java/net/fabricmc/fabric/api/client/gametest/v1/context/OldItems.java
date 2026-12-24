package net.fabricmc.fabric.api.client.gametest.v1.context;

/** The tests' commands say what is in an item as 1.21.4 does; the versions before write it otherwise. */
final class OldItems {
	private OldItems() {}

	static String command(String command) {
		//#if MC < 1.21.4
		//$ command = command.replace("red_bundle", "bundle").replaceAll("custom_model_data=\\{floats:\\[(\\d+)(?:\\.0)?f]}", "custom_model_data=$1")
		//$ 	.replaceAll("custom_model_data\":\\{floats:\\[(\\d+)f]}", "custom_model_data\":$1");
		//#endif
		//#if MC < 1.21.2 && MC >= 1.21
		//$ command = command.replace("minecraft:max_health", "minecraft:generic.max_health");
		//#endif
		//#if MC < 1.21
		//$ command = command.replaceAll("attributes:\\[\\{id:\"minecraft:max_health\",base:(\\d+)}]", "Attributes:[{Name:\"generic.max_health\",Base:$1.0}]");
		//#endif
		//#if MC < 1.21.5 && MC >= 1.20.5
		//$ command = command.replaceAll("enchantments=(\\{[^}]*})", "enchantments={levels:$1}");
		//#endif
		//#if MC < 1.20.5
		//$ // a tag instead of components, and "Count" as a byte
		//$ command = command.replace("\"minecraft:custom_model_data\":", "CustomModelData:").replace("\"minecraft:damage\":", "Damage:")
		//$ 	.replaceAll("\"minecraft:custom_data\":\\{(\\w+:\\{[^}]*})}", "$1")
		//$ 	.replaceAll(",count:(\\d+),components:\\{", ",Count:$1b,tag:{");
		//$ command = command.replaceAll("\\[(?:minecraft:)?damage=(\\d+)]", "{Damage:$1}")
		//$ 	.replaceAll("\\[custom_model_data=(\\d+)]", "{CustomModelData:$1}")
		//$ 	.replaceAll("\\[enchantments=\\{\"([a-z_:]+)\":(\\d+)}]", "{Enchantments:[{id:\"$1\",lvl:$2s}]}")
		//$ 	.replaceAll("\\[container=\\[(.*)]](?=$| )", "{BlockEntityTag:{Items:[$1]}}")
		//$ 	.replaceAll("\\{slot:(\\d+),item:\\{id:(\"[a-z_:]+\"),count:(\\d+)}}", "{Slot:$1b,id:$2,Count:$3b}")
		//$ 	.replaceAll("\\[(?:minecraft:)?bundle_contents=\\[(.*)]](?=$| )", "{Items:[$1]}")
		//$ 	.replaceAll("\\{id:(\"[a-z_:]+\"),count:(\\d+)}", "{id:$1,Count:$2b}")
		//$ 	.replaceAll("(Slot:\\d+b,id:\"[a-z_:]+\"),count:(\\d+)", "$1,Count:$2b");
		//#endif
		//#if MC < 1.20.5 && MC >= 1.20.2
		//$ command = command.replaceAll("\\[potion_contents=\\{custom_effects:\\[\\{id:(\"[a-z_:]+\"),duration:(\\d+),amplifier:(\\d+)}]}]", "{custom_potion_effects:[{id:$1,duration:$2,amplifier:$3b}]}");
		//#endif
		//#if MC < 1.20.2
		//$ var potion = java.util.regex.Pattern.compile("\\[potion_contents=\\{custom_effects:\\[\\{id:\"([a-z_:]+)\",duration:(\\d+),amplifier:(\\d+)}]}]").matcher(command);
		//$ command = potion.replaceAll(m -> "{CustomPotionEffects:[{Id:" + net.minecraft.world.effect.MobEffect.getId(net.minecraft.core.registries.BuiltInRegistries.MOB_EFFECT.get(new net.minecraft.resources.ResourceLocation(m.group(1)))) + ",Duration:" + m.group(2) + ",Amplifier:" + m.group(3) + "b}]}");
		//#endif
		return command;
	}
}
