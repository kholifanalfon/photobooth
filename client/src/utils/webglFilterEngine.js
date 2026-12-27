/**
 * Zero-dependency WebGL Photo Filter Engine
 * Uses a single reusable offscreen WebGL context + GLSL fragment shader to apply
 * real color grading (brightness, contrast, saturation, temperature, tint, sepia,
 * grayscale, fade/matte lift, vignette, and subtle film grain) for all 20 presets.
 * Gracefully returns null when WebGL is unavailable (SSR, headless tests, old GPUs)
 * so canvasCompositor.js can fall back to Canvas 2D filters.
 */

export const WEBGL_FILTER_PRESETS = {
  // 1. Clean & Bright
  natural: {
    brightness: 0, contrast: 1, saturation: 1, temperature: 0, tint: 0,
    sepia: 0, grayscale: 0, fade: 0, vignette: 0, grain: 0
  },
  korean_clean: {
    brightness: 0.06, contrast: 0.96, saturation: 0.92, temperature: -0.02, tint: 0.02,
    sepia: 0, grayscale: 0, fade: 0.04, vignette: 0, grain: 0
  },
  ivory: {
    brightness: 0.04, contrast: 0.97, saturation: 0.86, temperature: 0.04, tint: 0.01,
    sepia: 0.1, grayscale: 0, fade: 0.03, vignette: 0, grain: 0
  },
  soft_glow: {
    brightness: 0.05, contrast: 0.92, saturation: 1.04, temperature: 0.02, tint: 0.01,
    sepia: 0.04, grayscale: 0, fade: 0.05, vignette: 0.08, grain: 0
  },
  studio_pop: {
    brightness: 0.02, contrast: 1.12, saturation: 1.15, temperature: 0, tint: 0,
    sepia: 0, grayscale: 0, fade: 0, vignette: 0.06, grain: 0
  },

  // 2. Warm & Romantic
  golden_hour: {
    brightness: 0.04, contrast: 1.04, saturation: 1.2, temperature: 0.12, tint: -0.02,
    sepia: 0.22, grayscale: 0, fade: 0.02, vignette: 0.12, grain: 0.015
  },
  champagne: {
    brightness: 0.03, contrast: 1.03, saturation: 0.92, temperature: 0.08, tint: 0.01,
    sepia: 0.18, grayscale: 0, fade: 0.03, vignette: 0.08, grain: 0.01
  },
  honey: {
    brightness: 0.03, contrast: 1.02, saturation: 1.24, temperature: 0.14, tint: 0.02,
    sepia: 0.28, grayscale: 0, fade: 0.02, vignette: 0.1, grain: 0.01
  },
  caramel: {
    brightness: -0.03, contrast: 1.08, saturation: 1.08, temperature: 0.12, tint: -0.02,
    sepia: 0.36, grayscale: 0, fade: 0.03, vignette: 0.18, grain: 0.02
  },
  pastel_rose: {
    brightness: 0.05, contrast: 0.92, saturation: 0.9, temperature: 0.04, tint: 0.08,
    sepia: 0.1, grayscale: 0, fade: 0.06, vignette: 0.06, grain: 0
  },

  // 3. Film & Vintage
  kodak_gold: {
    brightness: 0.02, contrast: 1.1, saturation: 1.22, temperature: 0.1, tint: -0.01,
    sepia: 0.24, grayscale: 0, fade: 0.04, vignette: 0.15, grain: 0.035
  },
  fuji_pro: {
    brightness: 0.03, contrast: 1.02, saturation: 0.95, temperature: -0.05, tint: 0.05,
    sepia: 0.04, grayscale: 0, fade: 0.04, vignette: 0.12, grain: 0.025
  },
  portra_soft: {
    brightness: 0.04, contrast: 0.92, saturation: 0.92, temperature: 0.05, tint: 0.02,
    sepia: 0.12, grayscale: 0, fade: 0.06, vignette: 0.08, grain: 0.02
  },
  vintage_fade: {
    brightness: 0.02, contrast: 0.9, saturation: 0.8, temperature: 0.08, tint: 0,
    sepia: 0.42, grayscale: 0, fade: 0.1, vignette: 0.24, grain: 0.04
  },
  polaroid: {
    brightness: 0.02, contrast: 1.05, saturation: 0.88, temperature: 0.06, tint: -0.02,
    sepia: 0.3, grayscale: 0, fade: 0.07, vignette: 0.22, grain: 0.03
  },

  // 4. Editorial & B&W
  arctic: {
    brightness: 0.05, contrast: 1.04, saturation: 0.84, temperature: -0.1, tint: -0.01,
    sepia: 0, grayscale: 0, fade: 0.02, vignette: 0.08, grain: 0
  },
  teal_cinema: {
    brightness: -0.02, contrast: 1.14, saturation: 1.06, temperature: -0.12, tint: 0.04,
    sepia: 0.06, grayscale: 0, fade: 0.03, vignette: 0.2, grain: 0.02
  },
  moody_dark: {
    brightness: -0.1, contrast: 1.22, saturation: 0.86, temperature: -0.04, tint: 0,
    sepia: 0.08, grayscale: 0, fade: 0.02, vignette: 0.32, grain: 0.025
  },
  bw_classic: {
    brightness: 0, contrast: 1.08, saturation: 0, temperature: 0, tint: 0,
    sepia: 0, grayscale: 1, fade: 0.02, vignette: 0.12, grain: 0.02
  },
  bw_editorial: {
    brightness: -0.02, contrast: 1.32, saturation: 0, temperature: 0, tint: 0,
    sepia: 0, grayscale: 1, fade: 0.01, vignette: 0.2, grain: 0.03
  },

  // 5. Trending (.cube film emulations)
  portra_400: {
    brightness: 0.04, contrast: 0.96, saturation: 1.02, temperature: 0.06, tint: 0.02,
    sepia: 0.14, grayscale: 0, fade: 0.05, vignette: 0.08, grain: 0.025
  },
  kodak_2383: {
    brightness: -0.02, contrast: 1.18, saturation: 1.1, temperature: 0.08, tint: -0.02,
    sepia: 0.16, grayscale: 0, fade: 0.03, vignette: 0.22, grain: 0.03
  },
  fuji_velvia: {
    brightness: 0.01, contrast: 1.14, saturation: 1.3, temperature: -0.02, tint: 0.03,
    sepia: 0, grayscale: 0, fade: 0.01, vignette: 0.12, grain: 0.02
  },
  kodachrome_64: {
    brightness: -0.01, contrast: 1.14, saturation: 1.16, temperature: 0.1, tint: -0.02,
    sepia: 0.22, grayscale: 0, fade: 0.04, vignette: 0.18, grain: 0.035
  },
  ilford_hp5: {
    brightness: 0.02, contrast: 1.16, saturation: 0, temperature: 0, tint: 0,
    sepia: 0, grayscale: 1, fade: 0.04, vignette: 0.15, grain: 0.04
  }
};

const VERTEX_SHADER_SRC = `
  attribute vec2 a_position;
  attribute vec2 a_texCoord;
  varying vec2 v_texCoord;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
    v_texCoord = a_texCoord;
  }
`;

const FRAGMENT_SHADER_SRC = `
  precision mediump float;
  uniform sampler2D u_image;
  uniform sampler2D u_lut;
  uniform float u_useLut;
  uniform float u_lutSize;
  uniform float u_lutIntensity;
  uniform float u_brightness;
  uniform float u_contrast;
  uniform float u_saturation;
  uniform float u_temperature;
  uniform float u_tint;
  uniform float u_sepia;
  uniform float u_grayscale;
  uniform float u_fade;
  uniform float u_vignette;
  uniform float u_grain;
  varying vec2 v_texCoord;

  float rand(vec2 co) {
    return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
  }

  vec3 sampleLut(vec3 c, float size) {
    vec3 clamped = clamp(c, 0.0, 1.0);
    float blueColor = clamped.b * (size - 1.0);
    float slice0 = floor(blueColor);
    float slice1 = min(slice0 + 1.0, size - 1.0);
    float frac = blueColor - slice0;

    float invWidth = 1.0 / (size * size);
    float invHeight = 1.0 / size;
    float u = (clamped.r * (size - 1.0) + 0.5) * invWidth;
    float v = (clamped.g * (size - 1.0) + 0.5) * invHeight;

    vec3 col0 = texture2D(u_lut, vec2(slice0 / size + u, v)).rgb;
    vec3 col1 = texture2D(u_lut, vec2(slice1 / size + u, v)).rgb;
    return mix(col0, col1, frac);
  }

  void main() {
    vec4 tex = texture2D(u_image, v_texCoord);
    vec3 color = tex.rgb;

    // Optional 3D LUT (.cube) color grading pass
    if (u_useLut > 0.5) {
      vec3 lutColor = sampleLut(color, u_lutSize);
      color = mix(color, lutColor, u_lutIntensity);
    }

    // Temperature & tint
    color.r += u_temperature * 0.18 + u_tint * 0.06;
    color.g += u_tint * 0.08;
    color.b -= u_temperature * 0.18 - u_tint * 0.04;

    // Sepia
    if (u_sepia > 0.0) {
      vec3 sepiaColor = vec3(
        dot(color, vec3(0.393, 0.769, 0.189)),
        dot(color, vec3(0.349, 0.686, 0.168)),
        dot(color, vec3(0.272, 0.534, 0.131))
      );
      color = mix(color, sepiaColor, u_sepia);
    }

    // Grayscale
    if (u_grayscale > 0.0) {
      float lum = dot(color, vec3(0.299, 0.587, 0.114));
      color = mix(color, vec3(lum), u_grayscale);
    }

    // Saturation
    float gray = dot(color, vec3(0.299, 0.587, 0.114));
    color = mix(vec3(gray), color, u_saturation);

    // Contrast & brightness
    color = (color - 0.5) * u_contrast + 0.5 + u_brightness;

    // Matte fade (lift shadows slightly)
    if (u_fade > 0.0) {
      color = color * (1.0 - u_fade) + vec3(u_fade * 0.9);
    }

    // Vignette
    if (u_vignette > 0.0) {
      float dist = distance(v_texCoord, vec2(0.5, 0.5));
      float vig = smoothstep(0.85, 0.25, dist);
      color *= mix(1.0, vig, u_vignette);
    }

    // Subtle film grain
    if (u_grain > 0.0) {
      float n = (rand(v_texCoord * 512.0) - 0.5) * u_grain * 2.0;
      color += vec3(n);
    }

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), tex.a);
  }
`;

let sharedContext = null;
const lutCache = new Map(); // presetId -> { size, data: Uint8Array, texture: WebGLTexture | null }

/**
 * Parse a standard Adobe / DaVinci .cube 3D LUT file into a packed 2D RGBA Uint8Array
 * strip of dimensions (size * size) x size so it works on all WebGL1 devices without
 * requiring float texture extensions.
 */
export function parseCubeLUT(cubeText) {
  if (typeof cubeText !== 'string' || !cubeText.trim()) return null;

  const lines = cubeText.split(/\r?\n/);
  let size = 0;
  const values = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('TITLE') || line.startsWith('DOMAIN_MIN') || line.startsWith('DOMAIN_MAX')) {
      continue;
    }
    if (line.startsWith('LUT_3D_SIZE')) {
      const parsed = parseInt(line.split(/\s+/)[1], 10);
      if (Number.isFinite(parsed) && parsed >= 2 && parsed <= 65) {
        size = parsed;
      }
      continue;
    }
    const parts = line.split(/\s+/);
    if (parts.length >= 3) {
      const r = Number(parts[0]);
      const g = Number(parts[1]);
      const b = Number(parts[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        values.push(r, g, b);
      }
    }
  }

  if (!size || values.length < size * size * size * 3) return null;

  // Pack (r, g, b) slices horizontally: width = size * size, height = size
  const width = size * size;
  const height = size;
  const data = new Uint8Array(width * height * 4);
  const clamp255 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));

  let idx = 0;
  for (let b = 0; b < size; b += 1) {
    for (let g = 0; g < size; g += 1) {
      for (let r = 0; r < size; r += 1) {
        const x = b * size + r;
        const y = g;
        const out = (y * width + x) * 4;
        data[out] = clamp255(values[idx]);
        data[out + 1] = clamp255(values[idx + 1]);
        data[out + 2] = clamp255(values[idx + 2]);
        data[out + 3] = 255;
        idx += 3;
      }
    }
  }

  return { size, width, height, data };
}

/**
 * Register a .cube 3D LUT for a given presetId.
 * Accepts either a parsed LUT object from parseCubeLUT() or raw .cube text string.
 */
export function registerCubeLUT(presetId, lutOrText) {
  if (!presetId) return false;
  const parsed = typeof lutOrText === 'string' ? parseCubeLUT(lutOrText) : lutOrText;
  if (!parsed || !parsed.size || !parsed.data) return false;

  const existing = lutCache.get(presetId);
  if (existing && existing.texture && sharedContext && sharedContext.gl) {
    try {
      sharedContext.gl.deleteTexture(existing.texture);
    } catch {
      // Ignore cleanup errors
    }
  }
  lutCache.set(presetId, { ...parsed, texture: null });
  return true;
}

/**
 * Fetch and register a .cube file from a URL (e.g. '/luts/kodak_gold.cube').
 */
export async function loadCubeLUTFromUrl(presetId, url) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load LUT from ${url}: ${res.status}`);
  }
  const text = await res.text();
  return registerCubeLUT(presetId, text);
}

function getOrUploadLutTexture(gl, presetId) {
  const entry = lutCache.get(presetId);
  if (!entry) return null;
  if (entry.texture) return entry;

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    entry.width,
    entry.height,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    entry.data
  );
  entry.texture = tex;
  return entry;
}

function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function getSharedWebGLContext() {
  if (sharedContext !== null) return sharedContext || null;
  if (typeof document === 'undefined') {
    sharedContext = false;
    return null;
  }

  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: false }) ||
      canvas.getContext('experimental-webgl', { preserveDrawingBuffer: true });

    if (!gl) {
      sharedContext = false;
      return null;
    }

    const vs = createShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = createShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    if (!vs || !fs) {
      sharedContext = false;
      return null;
    }

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      sharedContext = false;
      return null;
    }

    const posBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );

    const texCoordBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]),
      gl.STATIC_DRAW
    );

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const uniforms = {};
    [
      'u_image', 'u_lut', 'u_useLut', 'u_lutSize', 'u_lutIntensity',
      'u_brightness', 'u_contrast', 'u_saturation',
      'u_temperature', 'u_tint', 'u_sepia', 'u_grayscale',
      'u_fade', 'u_vignette', 'u_grain'
    ].forEach((name) => {
      uniforms[name] = gl.getUniformLocation(program, name);
    });

    sharedContext = { canvas, gl, program, posBuffer, texCoordBuffer, texture, uniforms };
    return sharedContext;
  } catch {
    sharedContext = false;
    return null;
  }
}

export function isWebGLFilterSupported() {
  return Boolean(getSharedWebGLContext());
}

/**
 * Apply a WebGL shader filter to an image/canvas/video source.
 * Returns the reusable WebGL canvas on success, or null if WebGL is unavailable
 * or the preset is 'natural' / 'original'.
 */
export function applyWebGLFilter(source, filterPreset = 'natural', targetWidth, targetHeight) {
  if (!source || !filterPreset || filterPreset === 'natural' || filterPreset === 'original') {
    return null;
  }
  const params = WEBGL_FILTER_PRESETS[filterPreset];
  if (!params) return null;

  const ctxObj = getSharedWebGLContext();
  if (!ctxObj) return null;

  const { canvas, gl, program, posBuffer, texCoordBuffer, texture, uniforms } = ctxObj;
  const w = Math.max(1, Math.round(targetWidth || source.naturalWidth || source.width || 1));
  const h = Math.max(1, Math.round(targetHeight || source.naturalHeight || source.height || 1));

  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  try {
    gl.viewport(0, 0, w, h);
    gl.useProgram(program);

    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    const posLoc = gl.getAttribLocation(program, 'a_position');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
    const texLoc = gl.getAttribLocation(program, 'a_texCoord');
    gl.enableVertexAttribArray(texLoc);
    gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

    gl.uniform1i(uniforms.u_image, 0);

    const lutEntry = getOrUploadLutTexture(gl, filterPreset);
    if (lutEntry) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, lutEntry.texture);
      gl.uniform1i(uniforms.u_lut, 1);
      gl.uniform1f(uniforms.u_useLut, 1.0);
      gl.uniform1f(uniforms.u_lutSize, lutEntry.size);
      gl.uniform1f(uniforms.u_lutIntensity, 1.0);
    } else {
      gl.uniform1f(uniforms.u_useLut, 0.0);
      gl.uniform1f(uniforms.u_lutSize, 1.0);
      gl.uniform1f(uniforms.u_lutIntensity, 0.0);
    }

    gl.uniform1f(uniforms.u_brightness, params.brightness);
    gl.uniform1f(uniforms.u_contrast, params.contrast);
    gl.uniform1f(uniforms.u_saturation, params.saturation);
    gl.uniform1f(uniforms.u_temperature, params.temperature);
    gl.uniform1f(uniforms.u_tint, params.tint);
    gl.uniform1f(uniforms.u_sepia, params.sepia);
    gl.uniform1f(uniforms.u_grayscale, params.grayscale);
    gl.uniform1f(uniforms.u_fade, params.fade);
    gl.uniform1f(uniforms.u_vignette, params.vignette);
    gl.uniform1f(uniforms.u_grain, params.grain);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return canvas;
  } catch {
    return null;
  }
}
