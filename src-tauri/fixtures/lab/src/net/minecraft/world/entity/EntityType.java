package net.minecraft.world.entity;

public class EntityType {
  public static final EntityType ZOMBIE = register("zombie", Builder.of(EntityType::new, MobCategory.MONSTER).sized(0.6F, 1.95F).eyeHeight(1.74F).clientTrackingRange(8));

  private static EntityType register(String id, Builder b) {
    return new EntityType();
  }

  public static class Builder {
    public static Builder of(java.util.function.Supplier<EntityType> make, MobCategory category) {
      return new Builder();
    }

    public Builder sized(float w, float h) {
      return this;
    }

    public Builder eyeHeight(float h) {
      return this;
    }

    public Builder clientTrackingRange(int chunks) {
      return this;
    }
  }
}
