const SUPPORTED_COMPRESSIBLE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const UPLOAD_MAX_DIMENSION_PX = 1600;
const UPLOAD_JPEG_QUALITY = 0.88;
const UPLOAD_SKIP_BELOW_BYTES = 300 * 1024; // <= 300 KB ya está en rango óptimo sin recomprimir
const UPLOAD_TARGET_MAX_BYTES = 500 * 1024; // Tope objetivo 500 KB
const UPLOAD_MIN_ITERATIVE_QUALITY = 0.82;  // Calidad mínima 82 % para evitar pérdida en Vinted

const AI_MAX_DIMENSION_PX = 800;
const AI_JPEG_QUALITY = 0.76;
const AI_SKIP_BELOW_BYTES = 110 * 1024; // <= 110 KB ya es óptimo para vista previa IA

// Evita volver a recomprimir archivos que ya pasaron por el compresor del front
const alreadyCompressedForUpload = new WeakSet<File>();
const alreadyCompressedForAi = new WeakSet<File>();

// Limita decodificaciones simultáneas en <canvas> para no saturar RAM ni bloquear 60fps en móviles
const MAX_CONCURRENT_CANVAS_JOBS = 3;
let activeJobs = 0;
const pendingQueue: Array<() => void> = [];

function scheduleCanvasJob<T>(fn: () => Promise<T>, highPriority = false): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = (): void => {
      activeJobs += 1;
      fn()
        .then(resolve, reject)
        .finally(() => {
          activeJobs -= 1;
          const next = pendingQueue.shift();
          if (next) {
            next();
          }
        });
    };

    if (activeJobs < MAX_CONCURRENT_CANVAS_JOBS) {
      run();
    } else if (highPriority) {
      pendingQueue.unshift(run);
    } else {
      pendingQueue.push(run);
    }
  });
}

interface DecodedImageSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeImageFile(file: File): Promise<DecodedImageSource> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file, {
      colorSpaceConversion: 'default',
    });
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => {
        try {
          bitmap.close();
        } catch {
          // Ignorar si ya fue liberado
        }
      },
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo decodificar la imagen'));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
  });
}

function buildJpegFilename(originalName: string): string {
  const base = originalName.replace(/\.[^/.]+$/, '').trim() || 'foto';
  return `${base}.jpg`;
}

async function resizeAndCompressInternal(
  file: File,
  maxDimensionPx: number,
  quality: number,
  skipBelowBytes: number
): Promise<File> {
  if (
    typeof document === 'undefined' ||
    !SUPPORTED_COMPRESSIBLE_TYPES.has(file.type) ||
    file.size <= skipBelowBytes
  ) {
    return file;
  }

  let decoded: DecodedImageSource | null = null;
  let canvas: HTMLCanvasElement | null = null;

  try {
    decoded = await decodeImageFile(file);
    const srcW = decoded.width;
    const srcH = decoded.height;
    if (srcW <= 0 || srcH <= 0) {
      return file;
    }

    const longest = Math.max(srcW, srcH);
    if (
      longest <= maxDimensionPx &&
      file.type === 'image/jpeg' &&
      file.size <= skipBelowBytes * 2
    ) {
      return file;
    }

    let targetW = srcW;
    let targetH = srcH;
    if (longest > maxDimensionPx) {
      const scale = maxDimensionPx / longest;
      targetW = Math.max(16, Math.round(srcW * scale));
      targetH = Math.max(16, Math.round(srcH * scale));
    }

    canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { colorSpace: 'srgb' }) ?? canvas.getContext('2d');
    if (!ctx) {
      return file;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (file.type !== 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
    }

    ctx.drawImage(decoded.source, 0, 0, targetW, targetH);

    // Liberar bitmap original antes de codificar el JPEG para minimizar memoria en móviles
    decoded.cleanup();
    decoded = null;

    let blob = await canvasToJpegBlob(canvas, quality);
    // Ajuste iterativo suave si supera 500 KB, respetando calidad mínima del 82 %
    if (
      blob &&
      maxDimensionPx === UPLOAD_MAX_DIMENSION_PX &&
      blob.size > UPLOAD_TARGET_MAX_BYTES
    ) {
      let nextQ = Math.round((quality - 0.02) * 100) / 100;
      while (nextQ >= UPLOAD_MIN_ITERATIVE_QUALITY) {
        const candidate = await canvasToJpegBlob(canvas, nextQ);
        if (candidate) {
          blob = candidate;
          if (candidate.size <= UPLOAD_TARGET_MAX_BYTES) {
            break;
          }
        }
        nextQ = Math.round((nextQ - 0.02) * 100) / 100;
      }
    }
    if (!blob || blob.size >= file.size) {
      return file;
    }

    return new File([blob], buildJpegFilename(file.name), {
      type: 'image/jpeg',
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  } finally {
    if (decoded) {
      decoded.cleanup();
    }
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

/**
 * Comprime una foto en el instante en que el usuario la selecciona en el frontend
 * (~4-10 MB -> ~160-250 KB, máx. 1800px JPEG), liberando el archivo crudo original.
 */
export function compressImageForUpload(
  file: File,
  maxDimensionPx = UPLOAD_MAX_DIMENSION_PX,
  quality = UPLOAD_JPEG_QUALITY
): Promise<File> {
  if (
    typeof document === 'undefined' ||
    alreadyCompressedForUpload.has(file) ||
    alreadyCompressedForAi.has(file) ||
    !SUPPORTED_COMPRESSIBLE_TYPES.has(file.type) ||
    file.size <= UPLOAD_SKIP_BELOW_BYTES
  ) {
    alreadyCompressedForUpload.add(file);
    return Promise.resolve(file);
  }
  return scheduleCanvasJob(async () => {
    const out = await resizeAndCompressInternal(
      file,
      maxDimensionPx,
      quality,
      UPLOAD_SKIP_BELOW_BYTES
    );
    alreadyCompressedForUpload.add(out);
    return out;
  }, false);
}

/**
 * Comprime justo antes de enviar a la IA (~45-75 KB, máx. 800px JPEG) con prioridad alta.
 */
export function compressImageForAi(
  file: File,
  maxDimensionPx = AI_MAX_DIMENSION_PX,
  quality = AI_JPEG_QUALITY
): Promise<File> {
  if (
    typeof document === 'undefined' ||
    alreadyCompressedForAi.has(file) ||
    !SUPPORTED_COMPRESSIBLE_TYPES.has(file.type) ||
    file.size <= AI_SKIP_BELOW_BYTES
  ) {
    alreadyCompressedForAi.add(file);
    return Promise.resolve(file);
  }
  return scheduleCanvasJob(async () => {
    const out = await resizeAndCompressInternal(
      file,
      maxDimensionPx,
      quality,
      AI_SKIP_BELOW_BYTES
    );
    alreadyCompressedForAi.add(out);
    return out;
  }, true);
}
