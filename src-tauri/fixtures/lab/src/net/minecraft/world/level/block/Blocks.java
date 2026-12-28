package net.minecraft.world.level.block;

public class Blocks {
  public static final Object STONE = register("stone", new Properties().strength(1.5F, 6.0F));
  public static final Object ICE = register("ice", new Properties().friction(0.98F).strength(0.5F));
  public static final Object OAK_LEAVES = register("oak_leaves", leavesProperties());

  private static Properties leavesProperties() {
    return new Properties().strength(0.2F);
  }

  private static Object register(String id, Properties p) {
    return p;
  }

  public static class Properties {
    public Properties strength(float both) {
      return this;
    }

    public Properties strength(float hardness, float resistance) {
      return this;
    }

    public Properties friction(float f) {
      return this;
    }
  }
}
