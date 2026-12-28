package net.minecraft.world.item;

public record ToolMaterial(Object tag, int durability, float speed, float damage, int enchantable, Object repair) {
  public static final ToolMaterial IRON = new ToolMaterial(null, 250, 6.0F, 2.0F, 14, null);
}
