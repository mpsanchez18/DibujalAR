const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);
const PALABRAS = require('./palabras');
app.use(express.static(__dirname + '/public'));

const salas = new Map();
const RONDAS = 3, TIEMPO = 80;
const limpio = t => t.toLowerCase().replace(/ñ/g, '#').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const aviso = (s, texto, tipo = 'info') => io.to(s.id).emit('chat', { texto, tipo });
const estado = s => io.to(s.id).emit('estado', {
  jugadores: s.jugadores.map(j => ({ id: j.id, nombre: j.nombre, puntos: j.puntos, acerto: j.acerto })),
  dibuja: s.dibuja, ronda: s.ronda, rondas: RONDAS, jugando: s.jugando
});

function siguiente(s) {
  clearInterval(s.reloj); clearTimeout(s.pausa);
  if (s.jugadores.length < 2) { s.jugando = false; s.dibuja = null; s.palabra = ''; io.to(s.id).emit('pista', 'Esperando jugadores'); return estado(s); }
  if (!s.cola.length) {
    if (s.ronda >= RONDAS) {
      const g = [...s.jugadores].sort((a, b) => b.puntos - a.puntos)[0];
      aviso(s, `Ganó ${g.nombre} con ${g.puntos} puntos`, 'bien');
      s.jugando = false; s.dibuja = null; s.palabra = ''; return estado(s);
    }
    s.ronda++; s.cola = s.jugadores.map(j => j.id);
  }
  s.dibuja = s.cola.shift();
  s.palabra = PALABRAS[Math.floor(Math.random() * PALABRAS.length)];
  s.trazos = []; s.seg = TIEMPO;
  s.jugadores.forEach(j => j.acerto = false);
  io.to(s.id).emit('borrar');
  io.to(s.id).emit('pista', s.palabra.replace(/\S/g, '_'));
  io.to(s.dibuja).emit('pista', s.palabra);
  estado(s);
  s.reloj = setInterval(() => { io.to(s.id).emit('reloj', --s.seg); if (s.seg <= 0) terminar(s); }, 1000);
}
function terminar(s) {
  clearInterval(s.reloj);
  aviso(s, `La palabra era: ${s.palabra}`);
  s.palabra = ''; s.dibuja = null; estado(s);
  s.pausa = setTimeout(() => siguiente(s), 4000);
}

io.on('connection', sock => {
  let s, yo;
  sock.on('entrar', ({ nombre, sala } = {}) => {
    if (s) return;
    const id = String(sala || 'patio').slice(0, 20);
    if (!salas.has(id)) salas.set(id, { id, jugadores: [], cola: [], trazos: [], ronda: 0, palabra: '' });
    s = salas.get(id);
    yo = { id: sock.id, nombre: String(nombre || 'Anónimo').slice(0, 16), puntos: 0, acerto: false };
    s.jugadores.push(yo); sock.join(id);
    if (s.jugando) { s.cola.push(sock.id); sock.emit('pista', s.palabra.replace(/\S/g, '_')); s.trazos.forEach(t => sock.emit('trazo', t)); }
    aviso(s, `${yo.nombre} entró a la sala`);
    estado(s);
  });
  sock.on('empezar', () => {
    if (!s || s.jugando || s.jugadores.length < 2) return;
    s.jugando = true; s.ronda = 0; s.cola = []; s.jugadores.forEach(j => j.puntos = 0);
    siguiente(s);
  });
  sock.on('trazo', t => {
    if (!s || s.dibuja !== sock.id || !t || s.trazos.length > 20000) return;
    s.trazos.push(t); sock.to(s.id).emit('trazo', t);
  });
  sock.on('borrar', () => { if (s && s.dibuja === sock.id) { s.trazos = []; io.to(s.id).emit('borrar'); } });
  sock.on('chat', msg => {
    if (!s) return;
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
    s.cola = s.cola.filter(i => i !== sock.id);
    if (!s.jugadores.length) { clearInterval(s.reloj); clearTimeout(s.pausa); return salas.delete(s.id); }
    aviso(s, `${yo.nombre} se fue`);
    if (s.jugando && (s.dibuja === sock.id || s.jugadores.length < 2)) siguiente(s); else estado(s);
  });
});
http.listen(process.env.PORT || 3000, () => console.log('Abrí http://localhost:' + (process.env.PORT || 3000)));
