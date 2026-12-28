# Juego de mentira para probar el Laboratorio

`lab.jar` no contiene nada de Mojang: son clases propias que registran cosas con
la misma forma que el juego (mismos nombres de clases y funciones), para probar
la lectura de las listas completas. Para rehacerlo:

```bash
cd src-tauri/fixtures/lab
javac --release 17 -d /tmp/lab $(find src -name "*.java") && jar --create --no-manifest --date 2024-01-01T00:00:00Z --file lab.jar -C /tmp/lab .
```
