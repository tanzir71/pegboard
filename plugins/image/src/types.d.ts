// imagetracerjs 1.2.6 ships no types. Only the parts this suite calls are declared.
declare module 'imagetracerjs' {
  export interface TracerColor {
    r: number;
    g: number;
    b: number;
    a: number;
  }

  export interface TracerImage {
    width: number;
    height: number;
    data: ArrayLike<number>;
  }

  export interface TracerOptions {
    ltres?: number;
    qtres?: number;
    pathomit?: number;
    rightangleenhance?: boolean;
    colorsampling?: 0 | 1 | 2;
    numberofcolors?: number;
    mincolorratio?: number;
    colorquantcycles?: number;
    layering?: 0 | 1;
    strokewidth?: number;
    linefilter?: boolean;
    scale?: number;
    roundcoords?: number;
    viewbox?: boolean;
    desc?: boolean;
    blurradius?: number;
    blurdelta?: number;
    pal?: TracerColor[];
  }

  /** Palette index per pixel, with a one pixel border of -1 on every side. */
  export interface IndexedImage {
    array: number[][];
    palette: TracerColor[];
  }

  export interface TracedSegment {
    type: 'L' | 'Q';
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    x3?: number;
    y3?: number;
  }

  export interface TracedPath {
    segments: TracedSegment[];
    boundingbox: number[];
    holechildren: number[];
    isholepath: boolean;
  }

  export interface TraceData {
    layers: TracedPath[][];
    palette: TracerColor[];
    width: number;
    height: number;
  }

  export interface Tracer {
    versionnumber: string;
    imagedataToSVG(image: TracerImage, options?: TracerOptions | string): string;
    imagedataToTracedata(image: TracerImage, options?: TracerOptions | string): TraceData;
    checkoptions(options?: TracerOptions | string): TracerOptions;
    colorquantization(image: TracerImage, options: TracerOptions): IndexedImage;
    layeringstep(indexed: IndexedImage, colour: number): number[][];
    pathscan(layer: number[][], pathomit: number): unknown[];
    internodes(paths: unknown[], options: TracerOptions): unknown[];
    batchtracepaths(paths: unknown[], ltres: number, qtres: number): TracedPath[];
    getsvgstring(data: TraceData, options: TracerOptions): string;
  }

  const tracer: Tracer;
  export default tracer;
}
