package net.minecraft.world.level;

public class GameRules {
  public static final Object RULE_KEEPINVENTORY = register("keepInventory", BooleanValue.create(false));
  public static final Object RULE_MAX_ENTITY_CRAMMING = register("maxEntityCramming", IntegerValue.create(24));

  private static Object register(String id, Object type) {
    return type;
  }

  public static class BooleanValue {
    static Object create(boolean v) {
      return v;
    }
  }

  public static class IntegerValue {
    static Object create(int v) {
      return v;
    }
  }
}
