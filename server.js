const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);
const PALABRAS = require('./palabras');
app.use(express.static(__dirname + '/public'));

const salas = new Map();
const RONDAS = 2, TIEMPO = 80;
const MAX_JUGADORES_LIBRE = 10, VICTORIAS_PARA_GANAR = 4;
const limpio = t => t.toLowerCase().replace(/ñ/g, '#').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const elegirPalabra = s => {
  const disponibles = PALABRAS.filter(p => !s.usadas.includes(limpio(p)));
  if (!disponibles.length) return null;
  const palabra = disponibles[Math.floor(Math.random() * disponibles.length)];
  s.usadas.push(limpio(palabra));
  return palabra;
};
const aviso = (s, texto, tipo = 'info') => io.to(s.id).emit('chat', { texto, tipo });
const estado = s => io.to(s.id).emit('estado', {
  jugadores: s.jugadores.map(j => ({ id: j.id, nombre: j.nombre, puntos: j.puntos, acerto: j.acerto, equipo: j.equipo })),
  visitantes: s.visitantes.map(j => ({ id: j.id, nombre: j.nombre })),
  modo: s.modo, dibuja: s.dibuja, ronda: s.ronda, rondas: RONDAS, jugando: s.jugando,
  equipoTurno: s.equipoTurno, victorias: s.victorias
});

function asignarEquipo(s, jugador) {
  const cantidad = equipo => s.jugadores.filter(j => j.equipo === equipo).length;
  const a = cantidad('A'), b = cantidad('B');
  jugador.equipo = a === b ? (Math.random() < 0.5 ? 'A' : 'B') : a < b ? 'A' : 'B';
}

function siguienteDibujante(s, equipo) {
  const disponibles = s.jugadores.filter(j => j.equipo === equipo).map(j => j.id);
  s.rotacion[equipo] = s.rotacion[equipo].filter(id => disponibles.includes(id));
  if (!s.rotacion[equipo].length) {
    s.rotacion[equipo] = disponibles.sort(() => Math.random() - 0.5);
  }
  return s.rotacion[equipo].shift();
}

function final(s) {
  clearInterval(s.reloj); clearTimeout(s.pausa);
  s.jugando = false; s.dibuja = null; s.palabra = ''; s.seg = 0;
  io.to(s.id).emit('pista', '');
  io.to(s.id).emit('reloj', 0);
  io.to(s.id).emit('borrar');
  if (s.modo === 'equipos') {
    const ganador = s.victorias.A >= VICTORIAS_PARA_GANAR ? 'A' : 'B';
    aviso(s, `Ganó el equipo ${ganador}`, 'bien');
    io.to(s.id).emit('final', { modo: 'equipos', ganador, victorias: s.victorias });
  } else {
    const top = [...s.jugadores].sort((a, b) => b.puntos - a.puntos).slice(0, 10)
      .map(j => ({ nombre: j.nombre, puntos: j.puntos }));
    const g = top[0];
    if (g) aviso(s, `Ganó ${g.nombre} con ${g.puntos} puntos`, 'bien');
    io.to(s.id).emit('final', { modo: 'libre', top });
  }
  estado(s);
}

function siguiente(s) {
  clearInterval(s.reloj); clearTimeout(s.pausa);
  if (s.jugadores.length < 2) {
    s.jugando = false; s.dibuja = null; s.palabra = ''; s.seg = 0;
    io.to(s.id).emit('pista', 'Esperando jugadores'); io.to(s.id).emit('reloj', 0); return estado(s);
  }
  if (s.modo === 'equipos') {
    if (!s.equipoTurno) s.equipoTurno = Math.random() < 0.5 ? 'A' : 'B';
    s.dibuja = siguienteDibujante(s, s.equipoTurno);
    if (!s.dibuja) return final(s);
  } else if (!s.cola.length) {
    if (s.ronda >= RONDAS) return final(s);
    s.ronda++; s.cola = s.jugadores.map(j => j.id);
    s.dibuja = s.cola.shift();
  } else {
    s.dibuja = s.cola.shift();
  }
  s.palabra = elegirPalabra(s);
  if (!s.palabra) return final(s);
  s.trazos = []; s.seg = TIEMPO;
  s.jugadores.forEach(j => j.acerto = false);
  io.to(s.id).emit('borrar');
  io.to(s.id).emit('pista', s.palabra.replace(/\S/g, '_'));
  io.to(s.dibuja).emit('pista', s.palabra);
  io.to(s.id).emit('reloj', s.seg);
  estado(s);
  s.reloj = setInterval(() => { io.to(s.id).emit('reloj', --s.seg); if (s.seg <= 0) terminar(s); }, 1000);
}
function terminar(s, acertada = false) {
  clearInterval(s.reloj);
  aviso(s, `La palabra era: ${s.palabra}`);
  if (s.modo === 'equipos') {
    const equipoActual = s.equipoTurno;
    if (acertada) {
      s.victorias[equipoActual]++;
      if (s.victorias[equipoActual] >= VICTORIAS_PARA_GANAR ||
          s.victorias.A + s.victorias.B >= 7) return final(s);
    } else {
      s.equipoTurno = equipoActual === 'A' ? 'B' : 'A';
    }
  }
  s.palabra = ''; s.dibuja = null; estado(s);
  io.to(s.id).emit('pista', '');
  s.pausa = setTimeout(() => siguiente(s), 4000);
}

io.on('connection', sock => {
  let s, yo;
  sock.on('entrar', ({ nombre, sala, modo } = {}) => {
    if (s) return;
    const id = String(sala || 'patio').slice(0, 20);
    if (!salas.has(id)) salas.set(id, {
      id, modo: modo === 'equipos' ? 'equipos' : 'libre', jugadores: [], visitantes: [],
      cola: [], trazos: [], ronda: 0, palabra: '', usadas: [], jugando: false,
      equipoTurno: null, victorias: { A: 0, B: 0 }, rotacion: { A: [], B: [] }
    });
    s = salas.get(id);
    yo = { id: sock.id, nombre: String(nombre || 'Anónimo').slice(0, 16), puntos: 0, acerto: false };
    if (s.modo === 'libre' && s.jugadores.length + s.visitantes.length >= MAX_JUGADORES_LIBRE) {
      sock.emit('entradaRechazada', 'Esta sala llegó al límite de 10 participantes del modo todos contra todos.');
      s = null; yo = null; return;
    }
    sock.join(id); sock.emit('config', { modo: s.modo });
    if (s.jugando) {
      yo.visitante = true; s.visitantes.push(yo);
      sock.emit('rol', 'visitante');
      sock.emit('pista', s.palabra ? s.palabra.replace(/\S/g, '_') : '');
      s.trazos.forEach(t => sock.emit('trazo', t));
    } else {
      yo.visitante = false; s.jugadores.push(yo); sock.emit('rol', 'jugador');
      if (s.modo === 'equipos') asignarEquipo(s, yo);
    }
    aviso(s, `${yo.nombre} entró a la sala`);
    estado(s);
  });
  sock.on('empezar', () => {
    if (!s || s.jugando || yo.visitante || s.jugadores.length < 2) return;
    s.jugando = true; s.ronda = 0; s.cola = []; s.usadas = []; s.jugadores.forEach(j => j.puntos = 0);
    s.equipoTurno = null; s.victorias = { A: 0, B: 0 }; s.rotacion = { A: [], B: [] };
    if (s.modo === 'equipos' && (!s.jugadores.some(j => j.equipo === 'A') || !s.jugadores.some(j => j.equipo === 'B'))) {
      s.jugando = false; return;
    }
    siguiente(s);
  });
  sock.on('reiniciar', () => {
    if (!s || s.jugando || yo.visitante) return;
    const participantes = s.jugadores.length + s.visitantes.length;
    if (participantes < 2) return;
    clearInterval(s.reloj); clearTimeout(s.pausa);
    s.visitantes.forEach(v => { v.visitante = false; v.puntos = 0; v.acerto = false; s.jugadores.push(v); });
    s.visitantes = [];
    if (s.modo === 'equipos') {
      s.jugadores.forEach(j => { delete j.equipo; });
      s.jugadores.forEach(j => asignarEquipo(s, j));
    }
    s.jugadores.forEach(j => { j.puntos = 0; j.acerto = false; j.visitante = false; });
    s.jugando = false; s.ronda = 0; s.cola = []; s.trazos = []; s.palabra = ''; s.dibuja = null; s.seg = TIEMPO; s.usadas = [];
    s.equipoTurno = null; s.victorias = { A: 0, B: 0 }; s.rotacion = { A: [], B: [] };
    s.jugadores.forEach(j => io.to(j.id).emit('rol', 'jugador'));
    io.to(s.id).emit('borrar'); io.to(s.id).emit('pista', 'Esperando jugadores'); io.to(s.id).emit('reloj', TIEMPO);
    io.to(s.id).emit('reiniciado'); estado(s);
  });
  sock.on('trazo', t => {
    if (!s || yo.visitante || s.dibuja !== sock.id || !t || s.trazos.length > 20000) return;
    s.trazos.push(t); sock.to(s.id).emit('trazo', t);
  });
  sock.on('borrar', () => { if (s && !yo.visitante && s.dibuja === sock.id) { s.trazos = []; io.to(s.id).emit('borrar'); } });
  sock.on('chat', msg => {
    if (!s || yo.visitante) return;
    const texto = String(msg || '').slice(0, 80).trim();
    if (!texto) return;
    if (s.modo === 'equipos' && s.jugando &&
        (yo.equipo !== s.equipoTurno || sock.id === s.dibuja)) {
      return sock.emit('chat', { texto: yo.equipo !== s.equipoTurno ? 'Es el turno del otro equipo; esperá.' : 'Te toca dibujar: no podés adivinar.', tipo: 'info' });
    }
    if (s.palabra && (sock.id === s.dibuja || yo.acerto)) return sock.emit('chat', { texto: 'No podés escribir: ya sabés la palabra', tipo: 'info' });
    if (s.palabra && limpio(texto) === limpio(s.palabra)) {
      if (s.modo === 'equipos') {
        aviso(s, `¡El equipo ${s.equipoTurno} acertó!`, 'bien');
        return terminar(s, true);
      }
      yo.acerto = true; yo.puntos += 50 + s.seg * 5;
      const d = s.jugadores.find(j => j.id === s.dibuja); if (d) d.puntos += 50;
      aviso(s, `${yo.nombre} adivinó la palabra`, 'bien'); estado(s);
      if (s.jugadores.every(j => j.id === s.dibuja || j.acerto)) terminar(s);
    } else aviso(s, `${yo.nombre}: ${texto}`, 'msg');
  });
  sock.on('disconnect', () => {
    if (!s) return;
    s.jugadores = s.jugadores.filter(j => j !== yo);
    s.visitantes = s.visitantes.filter(j => j !== yo);
    s.cola = s.cola.filter(i => i !== sock.id);
    if (!s.jugadores.length && !s.visitantes.length) { clearInterval(s.reloj); clearTimeout(s.pausa); return salas.delete(s.id); }
    aviso(s, `${yo.nombre} se fue`);
    if (s.jugando && (s.dibuja === sock.id || s.jugadores.length < 2)) siguiente(s); else estado(s);
  });
});
http.listen(process.env.PORT || 3000, () => console.log('Abrí http://localhost:' + (process.env.PORT || 3000)));
