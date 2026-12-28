package net.minecraft.world.entity.monster;

import net.minecraft.world.entity.ai.attributes.AttributeSupplier;
import net.minecraft.world.entity.ai.attributes.Attributes;

public class Zombie {
  public static AttributeSupplier.Builder createAttributes() {
    return new AttributeSupplier.Builder().add(Attributes.MAX_HEALTH, 35.0).add(Attributes.SCALE);
  }

  public static double otherThing() {
    return 7.0;
  }
}
