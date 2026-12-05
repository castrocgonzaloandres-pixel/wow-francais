# WoW Français

Busca una quest de WoW Forever en Wowhead (en francés), la divide en frases y te deja estudiarla con tarjetas: audio, palabras clicables a WordReference, traducción (MyMemory) y escritura de oído.

## Probar en local
    npm install
    npm start        # http://localhost:3000

## Railway
1. Sube esta carpeta a un repo de GitHub.
2. En Railway: New Project → Deploy from GitHub repo. Detecta Node y usa `npm start`.
3. En Settings → Networking, genera un dominio público.
4. (Opcional) Variable `MYMEMORY_EMAIL` con tu correo: sube el límite diario de MyMemory.

## Si algo falla
La búsqueda y la extracción del texto leen páginas de Wowhead (no hay API oficial). Si Wowhead cambia su formato o bloquea al servidor, ajusta `/api/search` y `section()` en `server.js`. Mientras tanto, el recuadro "pega el texto a mano" siempre funciona.
