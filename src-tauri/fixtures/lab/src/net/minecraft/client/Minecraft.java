package net.minecraft.client;

import net.minecraft.world.entity.ai.attributes.Attribute;
import net.minecraft.world.entity.ai.attributes.Attributes;

public class Minecraft {
  /** Pide una escala enorme y enseña lo que deja el juego. */
  public static void main(String[] args) {
    Attribute scale = Attributes.SCALE;
    System.out.println(scale.sanitize(1.0E10) + " " + scale.sanitize(1.0E-9));
  }
}
