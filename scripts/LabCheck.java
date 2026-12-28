import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.ZipFile;

/**
 * Arranca las piezas del juego (bloques, objetos, criaturas…) sin abrir ventana ni
 * partida y pregunta por los límites. Lo usa `lab-live.mjs`.
 *
 * Uso: java -Xverify:all -cp juego.jar:… LabCheck.java original.jar modificado.jar [names.txt]
 */
public class LabCheck {
  static final Map<String, String> CLASSES = new HashMap<>();
  /** `clase#nombre` → nombres que le tocan en el juego. */
  static final Map<String, java.util.Set<String>> MEMBERS = new HashMap<>();

  static void read(Path names) throws Exception {
    String owner = "";
    for (String line : Files.readAllLines(names)) {
      if (line.startsWith("#")) continue;
      String[] sides = line.trim().split(" -> ");
      if (sides.length < 2) continue;
      if (!line.startsWith(" ")) {
        owner = sides[0];
        CLASSES.put(owner, sides[1].replace(":", ""));
      } else {
        String member = sides[0].substring(sides[0].lastIndexOf(' ', sides[0].indexOf('(') < 0 ? sides[0].length() : sides[0].indexOf('(')) + 1).replaceAll("\\(.*", "");
        MEMBERS.computeIfAbsent(owner + "#" + member, k -> new java.util.HashSet<>()).add(sides[1]);
      }
    }
  }

  static Class<?> type(String name) throws Exception {
    return Class.forName(CLASSES.getOrDefault(name, name));
  }

  static Object call(String owner, Object self, String name, Object... args) throws Exception {
    java.util.Set<String> names = MEMBERS.getOrDefault(owner + "#" + name, java.util.Set.of(name));
    next:
    for (Method m : type(owner).getDeclaredMethods()) {
      if (java.lang.reflect.Modifier.isStatic(m.getModifiers()) != (self == null) || !names.contains(m.getName()) || m.getParameterCount() != args.length) continue;
      for (int i = 0; i < args.length; i++) {
        Class<?> p = m.getParameterTypes()[i];
        if (!(p == double.class ? args[i] instanceof Double : p.isInstance(args[i]))) continue next;
      }
      m.setAccessible(true);
      return m.invoke(self, args);
    }
    throw new NoSuchMethodException(owner + "." + name);
  }

  static Object field(String owner, String name) throws Exception {
    for (String real : MEMBERS.getOrDefault(owner + "#" + name, java.util.Set.of(name))) {
      for (Field f : type(owner).getDeclaredFields()) {
        if (!f.getName().equals(real)) continue;
        f.setAccessible(true);
        return f.get(null);
      }
    }
    return null;
  }

  /** El atributo que hay dentro de la referencia: los nombres cortos se repiten. */
  static Object unwrap(Object scale) throws Exception {
    Class<?> attribute = type("net.minecraft.world.entity.ai.attributes.Attribute");
    if (attribute.isInstance(scale)) return scale;
    for (Field f : scale.getClass().getDeclaredFields()) {
      if (java.lang.reflect.Modifier.isStatic(f.getModifiers())) continue;
      f.setAccessible(true);
      if (attribute.isInstance(f.get(scale))) return f.get(scale);
    }
    throw new NoSuchFieldException("value");
  }

  static boolean reaches(int x, int y, int z) throws Exception {
    Object at = type("net.minecraft.core.BlockPos").getConstructor(int.class, int.class, int.class).newInstance(x, y, z);
    return (Boolean) call("net.minecraft.world.level.Level", null, "isInSpawnableBounds", at);
  }

  public static void main(String[] args) throws Exception {
    if (args.length > 2) read(Path.of(args[2]));
    java.io.PrintStream out = System.out;
    call("net.minecraft.SharedConstants", null, "tryDetectVersion");
    call("net.minecraft.server.Bootstrap", null, "bootStrap");
    out.println("LAB arranca");
    // Java revisa por completo cada clase cambiada.
    int seen = 0, bad = 0;
    try (ZipFile a = new ZipFile(args[0]); ZipFile b = new ZipFile(args[1])) {
      for (var e : java.util.Collections.list(b.entries())) {
        var was = a.getEntry(e.getName());
        if (!e.getName().endsWith(".class") || was == null || was.getCrc() == new java.util.zip.CRC32() {{ update(b.getInputStream(e).readAllBytes()); }}.getValue()) continue;
        seen++;
        try {
          Class.forName(e.getName().replace(".class", "").replace('/', '.'));
        } catch (VerifyError | ClassFormatError x) {
          bad++;
          out.println("LAB MAL " + e.getName() + " " + x.getMessage().split("\n")[0]);
        } catch (Throwable x) {
          // Las que dibujan necesitan una ventana; ya están revisadas.
        }
      }
    }
    out.println("LAB clases cambiadas: " + seen + ", rotas: " + bad);
    Object scale = field("net.minecraft.world.entity.ai.attributes.Attributes", "SCALE");
    if (scale == null) out.println("LAB esta versión no tiene el atributo scale");
    else {
      out.println("LAB escala 10000000000 → " + call("net.minecraft.world.entity.ai.attributes.RangedAttribute", unwrap(scale), "sanitizeValue", 1e10));
    }
    out.println("LAB /tp a 32000000: " + reaches(32_000_000, 100, 0) + ", a -32000000: " + reaches(0, 100, -32_000_000) + ", a 34000000: " + reaches(34_000_000, 100, 0));
    out.println("LAB /tp a altura 1000000000: " + reaches(0, 1_000_000_000, 0));
    System.exit(bad == 0 ? 0 : 1);
  }
}
