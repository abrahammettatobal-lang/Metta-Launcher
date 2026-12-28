package net.minecraft.world.entity;

public enum MobCategory {
  MONSTER("monster", 70, false, false, 128),
  CREATURE("creature", 10, true, true, 128);

  MobCategory(String name, int max, boolean friendly, boolean persistent, int despawn) {}
}
