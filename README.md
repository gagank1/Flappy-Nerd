# Blinky Bird

A full-screen, single-gap browser flyer with blink, keyboard, and touch controls.

## Play locally

```bash
cd web-pixi
npm ci
npm run dev
```

Open <http://localhost:5173>. Select **Enable blink controls** and allow the front camera, or tap the playfield or press Space or Up Arrow to fly.

## Run with Docker

```bash
docker build -t flappy-nerd .
docker run -it --rm -p 8080:80 flappy-nerd
```

Open <http://localhost:8080>. Blinky Bird prefers WebGPU and falls back to WebGL.

Blink controls require localhost or HTTPS. [Development guide, camera setup, and measurements](web-pixi/README.md)
