package net.minecraft.world.entity.ai.attributes;

public class Attribute {
  public double sanitize(double v) {
    return v;
  }

  public Attribute setSyncable(boolean on) {
    return this;
  }
}
