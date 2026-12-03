import type { FirstLayer } from './lib/gcode';
import type { Rect } from './lib/klipperConfig';

/**
 * Dark where the print lies on the coloured mesh, light where it lies on the bare bed. Neither is a colour the height
 * palette, the bed overlay or the comparison tints use, and both let the colour underneath show through.
 */
export const PRINT_TINT = { mesh: '#0b0d10', bed: '#e6e9ee' };
export const PRINT_OPACITY = { mesh: 0.55, bed: 0.75 };

// Fine enough for 0.4 mm lines to stay apart when zoomed in, capped to a size every WebGL implementation accepts
const PX_PER_MM = 10;
const MAX_SIZE_PX = 4096;

/** The first layer drawn in white on a transparent canvas, with the top row at rect.maxY as on the 2D map */
export interface PrintRaster {
  canvas: HTMLCanvasElement;
  rect: Rect;
}

export function rasterisePrint(layer: FirstLayer): PrintRaster {
  const margin = Math.max(...layer.paths.map((path) => path.width)) / 2 + 0.5;
  const rect: Rect = {
    minX: layer.bounds.minX - margin,
    maxX: layer.bounds.maxX + margin,
    minY: layer.bounds.minY - margin,
    maxY: layer.bounds.maxY + margin,
  };
  const scale = Math.min(PX_PER_MM, MAX_SIZE_PX / Math.max(rect.maxX - rect.minX, rect.maxY - rect.minY));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((rect.maxX - rect.minX) * scale);
  canvas.height = Math.ceil((rect.maxY - rect.minY) * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const { width, points } of layer.paths) {
    ctx.lineWidth = Math.max(1, width * scale);
    ctx.beginPath();
    ctx.moveTo((points[0] - rect.minX) * scale, (rect.maxY - points[1]) * scale);
    for (let k = 2; k < points.length; k += 2) {
      ctx.lineTo((points[k] - rect.minX) * scale, (rect.maxY - points[k + 1]) * scale);
    }
    ctx.stroke();
  }
  return { canvas, rect };
}

/** A copy of the raster in one colour, for drawing onto the 2D map */
export function tintedRaster(raster: PrintRaster, colour: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = raster.canvas.width;
  canvas.height = raster.canvas.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(raster.canvas, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}
