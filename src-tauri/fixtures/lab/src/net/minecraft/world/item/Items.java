package net.minecraft.world.item;

public class Items {
  public static final Object ENDER_PEARL = register("ender_pearl", new Properties().stacksTo(16));
  public static final Object IRON_SWORD = register("iron_sword", new Properties().sword(ToolMaterial.IRON, 3.0F, -2.4F));

  private static Object register(String id, Properties p) {
    return p;
  }

  public static class Properties {
    public Properties stacksTo(int n) {
      return this;
    }

    public Properties sword(ToolMaterial m, float damage, float speed) {
      return this;
    }
  }
}
