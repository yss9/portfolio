// Screen coordinates passed by the UI are CSS pixels, with the origin at the upper left.
// Simulation textures use the ordinary bottom-left WebGL convention.
const shaderHeader = '#version 300 es\nprecision highp float;\n';

const screenVertex = shaderHeader + `
out vec2 uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// Signed values use byte 128 for zero so the low-resolution simulation also works on
// devices without floating-point render targets. Velocity is in units of 360 CSS px/s.
const packField = `
vec2 unpackVector(vec2 v) { return (v * 255.0 - 128.0) / 127.0; }
vec2 packVector(vec2 v) { return (clamp(v, -1.0, 1.0) * 127.0 + 128.0) / 255.0; }
float unpackScalar(float v) { return (v * 255.0 - 128.0) / 127.0; }
float packScalar(float v) { return (clamp(v, -1.0, 1.0) * 127.0 + 128.0) / 255.0; }
`;

const transportFragment = shaderHeader + packField + `
in vec2 uv;
out vec4 field;
uniform sampler2D previous;
uniform vec2 screen;
uniform vec2 texel;
uniform float dt;
uniform vec4 strokes[8];
uniform vec2 drives[8];
uniform int count;
void main() {
  vec2 motion = unpackVector(texture(previous, uv).rg);
  vec2 upstream = uv - motion * (360.0 * dt) / screen;
  vec4 carried = texture(previous, upstream);
  vec2 velocity = unpackVector(carried.rg) * exp(-2.2 * dt);
  float dye = max(0.0, carried.b * exp(-2.25 * dt) - dt * 0.03);
  vec2 horizontal = vec2(texel.x, 0.0), vertical = vec2(0.0, texel.y);
  float east = texture(previous, upstream + horizontal).b;
  float west = texture(previous, upstream - horizontal).b;
  float north = texture(previous, upstream + vertical).b;
  float south = texture(previous, upstream - vertical).b;
  // A little diffusion and circulation let an old impulse fold into a new stroke.
  dye = mix(dye, (east + west + north + south) * 0.25, min(0.16, dt * 4.0));
  velocity += vec2(north - south, west - east) * (4.2 * dt);
  vec2 position = uv * screen;
  for (int i = 0; i < 8; i++) {
    if (i >= count) break;
    vec2 start = strokes[i].xy, segment = strokes[i].zw - start;
    float fraction = clamp(dot(position-start, segment) / max(1.0, dot(segment, segment)), 0.0, 1.0);
    float speed = drives[i].x, lengthPx = max(1.0, length(segment));
    float radius = clamp(min(screen.x, screen.y) * 0.043 + speed * 0.015, 20.0, 51.0);
    vec2 direction = segment / lengthPx, normal = vec2(-direction.y, direction.x);
    // Alternating pressure along the path sheds small rotating impulses from each side.
    // Their size follows the local input speed; the transported dye carries them on.
    float phase = (drives[i].y + fraction * lengthPx) / max(15.0, radius * 0.39);
    float turn = sin(phase + 0.65 * sin(phase * 0.52));
    vec2 centre = start + fraction * segment + normal * (radius * 0.10 * turn);
    vec2 offset = position - centre;
    radius *= 0.98 + 0.072 * turn;
    float distance2 = dot(offset, offset) / (radius * radius);
    float impulse = exp(-distance2 * 1.3);
    vec2 vortex = (position - strokes[i].zw) / radius + direction * 0.38 - normal * (0.55 * turn);
    vec2 eddy = vec2(-vortex.y, vortex.x) * exp(-dot(vortex,vortex) * 1.2);
    velocity = mix(velocity, direction * min(0.80, speed / 640.0) + normal * (0.19 * turn)
                   + (0.38 + 0.64 * turn) * eddy, impulse * 0.64);
    dye = max(dye, impulse * clamp(0.68 + speed / 1250.0, 0.68, 1.0));
  }
  field = vec4(packVector(velocity), clamp(dye, 0.0, 1.0), 1.0);
}`;

const divergenceFragment = shaderHeader + packField + `
in vec2 uv;
out vec4 pressure;
uniform sampler2D velocity;
uniform vec2 texel;
void main() {
  vec2 x = vec2(texel.x, 0.0), y = vec2(0.0, texel.y);
  float dx = unpackScalar(texture(velocity, uv+x).r) - unpackScalar(texture(velocity, uv-x).r);
  float dy = unpackScalar(texture(velocity, uv+y).g) - unpackScalar(texture(velocity, uv-y).g);
  pressure = vec4(packScalar(0.0), packScalar((dx + dy) * 0.5), 0.0, 1.0);
}`;

const jacobiFragment = shaderHeader + packField + `
in vec2 uv;
out vec4 pressure;
uniform sampler2D previous;
uniform vec2 texel;
void main() {
  vec2 x = vec2(texel.x, 0.0), y = vec2(0.0, texel.y);
  float neighbours = unpackScalar(texture(previous, uv+x).r) + unpackScalar(texture(previous, uv-x).r)
                   + unpackScalar(texture(previous, uv+y).r) + unpackScalar(texture(previous, uv-y).r);
  float source = texture(previous, uv).g;
  pressure = vec4(packScalar((neighbours-unpackScalar(source))*0.25), source, 0.0, 1.0);
}`;

const projectionFragment = shaderHeader + packField + `
in vec2 uv;
out vec4 field;
uniform sampler2D flow;
uniform sampler2D pressure;
uniform vec2 texel;
void main() {
  vec2 x = vec2(texel.x, 0.0), y = vec2(0.0, texel.y);
  vec2 gradient = vec2(unpackScalar(texture(pressure, uv+x).r) - unpackScalar(texture(pressure, uv-x).r),
                       unpackScalar(texture(pressure, uv+y).r) - unpackScalar(texture(pressure, uv-y).r));
  vec4 incoming = texture(flow, uv);
  field = vec4(packVector(unpackVector(incoming.rg) - 0.5 * gradient), incoming.b, 1.0);
}`;

const maskCode = `
float exposed(float dye) {
  float variation = sin(gl_FragCoord.x * 0.077 + gl_FragCoord.y * 0.091) * 0.008;
  return smoothstep(0.225 + variation, 0.295 + variation, dye);
}`;

const backgroundFragment = shaderHeader + packField + maskCode + `
in vec2 uv;
out vec4 surface;
uniform sampler2D dye;
uniform sampler2D photograph;
uniform float clock;
void main() {
  vec4 sampleField = texture(dye, uv);
  float coverage = exposed(sampleField.b);
  if (coverage < 0.001) { surface = vec4(0.0); return; }
  vec2 drift = unpackVector(sampleField.rg);
  vec2 crop = vec2(uv.x * 0.74 + 0.10, (1.0-uv.y) * 0.82 + 0.08) + drift * 0.085;
  vec3 photo = texture(photograph, crop).rgb;
  float light = dot(photo, vec3(0.23, 0.63, 0.14));
  float fibre = sin(crop.y * 19.0 - crop.x * 13.0 + clock * 0.17 + light * 3.3);
  // The moving stroke in the page margin borrows the nearest cover's own palette.
  vec3 pigment = photo * (0.70 + 0.08 * fibre);
  surface = vec4(pigment * coverage, coverage);
}`;

const cardVertex = shaderHeader + `
layout(location=0) in vec2 point;
uniform vec2 screen;
uniform vec4 rect;
uniform float bend;
out vec2 photoUV;
void main() {
  photoUV = point;
  vec2 pixel = rect.xy + point * rect.zw;
  float bow = sin(point.y * 3.14159265);
  // The horizontal rows lag by different amounts, moving the silhouette with the photo.
  pixel.x += bend * (bow * 0.22 + (point.y - 0.5) * 0.36);
  pixel.y += bend * (sin(point.x * 3.14159265) - 0.5) * (0.70 + 0.30 * bow);
  gl_Position = vec4(pixel.x / screen.x * 2.0 - 1.0, 1.0 - pixel.y / screen.y * 2.0, 0.0, 1.0);
}`;

const cardFragment = shaderHeader + packField + `
in vec2 photoUV;
out vec4 surface;
uniform sampler2D photograph;
uniform sampler2D dye;
uniform vec2 cover;
uniform vec2 bufferSize;
uniform vec4 rect;
void main() {
  vec4 localFlow = texture(dye, gl_FragCoord.xy / bufferSize);
  vec2 offsetPx = unpackVector(localFlow.rg) * vec2(1.0, -1.0) * (1.7 * localFlow.b);
  vec2 source = (photoUV - 0.5 + offsetPx / rect.zw) * cover + 0.5;
  vec4 pixel = texture(photograph, source);
  surface = vec4(pixel.rgb * pixel.a, pixel.a);
}`;

function makeProgram(gl, vertex, fragment) {
  const shaders = [];
  const program = gl.createProgram();
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    const uniforms = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const name = gl.getActiveUniform(program, i).name;
      uniforms[name.replace(/\[0\]$/, '')] = gl.getUniformLocation(program, name);
    }
    return {program, uniforms};
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  } finally {
    for (const shader of shaders) gl.deleteShader(shader);
  }
}

function makeTarget(gl, width, height) {
  const texture = gl.createTexture(), framebuffer = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteTexture(texture);
    gl.deleteFramebuffer(framebuffer);
    throw Error('Could not allocate the fluid grid.');
  }
  gl.clearColor(128 / 255, 128 / 255, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return {texture, framebuffer};
}

function makeCardGrid(gl) {
  const points = [], steps = 18;
  for (let i = 0; i < steps; i++) {
    // Degenerate vertices join horizontal triangle strips without extra draw calls.
    if (i) points.push(0, i / steps);
    for (let j = 0; j <= steps; j++) points.push(j / steps, i / steps, j / steps, (i+1) / steps);
    if (i < steps-1) points.push(1, (i+1) / steps);
  }
  const vao = gl.createVertexArray(), buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return {vao, buffer, count: points.length / 2};
}

function createPainter(gl, canvas) {
  const transport = makeProgram(gl, screenVertex, transportFragment);
  const divergence = makeProgram(gl, screenVertex, divergenceFragment);
  const jacobi = makeProgram(gl, screenVertex, jacobiFragment);
  const projection = makeProgram(gl, screenVertex, projectionFragment);
  const background = makeProgram(gl, screenVertex, backgroundFragment);
  const card = makeProgram(gl, cardVertex, cardFragment);
  const grid = makeCardGrid(gl);
  const photos = new Map();
  const uploadCanvas = document.createElement('canvas');
  const uploadContext = uploadCanvas.getContext('2d', {colorSpace:'srgb'});
  let fields = [], gridWidth = 0, gridHeight = 0, width = 0, height = 0;
  let lastPointer = null, strokeQueue = [], lastStrokeAt = -Infinity, hasDye = false;
  let backdropPhoto = null;
  const strokeData = new Float32Array(8 * 4), driveData = new Float32Array(8 * 2);

  function clearTargets() {
    for (const {texture, framebuffer} of fields) {
      gl.deleteFramebuffer(framebuffer);
      gl.deleteTexture(texture);
    }
    fields = [];
  }

  function resize() {
    const box = canvas.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(box.width * ratio)), h = Math.max(1, Math.round(box.height * ratio));
    if (canvas.width === w && canvas.height === h && width === box.width && height === box.height && fields.length) return;
    canvas.width = w;
    canvas.height = h;
    width = box.width;
    height = box.height;
    const cell = Math.max(3, Math.max(width, height) / 360);
    gridWidth = Math.max(2, Math.round(width / cell));
    gridHeight = Math.max(2, Math.round(height / cell));
    clearTargets();
    for (let i = 0; i < 4; i++) fields.push(makeTarget(gl, gridWidth, gridHeight));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    lastPointer = null;
    strokeQueue = [];
    hasDye = false;
  }

  function pointer(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) { lastPointer = null; return; }
    const now = performance.now(), point = {x, y: height - y, at: now, travel: 0};
    if (lastPointer && now - lastPointer.at < 700) {
      const distance = Math.hypot(point.x-lastPointer.x, point.y-lastPointer.y);
      point.travel = lastPointer.travel + distance;
      if (distance > 0.4) {
        const speed = distance * 1000 / Math.max(8, now-lastPointer.at);
        if (strokeQueue.length >= 64) strokeQueue.shift();
        strokeQueue.push({a: lastPointer, b: point, speed});
        lastStrokeAt = now;
      }
    }
    lastPointer = point;
  }

  function bindTextureUnit(uniform, unit, texture) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(uniform, unit);
  }

  function begin(pass, destination) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, destination.framebuffer);
    gl.useProgram(pass.program);
    gl.uniform2f(pass.uniforms.texel, 1 / gridWidth, 1 / gridHeight);
  }

  function step(dt) {
    const [state, advected, divergenceTarget, alternate] = fields;
    gl.bindVertexArray(null);
    gl.viewport(0, 0, gridWidth, gridHeight);
    begin(transport, advected);
    bindTextureUnit(transport.uniforms.previous, 0, state.texture);
    gl.uniform2f(transport.uniforms.screen, width, height);
    gl.uniform1f(transport.uniforms.dt, dt);
    const count = Math.min(8, strokeQueue.length);
    for (let i = 0; i < count; i++) {
      const first = strokeQueue[Math.floor(i * strokeQueue.length / count)];
      const last = strokeQueue[Math.floor((i+1) * strokeQueue.length / count)-1];
      strokeData.set([first.a.x, first.a.y, last.b.x, last.b.y], 4*i);
      driveData.set([last.speed, first.a.travel], 2*i);
    }
    gl.uniform4fv(transport.uniforms.strokes, strokeData);
    gl.uniform2fv(transport.uniforms.drives, driveData);
    gl.uniform1i(transport.uniforms.count, count);
    strokeQueue = [];
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    begin(divergence, divergenceTarget);
    bindTextureUnit(divergence.uniforms.velocity, 0, advected.texture);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    let pressure = divergenceTarget, spare = alternate;
    for (let i = 0; i < 5; i++) {
      begin(jacobi, spare);
      bindTextureUnit(jacobi.uniforms.previous, 0, pressure.texture);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      [pressure, spare] = [spare, pressure];
    }
    begin(projection, state);
    bindTextureUnit(projection.uniforms.flow, 0, advected.texture);
    bindTextureUnit(projection.uniforms.pressure, 1, pressure.texture);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const uploaded = new WeakSet();
  function textureFor(image, frame) {
    if (!image?.complete || !image.naturalWidth) return null;
    const url = image.currentSrc || image.src;
    if (photos.has(url)) {
      const texture = photos.get(url);
      if (frame && texture && !uploaded.has(frame)) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, frame);
        uploaded.add(frame);
      }
      return texture;
    }
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    try {
      // Match the browser's normal sRGB image paint. In Chromium a direct WebP image
      // upload can use a different YUV conversion path (up to two channel levels).
      if (!uploadContext) throw Error('Cannot rasterize the gallery cover.');
      if (uploadCanvas.width !== image.naturalWidth || uploadCanvas.height !== image.naturalHeight) {
        uploadCanvas.width = image.naturalWidth;
        uploadCanvas.height = image.naturalHeight;
      } else {
        uploadContext.clearRect(0, 0, uploadCanvas.width, uploadCanvas.height);
      }
      uploadContext.drawImage(image, 0, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadCanvas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    } catch (error) {
      console.warn('The gallery image will use the DOM renderer.', error);
      gl.deleteTexture(texture);
      photos.set(url, null);
      return null;
    }
    photos.set(url, texture);
    return texture;
  }

  function render({time, delta, cards, frames, velocity = 0, reducedMotion = false}) {
    if (!width || !height) resize();
    if (!fields.length) return false;
    const visible = cards.filter(({rect:r}) => r.width > 0 && r.height > 0 && r.left < width+64 &&
      r.left+r.width > -64 && r.top < height+64 && r.top+r.height > -64);
    // Upload before drawing so a new texture cannot displace a currently bound field.
    const textures = visible.map(({image}) => {
      if (!frames || !frames.isAnimated(image)) return textureFor(image);
      const frame = frames.get(image);
      return frame ? textureFor(image, frame) : null;
    });
    const ready = !reducedMotion && !!visible.length && textures.every(Boolean);
    const active = ready && performance.now() - lastStrokeAt < 2600;
    if (active) {
      if (!backdropPhoto) {
        const px = lastPointer?.x ?? width/2, py = height - (lastPointer?.y ?? height/2);
        let closest = Infinity;
        visible.forEach(({rect:r}, i) => {
          const dx = Math.max(0, r.left-px, px-r.left-r.width);
          const dy = Math.max(0, r.top-py, py-r.top-r.height);
          const distance = dx*dx + dy*dy;
          if (distance < closest) { closest = distance; backdropPhoto = textures[i]; }
        });
      }
      step(Math.min(0.05, Math.max(0.001, delta || 1/60)));
      hasDye = true;
    } else {
      backdropPhoto = null;
      strokeQueue = [];
      if (hasDye) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fields[0].framebuffer);
        gl.clearColor(128/255, 128/255, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        hasDye = false;
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!ready) return false;
    if (active) {
      gl.bindVertexArray(null);
      gl.useProgram(background.program);
      bindTextureUnit(background.uniforms.dye, 0, fields[0].texture);
      bindTextureUnit(background.uniforms.photograph, 1, backdropPhoto);
      gl.uniform1f(background.uniforms.clock, time);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindVertexArray(grid.vao);
    gl.useProgram(card.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(card.uniforms.screen, width, height);
    gl.uniform2f(card.uniforms.bufferSize, canvas.width, canvas.height);
    gl.uniform1f(card.uniforms.bend, Math.tanh(velocity / 1400) * Math.min(62, width * 0.05));
    bindTextureUnit(card.uniforms.dye, 0, fields[0].texture);
    visible.forEach(({image, rect:r}, i) => {
      const crop = (r.width / r.height) / (image.naturalWidth / image.naturalHeight);
      gl.uniform4f(card.uniforms.rect, r.left, r.top, r.width, r.height);
      gl.uniform2f(card.uniforms.cover, Math.min(1, crop), Math.min(1, 1/crop));
      bindTextureUnit(card.uniforms.photograph, 1, textures[i]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, grid.count);
    });
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    return true;
  }

  function dispose() {
    clearTargets();
    for (const texture of photos.values()) if (texture) gl.deleteTexture(texture);
    photos.clear();
    uploadCanvas.width = uploadCanvas.height = 1;
    gl.deleteBuffer(grid.buffer);
    gl.deleteVertexArray(grid.vao);
    for (const pass of [transport, divergence, jacobi, projection, background, card]) gl.deleteProgram(pass.program);
  }

  return {render, resize, pointer, dispose};
}

export function createExhibitRenderer(canvas, {onReady} = {}) {
  const gl = canvas.getContext('webgl2', {alpha:true, antialias:true, premultipliedAlpha:true, depth:false, stencil:false});
  if (!gl) return null;
  let painter, ready = false;
  function notify(value) {
    if (ready !== value) { ready = value; onReady?.(value); }
    return value;
  }
  function initialize() {
    try {
      painter = createPainter(gl, canvas);
      painter.resize();
    } catch (error) {
      console.warn('Gallery is using its image layout.', error);
      painter?.dispose();
      painter = null;
      notify(false);
    }
  }
  function lost(event) {
    event.preventDefault();
    painter = null;
    notify(false);
  }
  initialize();
  if (!painter) return null;
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', initialize);
  return {
    get ready() { return ready; },
    render(frame) { return notify(painter?.render(frame) ?? false); },
    pointer(x,y) { painter?.pointer(x,y); },
    resize() { painter?.resize(); },
    dispose() {
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', initialize);
      painter?.dispose();
      painter = null;
      notify(false);
    },
  };
}
