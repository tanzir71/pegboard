// The picture the previews use while nothing is selected.
// Photo of the Summer Palace in Beijing by danielbuechele on Flickr, CC BY 2.0, cropped and resized:
// https://www.flickr.com/photos/danielbuechele/6061409035/
import { useEffect, useState } from 'preact/hooks';
import palace from '../assets/palace.jpg';
import { useSource } from './hooks';

let photo: Promise<HTMLCanvasElement> | null = null;

function samplePhoto(): Promise<HTMLCanvasElement> {
  photo =
    photo ||
    new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (ctx) ctx.drawImage(image, 0, 0);
        resolve(canvas);
      };
      image.onerror = () => reject(new Error('The sample photo could not be read.'));
      image.src = palace;
    });
  return photo;
}

export interface Shown {
  canvas: HTMLCanvasElement;
  /** The layer's name, or '' for the sample photo. */
  name: string;
  selected: number;
}

/** What previews are drawn on: the first selected layer, or the sample photo when there is none. Null until it is read. */
export function useShown(): Shown | null {
  const state = useSource('filters.read');
  const [sample, setSample] = useState<HTMLCanvasElement | null>(null);
  const wanted = state.status === 'empty' || state.status === 'error';
  useEffect(() => {
    let alive = true;
    if (wanted) samplePhoto().then((canvas) => alive && setSample(canvas), () => undefined);
    return () => {
      alive = false;
    };
  }, [wanted]);
  if (state.status === 'ready') return { canvas: state.source.canvas, name: state.source.name, selected: state.source.selected };
  return wanted && sample ? { canvas: sample, name: '', selected: 0 } : null;
}
