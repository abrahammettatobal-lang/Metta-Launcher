package net.minecraft.world.entity.ai.attributes;

public class RangedAttribute extends Attribute {
  private final double min;
  private final double max;

  public RangedAttribute(String key, double base, double min, double max) {
    if (min > max || base < min || base > max) throw new IllegalArgumentException(key);
    this.min = min;
    this.max = max;
  }

  @Override
  public double sanitize(double v) {
    return Math.min(Math.max(v, min), max);
  }
}
