package net.minecraft.world.level;

import net.minecraft.SharedConstants;

public class GameRules {
  public static final Object RULE_KEEPINVENTORY = register("keepInventory", BooleanValue.create(false));
  public static final Object RULE_DAYLIGHT = register("doDaylightCycle", BooleanValue.create(!SharedConstants.DEBUG_FREEZE));
  public static final Object RULE_WEATHER = register("doWeatherCycle", BooleanValue.create(SharedConstants.DEBUG_FREEZE ? true : false));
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
