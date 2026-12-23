# DibujalAR: mejoras

## Contexto
Juego web multijugador de dibujar y adivinar con palabras argentinas. Node.js, Express y Socket.IO.

- `server.js`: salas, turnos, puntajes y chat (el servidor manda)
- `public/index.html`: interfaz, estilos y lógica del cliente
- `palabras.js`: lista de palabras
- Ejecutar con `npm install` y `npm start`, en `http://localhost:3000`

## Mejoras

### 1. Top 10 al final
- [ ] Al terminar la partida, mostrar a todos un pop-up con posición, nombre y puntos.
- [ ] Ordenar de mayor a menor, máximo 10 (si hay menos, mostrar todos).
- [ ] Se puede cerrar.

### 2. Reiniciar partida
- [ ] Al finalizar, mostrar el botón "Reiniciar partida" en el pop-up y en la barra superior.
- [ ] Lo puede tocar cualquier jugador, no un visitante.
- [ ] Reinicia puntajes, rondas, lienzo, pista y reloj, y cierra el pop-up en todos.
- [ ] Los visitantes pasan a ser jugadores.
- [ ] Requiere al menos 2 participantes.

### 3. Dos rondas
- [ ] Cambiar de 3 a 2 rondas. En cada ronda, cada jugador dibuja una vez.

### 4. Responsive para celular
- [ ] Usable desde 360 px de ancho, sin scroll horizontal.
- [ ] Orden: reloj y pista, lienzo, chat y entrada, jugadores.
- [ ] Se dibuja con el dedo sin que la página se desplace.
- [ ] El teclado abierto no debe tapar la entrada del chat.
- [ ] Botones táctiles de al menos 44 px.

### 5. Visitantes
- [ ] Quien entra con la partida empezada queda como visitante.
- [ ] Ve el dibujo actual, los puntajes y el chat, pero no dibuja, adivina, escribe ni suma puntos.
- [ ] No recibe la palabra y no entra en los turnos.
- [ ] Mostrar el cartel "Estás mirando: vas a jugar en la próxima partida".
- [ ] Validar estas restricciones en el servidor, no solo en la interfaz.
- [ ] Un jugador que se desconecta y vuelve durante la partida entra como visitante.

### Corrección
- [ ] Al terminar la partida, limpiar la pista (hoy quedan los guiones en pantalla).

### 6. Modos de juego
- Todos contra todos: máximo 10 participantes por sala.
- Dos equipos: la sala asigna los equipos automáticamente y los mantiene equilibrados.
- El primer equipo y su primer dibujante se eligen al azar.
- Solo el equipo del turno puede adivinar; el equipo que espera no puede escribir.
- Si aciertan, suman una victoria y sigue el mismo equipo con otro dibujante. Si se acaba el tiempo, juega el otro equipo.
- Los dibujantes rotan por todos los integrantes de su equipo antes de repetir.
- Gana el primer equipo que llega a 4 victorias (al mejor de 7).

## Restricciones
- Mantener nombre, estilo, idioma (español rioplatense) y archivo `LICENSE`.
- No agregar frameworks ni base de datos.

## Verificación
Probar con 3 pestañas: dos jugadores empiezan y la tercera entra después como visitante. Completar las 2 rondas, ver el pop-up, reiniciar y confirmar que las 3 juegan. Revisar también en vista de celular.
