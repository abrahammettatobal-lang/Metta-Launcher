package net.minecraft.world.entity.ai.attributes;

public class Attributes {
  public static final Attribute MAX_HEALTH = register("max_health", new RangedAttribute("attribute.name.max_health", 20.0, 1.0, 1024.0).setSyncable(true));
  public static final Attribute SCALE = register("scale", new RangedAttribute("attribute.name.scale", 1.0, 0.0625, 16.0).setSyncable(true));

  private static Attribute register(String id, Attribute a) {
    return a;
  }
}
