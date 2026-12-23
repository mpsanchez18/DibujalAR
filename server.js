const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);
const PALABRAS = require('./palabras');
app.use(express.static(__dirname + '/public'));

const salas = new Map();
const RONDAS = 2, TIEMPO = 80;
const limpio = t => t.toLowerCase().replace(/ñ/g, '#').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const aviso = (s, texto, tipo = 'info') => io.to(s.id).emit('chat', { texto, tipo });
const estado = s => io.to(s.id).emit('estado', {
  jugadores: s.jugadores.map(j => ({ id: j.id, nombre: j.nombre, puntos: j.puntos, acerto: j.acerto })),
  visitantes: s.visitantes.map(j => ({ id: j.id, nombre: j.nombre })),
  dibuja: s.dibuja, ronda: s.ronda, rondas: RONDAS, jugando: s.jugando
});

function final(s) {
  clearInterval(s.reloj); clearTimeout(s.pausa);
  s.jugando = false; s.dibuja = null; s.palabra = ''; s.seg = 0;
  io.to(s.id).emit('pista', '');
  io.to(s.id).emit('reloj', 0);
  io.to(s.id).emit('borrar');
  const top = [...s.jugadores].sort((a, b) => b.puntos - a.puntos).slice(0, 10)
    .map(j => ({ nombre: j.nombre, puntos: j.puntos }));
  const g = top[0];
  if (g) aviso(s, `Ganó ${g.nombre} con ${g.puntos} puntos`, 'bien');
  io.to(s.id).emit('final', top);
  estado(s);
}

function siguiente(s) {
  clearInterval(s.reloj); clearTimeout(s.pausa);
  if (s.jugadores.length < 2) {
    s.jugando = false; s.dibuja = null; s.palabra = ''; s.seg = 0;
    io.to(s.id).emit('pista', 'Esperando jugadores'); io.to(s.id).emit('reloj', 0); return estado(s);
  }
  if (!s.cola.length) {
    if (s.ronda >= RONDAS) return final(s);
    s.ronda++; s.cola = s.jugadores.map(j => j.id);
  }
  s.dibuja = s.cola.shift();
  s.palabra = PALABRAS[Math.floor(Math.random() * PALABRAS.length)];
  s.trazos = []; s.seg = TIEMPO;
  s.jugadores.forEach(j => j.acerto = false);
  io.to(s.id).emit('borrar');
  io.to(s.id).emit('pista', s.palabra.replace(/\S/g, '_'));
  io.to(s.dibuja).emit('pista', s.palabra);
  io.to(s.id).emit('reloj', s.seg);
  estado(s);
  s.reloj = setInterval(() => { io.to(s.id).emit('reloj', --s.seg); if (s.seg <= 0) terminar(s); }, 1000);
}
function terminar(s) {
  clearInterval(s.reloj);
  aviso(s, `La palabra era: ${s.palabra}`);
  s.palabra = ''; s.dibuja = null; estado(s);
  io.to(s.id).emit('pista', '');
  s.pausa = setTimeout(() => siguiente(s), 4000);
}

io.on('connection', sock => {
  let s, yo;
  sock.on('entrar', ({ nombre, sala } = {}) => {
    if (s) return;
    const id = String(sala || 'patio').slice(0, 20);
    if (!salas.has(id)) salas.set(id, { id, jugadores: [], visitantes: [], cola: [], trazos: [], ronda: 0, palabra: '', jugando: false });
    s = salas.get(id);
    yo = { id: sock.id, nombre: String(nombre || 'Anónimo').slice(0, 16), puntos: 0, acerto: false };
    sock.join(id);
    if (s.jugando) {
      yo.visitante = true; s.visitantes.push(yo);
      sock.emit('rol', 'visitante');
      sock.emit('pista', s.palabra ? s.palabra.replace(/\S/g, '_') : '');
      s.trazos.forEach(t => sock.emit('trazo', t));
    } else {
      yo.visitante = false; s.jugadores.push(yo); sock.emit('rol', 'jugador');
    }
    aviso(s, `${yo.nombre} entró a la sala`);
    estado(s);
  });
  sock.on('empezar', () => {
    if (!s || s.jugando || yo.visitante || s.jugadores.length < 2) return;
    s.jugando = true; s.ronda = 0; s.cola = []; s.jugadores.forEach(j => j.puntos = 0);
    siguiente(s);
  });
  sock.on('reiniciar', () => {
    if (!s || s.jugando || yo.visitante) return;
    const participantes = s.jugadores.length + s.visitantes.length;
    if (participantes < 2) return;
    clearInterval(s.reloj); clearTimeout(s.pausa);
    s.visitantes.forEach(v => { v.visitante = false; v.puntos = 0; v.acerto = false; s.jugadores.push(v); });
    s.visitantes = [];
    s.jugadores.forEach(j => { j.puntos = 0; j.acerto = false; j.visitante = false; });
    s.jugando = false; s.ronda = 0; s.cola = []; s.trazos = []; s.palabra = ''; s.dibuja = null; s.seg = TIEMPO;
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
    if (s.palabra && (sock.id === s.dibuja || yo.acerto)) return sock.emit('chat', { texto: 'No podés escribir: ya sabés la palabra', tipo: 'info' });
    if (s.palabra && limpio(texto) === limpio(s.palabra)) {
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
