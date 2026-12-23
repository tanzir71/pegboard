import { describe, expect, it } from 'vitest';
import { nodeStyle, type Decl } from './css';
import { sampleToolRow } from './sample';
import { colorClass, declsToClasses, space } from './tailwind';

const tw = (decls: Decl[], units: 'px' | 'rem' = 'px') => declsToClasses(decls, { units }).join(' ');

describe('space', () => {
  it('uses the scale where a step fits', () => {
    expect(space('p', 16)).toBe('p-4');
    expect(space('gap', 6)).toBe('gap-1.5');
    expect(space('w', 320)).toBe('w-80');
    expect(space('h', 1)).toBe('h-px');
    expect(space('m', 0)).toBe('m-0');
  });
  it('falls back to an arbitrary value where none fits', () => {
    expect(space('w', 325)).toBe('w-[325px]');
    expect(space('w', 325, 'rem')).toBe('w-[20.3125rem]');
    expect(space('p', 18)).toBe('p-[18px]');
  });
  it('handles negative offsets', () => {
    expect(space('left', -4)).toBe('-left-1');
    expect(space('top', -5)).toBe('top-[-5px]');
  });
});

describe('colorClass', () => {
  it('names white and black and writes everything else exactly', () => {
    expect(colorClass('bg', '#FFFFFF')).toBe('bg-white');
    expect(colorClass('text', '#000000')).toBe('text-black');
    expect(colorClass('bg', '#6A4366')).toBe('bg-[#6A4366]');
    expect(colorClass('bg', 'rgba(18, 24, 31, 0.5)')).toBe('bg-[rgba(18,24,31,0.5)]');
    expect(colorClass('text', 'var(--text-primary)')).toBe('text-[color:var(--text-primary)]');
    expect(colorClass('border', 'color-mix(in srgb, var(--line) 50%, transparent)')).toBe('border-[color:color-mix(in_srgb,var(--line)_50%,transparent)]');
  });
});

describe('declsToClasses', () => {
  it('translates flex layout', () => {
    expect(
      tw([
        ['display', 'flex'],
        ['flex-direction', 'column'],
        ['flex-wrap', 'wrap'],
        ['justify-content', 'space-between'],
        ['align-items', 'flex-start'],
        ['gap', '12px'],
        ['padding', '12px 16px'],
      ]),
    ).toBe('flex flex-col flex-wrap justify-between items-start gap-3 px-4 py-3');
  });
  it('splits padding and gap by side', () => {
    expect(tw([['padding', '8px']])).toBe('p-2');
    expect(tw([['padding', '4px 8px 12px 16px']])).toBe('pl-4 pr-2 pt-1 pb-3');
    expect(tw([['padding', '0 8px 12px 8px']])).toBe('px-2 pb-3');
    expect(tw([['gap', '16px 8px']])).toBe('gap-x-2 gap-y-4');
    expect(tw([['padding', '18px 16px']])).toBe('px-4 py-[18px]');
  });
  it('translates sizing and flex children', () => {
    expect(tw([['flex', '1 1 0%'], ['min-width', '0']])).toBe('flex-1 min-w-0');
    expect(tw([['align-self', 'stretch'], ['flex-shrink', '0'], ['width', '320px'], ['height', '48px']])).toBe('self-stretch shrink-0 w-80 h-12');
    expect(tw([['width', '32px'], ['height', '32px']])).toBe('size-8');
    expect(tw([['width', '325px'], ['height', '325px']])).toBe('size-[325px]');
    expect(tw([['width', '325px']], 'rem')).toBe('w-[20.3125rem]');
  });
  it('translates absolute positioning', () => {
    expect(tw([['position', 'absolute'], ['left', '12px'], ['top', '13px']])).toBe('absolute left-3 top-[13px]');
    expect(tw([['position', 'relative'], ['overflow', 'hidden']])).toBe('relative overflow-hidden');
  });
  it('translates backgrounds, gradients and the image placeholder', () => {
    expect(tw([['background', '#E3E6EB']])).toBe('bg-[#E3E6EB]');
    expect(tw([['background', 'linear-gradient(180deg, #FF0000 0%, rgba(0, 0, 255, 0.5) 100%)']])).toBe('bg-[linear-gradient(180deg,#FF0000_0%,rgba(0,0,255,0.5)_100%)]');
    expect(tw([['background-color', '#E5E7EB'], ['background-size', 'cover'], ['background-position', 'center'], ['background-repeat', 'no-repeat']])).toBe('bg-[#E5E7EB] bg-cover bg-center bg-no-repeat');
  });
  it('translates borders, outlines and radius', () => {
    expect(tw([['border', '1px solid #D8DDE3']])).toBe('border border-[#D8DDE3]');
    expect(tw([['border', '3px dashed #000000']])).toBe('border-[3px] border-dashed border-black');
    expect(tw([['border-bottom', '1px solid #D8DDE3'], ['border-top', '2px solid #D8DDE3']])).toBe('border-b border-[#D8DDE3] border-t-2');
    expect(tw([['outline', '2px solid #6A4366']])).toBe('outline outline-2 outline-[#6A4366]');
    // bg-[…] cannot say where a picture stops, so a gradient border is the whole property.
    expect(tw([['background', 'linear-gradient(#FFF, #FFF) padding-box, linear-gradient(90deg, #F00, #00F) border-box']])).toBe('[background:linear-gradient(#FFF,#FFF)_padding-box,linear-gradient(90deg,#F00,#00F)_border-box]');
    expect(tw([['border-radius', '8px']])).toBe('rounded-lg');
    expect(tw([['border-radius', '4px']])).toBe('rounded-[4px]');
    expect(tw([['border-radius', '50%']])).toBe('rounded-full');
    expect(tw([['border-radius', '8px 8px 0 0']])).toBe('rounded-tl-lg rounded-tr-lg');
  });
  it('translates effects, opacity and transforms', () => {
    expect(tw([['box-shadow', '0 4px 12px -2px rgba(0, 0, 0, 0.25), inset 0 1px 0 #FFFFFF']])).toBe('shadow-[0_4px_12px_-2px_rgba(0,0,0,0.25),inset_0_1px_0_#FFFFFF]');
    expect(tw([['filter', 'blur(4px)'], ['backdrop-filter', 'blur(10px)']])).toBe('blur-[4px] backdrop-blur-[10px]');
    expect(tw([['opacity', '0.5']])).toBe('opacity-50');
    expect(tw([['opacity', '0.33']])).toBe('opacity-[0.33]');
    expect(tw([['mix-blend-mode', 'multiply'], ['transform-origin', '0 0'], ['transform', 'rotate(-15deg)']])).toBe('mix-blend-multiply origin-top-left rotate-[-15deg]');
  });
  it('translates text', () => {
    expect(
      tw([
        ['font-family', '"Geist Mono", monospace'],
        ['font-size', '11px'],
        ['font-weight', '500'],
        ['line-height', '14px'],
        ['letter-spacing', '0.06em'],
        ['text-transform', 'uppercase'],
        ['white-space', 'nowrap'],
        ['color', '#12181F'],
      ]),
    ).toBe("font-['Geist_Mono',monospace] text-[11px] font-medium leading-[14px] tracking-[0.06em] uppercase whitespace-nowrap text-[#12181F]");
    expect(tw([['font-size', '14px'], ['line-height', '20px'], ['letter-spacing', '-0.025em'], ['text-align', 'center'], ['font-style', 'italic'], ['text-decoration', 'line-through']])).toBe(
      'text-sm leading-5 tracking-tight text-center italic line-through',
    );
    expect(tw([['line-height', 'normal']])).toBe('leading-[normal]');
    expect(tw([['line-height', '1.5']])).toBe('leading-normal');
    expect(tw([['line-height', '1.2']])).toBe('leading-[1.2]');
    expect(tw([['font-size', '13px']], 'rem')).toBe('text-[0.8125rem]');
  });
  it('folds truncation and line clamps into one class', () => {
    expect(tw([['width', '200px'], ['overflow', 'hidden'], ['text-overflow', 'ellipsis'], ['white-space', 'nowrap']])).toBe('w-[200px] truncate');
    expect(tw([['display', '-webkit-box'], ['-webkit-box-orient', 'vertical'], ['-webkit-line-clamp', '3'], ['overflow', 'hidden']])).toBe('line-clamp-3');
  });
  it('clips a gradient to text once', () => {
    expect(tw([['background', 'linear-gradient(90deg, #FF0000 0%, #0000FF 100%)'], ['-webkit-background-clip', 'text'], ['background-clip', 'text'], ['color', 'transparent']])).toBe(
      'bg-[linear-gradient(90deg,#FF0000_0%,#0000FF_100%)] bg-clip-text text-transparent',
    );
  });
  it('keeps what has no utility as an arbitrary property', () => {
    expect(tw([['text-shadow', '0 1px 2px rgba(0, 0, 0, 0.25)']])).toBe('[text-shadow:0_1px_2px_rgba(0,0,0,0.25)]');
    expect(tw([['grid-template-columns', 'repeat(3, minmax(0, 1fr))']])).toBe('grid-cols-3');
  });
});

describe('a real layer', () => {
  it('translates the sample row end to end', () => {
    const row = sampleToolRow().root;
    const classes = (useVariables: boolean) => tw(nodeStyle(row, null, { units: 'px', useVariables }).decls);
    expect(classes(false)).toBe('flex items-center gap-3 px-4 py-3 w-[336px] bg-white border-b border-[#D8DDE3]');
    expect(classes(true)).toBe('flex items-center gap-[var(--space-3)] px-[var(--space-4)] py-3 w-[336px] bg-[color:var(--surface-card)] border-b border-[color:var(--surface-border)]');
  });
});
